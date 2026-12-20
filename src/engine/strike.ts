// Strike at a rival, through the extremist wing, with plausible deniability.
//
// Once the wing has formed (formations.ts) the leadership can quietly point it
// at a rival faith: a raid on a gathering, or a blow at their leader. Nothing
// is signed. What the leadership carries instead is hidden exposure (0..100):
// each strike adds to it, a clumsy one adds a lot, a go-between with cunning
// takes some off, and it fades slowly. Past a threshold the court starts to
// connect the violence to us; past a higher one it comes out all at once.
// Violence also feeds the wing, and every blow to a rival risks a martyr.
// Publicly disowning the wing halves the exposure and risks a split.

import { activeMembers as members, charById, clamp, coinFlow, playerFaith, rel, type Faith, type GameState } from './state';
import { arrest } from './actors';
import { makeCharacter, nameGenFor, remember } from './characters';
import type { Ctx } from './ctx';
import { check, statMod, type CheckResult } from './dice';
import { expelWing, wingState } from './formations';

export type StrikeAim = 'raid' | 'leader';

export const STRIKE = {
  cost: 15,
  minWing: 15,
  minPresence: 30,
  dc: 12,
  leaderDc: 15,
  /** Exposure added: by aim, then adjusted by how clean the result was. */
  exposure: { raid: 14, leader: 22 },
  clumsy: 20,
  clean: -6,
  decay: 3,
  /** Active wing adds this each year it is at full voice. */
  activeYear: 1,
  whispersAt: 45,
  outAt: 62,
  afterOut: 28,
  /** A strike feeds the wing: violence begets its own recruits. */
  feeds: 4,
  /** Chance the victim's people rally to a martyr. */
  martyr: { raid: 0.25, leader: 0.7 },
};

export const exposureBand = (e: number) => (e >= STRIKE.outAt - 8 ? 'dangerous' : e >= STRIKE.whispersAt ? 'whispers' : e >= 15 ? 'a few suspect' : 'quiet');

export function strikeError(s: GameState, f: Faith, faithId: string, regionId: string): string | null {
  const w = f.wing;
  const lead = charById(s, w?.leaderId);
  if (!w || w.strength < STRIKE.minWing || !lead || lead.status !== 'free' || lead.faithId !== f.id) return 'There are no hard men to call on: the wing has not formed.';
  const target = s.faiths.find((x) => x.id === faithId);
  const region = s.regions.find((r) => r.id === regionId);
  if (!target || target.isPlayer || target.kind !== 'movement') return 'No such movement.';
  if (!region) return 'No such place.';
  const there = s.nodes.filter((n) => n.regionId === regionId).reduce((a, n) => a + ((n.members[target.id] ?? []).reduce((x, y, i) => x + y * n.personaMix[i], 0) * n.pop), 0);
  if (there < STRIKE.minPresence) return 'They have too few people there to strike at.';
  if (s.coin < STRIKE.cost) return `The hard men need ${STRIKE.cost} coin.`;
  return null;
}

/** Who stands between the leadership and the wing: the cunning member who keeps the names apart. */
export function goBetween(s: GameState, f: Faith) {
  const w = f.wing;
  return members(s, f.id)
    .filter((c) => c.status === 'free' && c.id !== f.leaderId && c.id !== w?.leaderId)
    .sort((a, b) => b.stats.cun + (b.role === 'envoy' ? 3 : 0) - (a.stats.cun + (a.role === 'envoy' ? 3 : 0)))[0];
}

export function strikeOdds(s: GameState, f: Faith, aim: StrikeAim) {
  const lead = charById(s, f.wing?.leaderId);
  const mod = (lead ? statMod(lead.stats.cun) : 0) + Math.floor((f.wing?.strength ?? 0) / 25);
  const dc = aim === 'leader' ? STRIKE.leaderDc : STRIKE.dc;
  return { mod, dc, chance: clamp((21 - (dc - mod)) / 20, 0.05, 0.95), go: goBetween(s, f) };
}

function addExposure(f: Faith, d: number) {
  const w = wingState(f);
  w.exposure = clamp((w.exposure ?? 0) + d, 0, 100);
}

export function strike(ctx: Ctx, aim: StrikeAim, faithId: string, regionId: string): CheckResult {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const w = wingState(f);
  const target = s.faiths.find((x) => x.id === faithId)!;
  const region = s.regions.find((r) => r.id === regionId)!;
  const realm = s.realms.find((r) => r.id === region.realmId)!;
  const lead = charById(s, w.leaderId)!;
  const { mod, dc, go } = strikeOdds(s, f, aim);
  const r = check(rng, mod, dc);
  coinFlow(s, 'court', -STRIKE.cost);
  const k = r.band === 'triumph' ? 1.5 : r.band === 'success' ? 1 : r.band === 'partial' ? 0.4 : 0;
  const refs = { realm: realm.id, region: region.id, rival: target.id, who: lead.id };
  // Conscience and cost: the devout notice who goes out at night.
  f.strain = clamp(f.strain + 2, 0, 100);
  for (const c of members(s, f.id)) if (c.stats.dev >= 14 && c.loyalty.belief > 0 && rng.chance(0.35)) c.loyalty.belief -= 1;
  w.strength = clamp(w.strength + STRIKE.feeds, 0, 100);
  // Exposure: a clean blow leaves little; a clumsy one leaves a trail; a good go-between shaves it.
  addExposure(f, STRIKE.exposure[aim] + (k >= 1.5 ? STRIKE.clean : k === 0 ? STRIKE.clumsy : 0) - (go ? Math.max(0, statMod(go.stats.cun)) * 2 : 0));

  const rallyNodes = s.nodes.filter((n) => n.regionId === regionId && n.members[target.id]);
  if (k > 0) {
    if (aim === 'raid') {
      for (const n of rallyNodes) {
        n.members[target.id] = n.members[target.id].map((x) => x * (1 - 0.06 * k));
        if (n.fervor[target.id]) n.fervor[target.id] = clamp(n.fervor[target.id] - 8 * k, 0, 100);
      }
      realm.heat[target.id] = clamp((realm.heat[target.id] ?? 0) + 3 * k, 0, 100);
    } else {
      const victim = charById(s, target.leaderId);
      if (victim && victim.status === 'free') {
        victim.status = 'dead';
        victim.deathYear = s.year;
        const heir = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: victim.regionId, nodeId: victim.nodeId, cls: 'middling', persona: 'zealot', faithId: target.id, age: rng.int(32, 55) });
        heir.rank = 3;
        heir.tags.push('founder');
        s.characters.push(heir);
        target.leaderId = heir.id;
        remember(heir, { year: s.year, kind: 'grief', about: victim.id, weight: 15 });
      }
      f.notoriety = clamp(f.notoriety + 4, 0, 100);
    }
    if (target.hostility !== undefined) target.hostility = clamp(target.hostility + (aim === 'leader' ? 45 : 15), 0, 100);
    // A martyr: the victim's people rally rather than scatter.
    if (rng.chance(STRIKE.martyr[aim])) for (const n of rallyNodes) n.fervor[target.id] = clamp((n.fervor[target.id] ?? 0) + (aim === 'leader' ? 14 : 10), 0, 100);
    // Who takes the blame: us, with exposure's odds; otherwise the rival's own feuds.
    const blamed = rng.chance(clamp((w.exposure ?? 0) / 150, 0, 0.6));
    if (blamed) {
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 6, 0, 100);
      rel(realm, f.id).trust = clamp(rel(realm, f.id).trust - 4, -50, 60);
    } else realm.heat[target.id] = clamp((realm.heat[target.id] ?? 0) + 4, 0, 100);
  } else {
    // Failed and caught: the wing's man is taken, the court looks at us.
    realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 8, 0, 100);
    if (rng.chance(0.5)) arrest(ctx, lead, realm, rng.int(1, 3));
    if (target.hostility !== undefined) target.hostility = clamp(target.hostility + 8, 0, 100);
  }
  ctx.emit('strike', { event: `${aim}-${k > 0 ? (k >= 1.5 ? 'clean' : 'done') : 'caught'}`, band: r.band, roll: r.roll, total: r.total, dc: r.difficulty }, refs);
  return r;
}

export function disownError(f: Faith): string | null {
  const w = f.wing;
  if (!w || (w.strength < 8 && (w.exposure ?? 0) < 10)) return 'There is no wing to disown.';
  return null;
}

/** Publicly condemn the wing: the court is told it acts without our leave. Half the exposure, and a hardline faction that feels betrayed. */
export function disown(ctx: Ctx) {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const w = wingState(f);
  w.exposure = (w.exposure ?? 0) * 0.5;
  w.strength = clamp(w.strength - 10, 0, 100);
  f.notoriety = clamp(f.notoriety - 2, 0, 100);
  ctx.emit('strike', { event: 'disowned' }, w.leaderId ? { who: w.leaderId } : {});
  if (w.strength >= 30 && rng.chance(0.25)) expelWing(ctx, f, 'expelled');
}

/** Yearly: exposure fades, an active wing leaves a trail, and a talked-about wing is finally connected to us. */
export function strikeStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const w = f.wing;
  if (!w || !w.exposure) return;
  const was = w.exposure;
  w.exposure = clamp(w.exposure - STRIKE.decay + (w.strength >= 25 ? STRIKE.activeYear : 0), 0, 100);
  if (was < STRIKE.whispersAt && w.exposure >= STRIKE.whispersAt) ctx.emit('strike', { event: 'whispers' }, {});
  if (w.exposure >= STRIKE.outAt && rng.chance(0.5)) {
    const realms = s.realms.filter((r) => !r.stub && (r.heat[f.id] ?? 0) > 0);
    for (const r of realms) {
      r.heat[f.id] = clamp((r.heat[f.id] ?? 0) + 12, 0, 100);
      rel(r, f.id).trust = clamp(rel(r, f.id).trust - 10, -50, 60);
    }
    f.notoriety = clamp(f.notoriety + 10, 0, 100);
    f.strain = clamp(f.strain + 4, 0, 100);
    for (const c of members(s, f.id)) if (c.stats.dev >= 12 && c.loyalty.belief > -10) c.loyalty.belief -= 2;
    w.strength = clamp(w.strength + 10, 0, 100); // the wing knows what it holds over us
    w.exposure = STRIKE.afterOut;
    ctx.emit('strike', { event: 'exposed' }, w.leaderId ? { who: w.leaderId } : {});
  }
}

