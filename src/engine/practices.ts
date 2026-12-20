// Practices and control: the yearly step and the player's moves.
// See control.ts for the model (after Janja Lalich's bounded choice).

import { loadContent, type Content } from './content';
import { collectionYield, courtCost, renewalCost } from './economy';
import { controlProfile, practiceSpecs, MAX_PRACTICES, type ControlProfile } from './control';
import type { Ctx } from './ctx';
import { check, statMod, type CheckResult } from './dice';
import { loyaltyOf, nameGenFor, remember } from './characters';
import {
  activeMembers,
  charById,
  clamp,
  fervor,
  followers,
  nodeShare,
  playerFaith,
  realmOfNode,
  type Character,
  type Faith,
  type GameState,
  coinFlow,
} from './state';

/**
 * The loyalty the leadership sees. Under high control people perform the
 * devotion expected of them: real discontent is masked, until someone listens.
 */
export function seenLoyalty(s: GameState, c: Character, content: Content = loadContent()): number {
  const real = loyaltyOf(c);
  const f = s.faiths.find((x) => x.id === c.faithId);
  if (!f || f.kind !== 'movement' || !f.isPlayer || c.id === f.leaderId) return real;
  if ((f.listenedYear ?? -99) >= s.year - 1) return real;
  const mask = (controlProfile(s, content, f).total / 100) * 40;
  return real >= 40 ? real : Math.min(45, real + mask);
}



export function controlStep(ctx: Ctx) {
  const { s, content, rng } = ctx;
  for (const f of s.faiths) {
    if (f.kind !== 'movement') continue;
    const fol = followers(s, f.id);
    if (fol < 1) continue;
    const prof = controlProfile(s, content, f);
    const visible = f.isPlayer;

    // Coffers.
    if (f.isPlayer && prof.upkeep) coinFlow(s, 'practices', -prof.upkeep); // "give everything" acts on tithes, in economy.ts

    // Practices are seen where the faith is.
    if (prof.heat)
      for (const realm of s.realms) {
        const present = s.nodes.some((n) => realmOfNode(s, n) === realm && nodeShare(n, f.id) > 0);
        if (present) realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + prof.heat, 0, 100);
      }

    // Strain: control grinds, healers and gentle practices relieve, persecution adds fear.
    const before = f.strain;
    let relief = 1;
    for (const c of activeMembers(s, f.id)) if (c.role === 'healer') relief += c.stats.emp / 20;
    const maxHeat = Math.max(0, ...s.realms.map((r) => r.heat[f.id] ?? 0));
    f.strain = clamp(f.strain + prof.strainRate + (maxHeat >= 70 ? 1 : 0) - relief, 0, 100);

    // Burnout: the exhausted slip away quietly. Under control, quiet leavers still talk.
    const burn = 0.05 * (f.strain / 100) ** 2;
    let burnt = 0;
    if (burn > 0)
      for (const n of s.nodes) {
        const m = n.members[f.id];
        if (!m) continue;
        const pre = nodeShare(n, f.id) * n.pop;
        n.members[f.id] = m.map((x) => x * (1 - burn));
        burnt += pre * burn;
      }
    f.apostates += burnt + fol * 0.03 * (prof.total / 100) ** 2; // in an open faith, leavers just leave

    // Witnesses: named members who left this year may speak.
    const witnesses = f.isPlayer ? ctx.turn.departed.map((id) => charById(s, id)).filter((c): c is Character => !!c) : [];
    let spoke = false;
    for (const w of witnesses)
      if (prof.total >= 25 && rng.chance(clamp(0.2 + prof.total / 150 + prof.bitterness * 0.15, 0, 0.9))) {
        testimony(ctx, f, prof, w.name, w.id);
        spoke = true;
      }
    // And the anonymous many.
    // What matters is how many ex-members there are for each member still inside.
    const pTestify = prof.total < 20 ? 0 : clamp((f.apostates / (2000 + fol * 0.15)) * 0.5 * (0.3 + prof.total / 100) * (1 + prof.bitterness * 0.5), 0, 0.3);
    if (!spoke && rng.chance(pTestify)) {
      const realm = s.realms.find((r) => r.id === mostPresentRealm(s, f.id)) ?? s.realms[0];
      const name = nameGenFor(s, rng).person(content.names[realm.namingStyle]);
      testimony(ctx, f, prof, name);
      spoke = true;
    }

    // Zeal: members who believe the cause justifies anything act on it.
    if (prof.zeal > 0 && rng.chance(clamp(0.12 * prof.zeal * (fervor(s, f.id) / 60), 0, 0.5))) {
      const nodes = s.nodes.filter((n) => nodeShare(n, f.id) > 0.02);
      const n = nodes.length ? rng.pick(nodes) : null;
      if (n) {
        const realm = realmOfNode(s, n);
        realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 8, 0, 100);
        f.notoriety = clamp(f.notoriety + 4, 0, 100);
        n.preach[f.id] = (n.preach[f.id] ?? 0) + 0.05;
        if (visible) ctx.emit('zeal', { kind: rng.pick(['festival', 'priest', 'doubter', 'market']) }, { where: n.id, realm: realm.id });
      }
    }

    // The dam breaks: a shock on top of heavy strain.
    const shock = f.isPlayer && ctx.turn.succession ? 'succession' : spoke ? 'testimony' : maxHeat >= 85 ? 'terror' : f.strain >= 90 ? 'nothing' : null;
    if (f.strain >= 65 && shock && rng.chance(shock === 'nothing' ? 0.35 : 0.7)) exodus(ctx, f, shock);

    // Oblique signs: a leader sees silences, not numbers.
    if (visible) {
      if (before < 45 && f.strain >= 45) ctx.emit('strain', { level: 'heavy' });
      else if (before < 70 && f.strain >= 70) ctx.emit('strain', { level: 'breaking' });
    }

    f.apostates *= 0.95;
    f.notoriety *= spoke ? 0.95 : 0.88; // a quiet year lets the talk die down
  }
}

function mostPresentRealm(s: GameState, faithId: string): string {
  const by: Record<string, number> = {};
  for (const n of s.nodes) {
    const r = realmOfNode(s, n).id;
    by[r] = (by[r] ?? 0) + nodeShare(n, faithId) * n.pop;
  }
  return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] ?? s.realms[0].id;
}

/** An ex-member tells what happened inside. */
function testimony(ctx: Ctx, f: Faith, prof: ControlProfile, name: string, who?: string) {
  const { s } = ctx;
  const realm = s.realms.find((r) => r.id === mostPresentRealm(s, f.id))!;
  const weight = 0.5 + prof.total / 100 + prof.bitterness * 0.3;
  f.notoriety = clamp(f.notoriety + 6 * weight, 0, 100);
  realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 5 * weight, 0, 100);
  const r = realm.relations?.[f.id];
  if (r) r.churchGrudge += 3;
  if (f.isPlayer) {
    s.counters.testimonies++;
    ctx.emit('testimony', { name, practice: practiceSpecs(ctx.content, f).sort((a, b) => (b.strain ?? 0) - (a.strain ?? 0))[0]?.label.toLowerCase() ?? 'the meetings' }, { realm: realm.id, ...(who ? { who } : {}) });
  }
}

/** Mass departure when the strain finally finds a crack. */
export function exodus(ctx: Ctx, f: Faith, cause: string) {
  const { s, rng } = ctx;
  const k = clamp(0.15 + (f.strain - 65) / 100, 0.15, 0.5);
  let gone = 0;
  for (const n of s.nodes) {
    const m = n.members[f.id];
    if (!m) continue;
    gone += nodeShare(n, f.id) * n.pop * k;
    n.members[f.id] = m.map((x) => x * (1 - k));
    if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - 15, 0, 100);
  }
  f.apostates += gone;
  f.notoriety = clamp(f.notoriety + 12, 0, 100);
  f.strain = 25;
  const walked: string[] = [];
  if (f.isPlayer) {
    // Those whose loyalty was only performed walk out with them.
    for (const c of activeMembers(s, f.id))
      if (c.id !== f.leaderId && loyaltyOf(c) < 5 && rng.chance(0.6)) {
        c.status = 'departed';
        c.role = null;
        walked.push(c.id);
      }
    s.counters.exoduses++;
    ctx.emit('exodus', { count: Math.round(gone), cause, named: walked.length }, walked[0] ? { who: walked[0] } : {});
  }
}

// ---------------------------------------------------------------- player actions

export function adoptError(s: GameState, content: Content, practice: string): string | null {
  const f = playerFaith(s);
  const p = content.practices[practice];
  if (!p) return 'No such practice.';
  if (f.practices.includes(practice)) return 'Already practised.';
  if (f.practices.length >= MAX_PRACTICES) return `At most ${MAX_PRACTICES} practices; abandon one first.`;
  if (s.coin < p.cost) return `Needs ${p.cost} coin.`;
  if (fervor(s, f.id) < p.minFervor) return `Members are not fervent enough to accept it (needs fervor ${p.minFervor}).`;
  return null;
}

export function adopt(ctx: Ctx, practice: string) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const p = content.practices[practice];
  coinFlow(s, 'practices', -p.cost);
  f.practices.push(practice);
  // The lukewarm balk at new demands.
  const weight = ((p.dims.control ?? 0) + (p.dims.authority ?? 0)) / 2;
  if (weight >= 3) for (const c of activeMembers(s, f.id)) if (c.id !== f.leaderId && c.stats.dev < 9) remember(c, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight });
  ctx.emit('practice', { event: 'adopt', practice: p.label }, {});
}

export function abandon(ctx: Ctx, practice: string) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const p = content.practices[practice];
  f.practices = f.practices.filter((x) => x !== practice);
  // Relief, and the door opens for those who only stayed because leaving was impossible.
  f.strain = clamp(f.strain - Math.max(0, p.strain ?? 0) * 4, 0, 100);
  const release = (p.exitCost ?? 0) * 0.4;
  let left = 0;
  if (release > 0)
    for (const n of s.nodes) {
      const m = n.members[f.id];
      if (!m) continue;
      left += nodeShare(n, f.id) * n.pop * release;
      n.members[f.id] = m.map((x) => x * (1 - release));
    }
  f.apostates += left * 0.5;
  ctx.emit('practice', { event: 'abandon', practice: p.label, count: Math.round(left) }, {});
}

/**
 * Hear grievances openly. Releases strain and shows the leadership real loyalty
 * for a year, but voiced doubt costs fervor, and under heavy control some of
 * those who finally speak decide to leave.
 */
export function listen(ctx: Ctx, charId?: string): CheckResult {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const host = (charId && charById(s, charId)) || activeMembers(s, f.id).sort((a, b) => b.stats.emp - a.stats.emp)[0];
  const prof = controlProfile(s, content, f);
  const r = check(rng, host ? statMod(host.stats.emp) : 0, 10 + Math.floor(prof.total / 10));
  const drop = clamp(12 + r.margin, 4, 25);
  f.strain = clamp(f.strain - drop, 0, 100);
  f.listenedYear = s.year;
  for (const c of activeMembers(s, f.id)) for (const m of c.memory) if (m.kind === 'slighted' || m.kind === 'grudge') m.weight *= 0.7;
  // Separate gatherings are brought back in, for now.
  for (const c of activeMembers(s, f.id)) c.tags = c.tags.filter((t) => t !== 'gathering');
  const leave = r.band === 'failure' || r.band === 'partial' ? (prof.total / 100) * 0.08 : (prof.total / 100) * 0.03;
  let left = 0;
  for (const n of s.nodes) {
    const m = n.members[f.id];
    if (!m) continue;
    left += nodeShare(n, f.id) * n.pop * leave;
    n.members[f.id] = m.map((x) => x * (1 - leave));
    if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - 2, 0, 100);
  }
  f.apostates += left * 0.3; // those who leave after being heard leave gentler
  ctx.emit('action', { action: 'listen', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, count: Math.round(left) }, host ? { who: host.id } : {});
  return r;
}


/**
 * A renewal retreat: an intensive that re-binds members. It lets strain out
 * without opening the door, but only works if the faith has the grip to run it,
 * loses force if repeated year on year, and outsiders hear about it.
 */
export function renewal(ctx: Ctx): number {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const prof = controlProfile(s, content, f);
  const fresh = (f.renewedYear ?? -99) < s.year - 1 ? 1 : 0.4;
  const drop = (6 + prof.dims.authority * 0.5 + prof.dims.influence * 0.4) * fresh;
  coinFlow(s, 'retreats', -renewalCost(s));
  f.strain = clamp(f.strain - drop, 0, 100);
  f.renewedYear = s.year;
  f.notoriety = clamp(f.notoriety + 2, 0, 100);
  for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] + 4 * fresh, 0, 100);
  ctx.emit('action', { action: 'renewal', band: fresh < 1 ? 'partial' : 'success', drop: Math.round(drop) }, {});
  return drop;
}

/** Pass the plate: a gathering's worth of coin now, at some cost in goodwill. Repeated soon, it yields little. */
export function takeCollection(ctx: Ctx): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const leader = activeMembers(s, f.id).find((c) => c.id === f.leaderId);
  const r = check(rng, statMod(leader?.stats.cha ?? 10), 10);
  const k = r.band === 'triumph' ? 1.5 : r.band === 'success' ? 1 : r.band === 'partial' ? 0.6 : 0.25;
  const got = Math.round(collectionYield(s) * k * 10) / 10;
  coinFlow(s, 'collection', got);
  const hard = (f.collectedYear ?? -99) > s.year - 3;
  f.collectedYear = s.year;
  const sour = (hard ? 3 : 1.5) + (r.band === 'failure' ? 1.5 : 0);
  for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - sour, 0, 100);
  ctx.emit('action', { action: 'collection', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, coin: Math.round(got) }, {});
  return r;
}

/** Gifts and envoys at court: coin turns into favour, trust and a lighter hand. */
export function court(ctx: Ctx, realmId: string): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const realm = s.realms.find((r) => r.id === realmId)!;
  const envoy = activeMembers(s, f.id).filter((c) => c.status === 'free').sort((a, b) => b.stats.cha + b.stats.cun - (a.stats.cha + a.stats.cun))[0];
  const r = check(rng, envoy ? statMod(envoy.stats.cha) + Math.floor(statMod(envoy.stats.cun) / 2) : 0, 10 + Math.floor(f.notoriety / 15));
  const cost = courtCost(s, realmId);
  coinFlow(s, 'court', -cost);
  const k = r.band === 'triumph' ? 1.5 : r.band === 'success' ? 1 : r.band === 'partial' ? 0.5 : 0.2;
  realm.favour[f.id] = clamp((realm.favour[f.id] ?? 0) + 8 * k, 0, 100);
  realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) - 4 * k, 0, 100);
  const rl = realm.relations?.[f.id];
  if (rl) rl.trust = clamp(rl.trust + 5 * k, -50, 60);
  ctx.emit('action', { action: 'court', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, cost }, { realm: realm.id, ...(envoy ? { who: envoy.id } : {}), ...(realm.rulerId ? { by: realm.rulerId } : {}) });
  return r;
}
