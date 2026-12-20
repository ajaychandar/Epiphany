// Kin faiths: how the player's breakaways stand toward it.
//
// A region the leadership treated well that still goes its own way becomes a
// sister church: it rarely poaches, and a second house of the same family splits
// the ruler's suspicion. A region that was corrected, silenced and ignored leaves
// angry: a hostile rival that denounces the faith to the authorities, claims to be
// the true faith in its towns, and at worst sends zealots. Hostility moves: rivals
// competing for the same towns sour; the Make peace action cools them.
// Given decades, any breakaway drifts toward what its own people want and stops
// being a branch at all: it takes its own name, an independent religion.

import { ALLIANCE } from './alliance';
import { martyr } from './actors';
import type { Content } from './content';
import type { Ctx } from './ctx';
import { check, statMod, type CheckResult } from './dice';
import { memberWish } from './doctrine';
import {
  AXES,
  activeMembers,
  clamp,
  coinFlow,
  drift,
  followers,
  nodeShare,
  playerFaith,
  realmOfNode,
  type Faith,
  type GameState,
} from './state';

export const KIN = {
  /** Hostility at or above this: a hostile rival. At or below sisterAt: a sister church. */
  hostileAt: 65,
  sisterAt: 30,
  /** Hostility a breakaway starts with, by why it left. Variant splits are computed from grievance. */
  start: { heresy: 60, revelation: 55, succession: 50, variant: 20 } as Record<string, number>,
  defaultStart: 45,
  /** Grievance: from a visit to correct the region, a failed one, a seer silenced there, a year unheard. */
  visit: 8,
  visitFailed: 14,
  silenced: 12,
  unheard: 1.5,
  decay: 1,
  recognisedDecay: 3,
  /** At the split: recognised regions leave as friends; refused ones as enemies. */
  recognisedBonus: -25,
  refusedPenalty: 5,
  /** How much of a region's grievance carries into the breakaway's hostility. */
  grievanceWeight: 0.8,
  /** Yearly drift of hostility: shared towns sour relations; otherwise they cool. */
  overlapAt: 0.25,
  sour: 1.5,
  sisterSour: 0.3,
  cool: 0.7,
  /** A sister church draws off some of the ruler's attention where it is strong. */
  shelter: 1.5,
  /** Independence: after this many years, and once doctrine has moved this far from ours. */
  independentAfter: 25,
  independentDrift: 20,
  independentRate: 0.05,
};

export type Disposition = 'sister' | 'rival' | 'hostile';

/** How a movement stands toward the player's faith. Upstarts with no history are plain rivals. */
export function disposition(f: Faith): Disposition {
  const h = f.hostility ?? KIN.defaultStart;
  return h >= KIN.hostileAt ? 'hostile' : h <= KIN.sisterAt ? 'sister' : 'rival';
}

export function addGrievance(f: Faith, regionId: string, amount: number) {
  const g = (f.grievance ??= {});
  g[regionId] = clamp((g[regionId] ?? 0) + amount, 0, 100);
}

/** Hostility a breakaway starts with. A variant's depends on how its region was treated. */
export function startingHostility(origin: Faith, cause: string, regionId: string, ruthless: number, recognised: boolean): number {
  if (cause !== 'variant') return KIN.start[cause] ?? KIN.defaultStart;
  const g = origin.grievance?.[regionId] ?? 0;
  return clamp(KIN.start.variant + g * KIN.grievanceWeight + (recognised ? KIN.recognisedBonus : KIN.refusedPenalty) + (ruthless - 10), 0, 100);
}

/** Yearly grievance in each region: unheard warnings build it; time (and recognition) heals it. */
export function grievanceStep(s: GameState, f: Faith, warnAt: number) {
  const g = (f.grievance ??= {});
  for (const region of s.regions) {
    const t = f.variantTension?.[region.id] ?? 0;
    const recognised = f.recognised?.includes(region.id);
    let v = g[region.id] ?? 0;
    if (t >= warnAt && !recognised) v += KIN.unheard;
    v -= recognised ? KIN.recognisedDecay : KIN.decay;
    if (v > 0) g[region.id] = clamp(v, 0, 100);
    else delete g[region.id];
  }
}

/** Where both faiths live, weighted by the kin faith's own size. */
export function overlap(s: GameState, kin: Faith, pid: string): number {
  let shared = 0;
  let own = 0;
  for (const n of s.nodes) {
    const k = nodeShare(n, kin.id);
    if (k <= 0) continue;
    own += k * n.pop;
    shared += Math.min(k, nodeShare(n, pid)) * n.pop;
  }
  return own > 0 ? shared / own : 0;
}

const NAMINGS = ['the Way of {word}', 'the {word} Communion', 'the {word} Rite', 'the Children of {word}', 'the {word} Covenant', 'the Light of {word}'];

/** Yearly: hostility drifts; sisters shelter; old breakaways become religions of their own. */
export function kinStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const p = playerFaith(s);
  for (const kin of s.faiths) {
    if (kin.kind !== 'movement' || kin.isPlayer || kin.parentId !== p.id) continue;
    if (followers(s, kin.id) < 1) continue;
    const before = disposition(kin);
    const h = kin.hostility ?? KIN.defaultStart;
    // Rivals for the same towns sour; a sister church shares them more peaceably.
    const sour = overlap(s, kin, p.id) > KIN.overlapAt ? KIN.sour * (before === 'sister' ? KIN.sisterSour : 1) : 0;
    kin.hostility = clamp(h + sour - KIN.cool, 0, 100);
    const after = disposition(kin);
    if (after !== before) ctx.emit('rival', { move: after === 'hostile' ? 'sours' : after === 'sister' ? 'warms' : before === 'hostile' ? 'cools' : 'drifts' }, { rival: kin.id });
    if (after === 'sister') shelter(s, kin, p);
    if (!kin.independent) independence(ctx, kin, p, content, rng);
  }
}

/** A sister church where it is strong splits the ruler's suspicion between two houses. */
function shelter(s: GameState, kin: Faith, p: Faith) {
  for (const realm of s.realms) {
    let k = 0;
    let pop = 0;
    for (const n of s.nodes)
      if (realmOfNode(s, n) === realm) {
        k += nodeShare(n, kin.id) * n.pop;
        pop += n.pop;
      }
    const share = k / Math.max(1, pop);
    if (share > 0.005) realm.heat[p.id] = clamp((realm.heat[p.id] ?? 0) - KIN.shelter * Math.min(1, share * 10), 0, 100);
  }
}

function independence(ctx: Ctx, kin: Faith, p: Faith, content: Content, rng: Ctx['rng']) {
  const { s } = ctx;
  if (s.year - kin.foundedYear < KIN.independentAfter / 2) return;
  // Its own people pull it their own way, as ours pull us.
  const home = kin.homeRegionId;
  const wish = memberWish(s, content, kin, home);
  for (const ax of AXES) kin.doctrine[ax] = clamp(kin.doctrine[ax] + (wish.target[ax] - kin.doctrine[ax]) * KIN.independentRate, -10, 10);
  if (kin.hostility !== undefined && disposition(kin) === 'hostile') kin.doctrine.exclusivity = clamp(kin.doctrine.exclusivity + 0.1, -10, 10); // enemies define themselves against us
  if (s.year - kin.foundedYear < KIN.independentAfter || drift(kin.doctrine, p.doctrine) < KIN.independentDrift) return;
  const old = kin.name;
  const region = s.regions.find((r) => r.id === home);
  const places = region ? region.nodeIds.map((id) => s.nodes.find((n) => n.id === id)!.name).filter((n) => !/^the /i.test(n)) : [];
  const word = places.length ? rng.pick(places) : region?.name ?? old.replace(/^the /, '');
  kin.name = rng.pick(NAMINGS).replace('{word}', word);
  kin.independent = true;
  ctx.emit('rival', { move: 'independent', old, name: kin.name }, { rival: kin.id, ...(home ? { region: home } : {}) });
}

// ---------------------------------------------------------------- hostile moves (played by the rival AI)

/** Denounce us to the authorities of a realm where both faiths live. */
export function denounce(ctx: Ctx, kin: Faith, realmId: string) {
  const { s } = ctx;
  const p = playerFaith(s);
  const realm = s.realms.find((r) => r.id === realmId)!;
  const k = (1 + (kin.hostility ?? 50) / 100) * (kin.allies ? ALLIANCE.denounceBoost : 1);
  realm.heat[p.id] = clamp((realm.heat[p.id] ?? 0) + 6 * k, 0, 100);
  const rel = realm.relations[p.id];
  if (rel) rel.trust = clamp(rel.trust - 4, -50, 60);
  p.notoriety = clamp(p.notoriety + 2, 0, 100);
  ctx.emit('rival', { move: 'denounce' }, { rival: kin.id, realm: realm.id, ...(kin.leaderId ? { who: kin.leaderId } : {}) });
}

/** Claim to be the true faith in one of our towns: they win converts and our faithful doubt. */
export function claimTrueFaith(ctx: Ctx, kin: Faith, nodeId: string, push: number) {
  const { s } = ctx;
  const p = playerFaith(s);
  const n = s.nodes.find((x) => x.id === nodeId)!;
  n.preach[kin.id] = (n.preach[kin.id] ?? 0) + push * 1.5;
  if (n.fervor[p.id]) n.fervor[p.id] = clamp(n.fervor[p.id] - 6, 0, 100);
  ctx.emit('rival', { move: 'claim' }, { rival: kin.id, where: n.id, ...(kin.leaderId ? { who: kin.leaderId } : {}) });
}

/** Zealots strike at our people. A death makes a martyr of them; the zealots bring Heat on their own house. */
export function zealots(ctx: Ctx, kin: Faith) {
  const { s, rng } = ctx;
  const p = playerFaith(s);
  const regions = new Set(s.nodes.filter((n) => nodeShare(n, kin.id) > 0.02).map((n) => n.regionId));
  const marks = activeMembers(s, p.id).filter((c) => c.status === 'free' && c.id !== p.leaderId && regions.has(c.regionId));
  if (!marks.length) return false;
  const victim = rng.pick(marks);
  const realm = realmOfNode(s, s.nodes.find((n) => n.id === victim.nodeId)!);
  realm.heat[kin.id] = clamp((realm.heat[kin.id] ?? 0) + 12, 0, 100);
  kin.notoriety = clamp(kin.notoriety + 8, 0, 100);
  ctx.emit('rival', { move: 'zealots' }, { rival: kin.id, who: victim.id, realm: realm.id });
  martyr(ctx, victim);
  return true;
}

// ---------------------------------------------------------------- the player's act

export function peaceCost(s: GameState, faithId: string): number {
  return Math.round(15 + followers(s, faithId) / 3000);
}

export function peaceError(s: GameState, faithId: string): string | null {
  const kin = s.faiths.find((f) => f.id === faithId);
  if (!kin || kin.isPlayer || kin.kind !== 'movement' || followers(s, kin.id) < 1) return 'No such movement.';
  if (kin.parentId !== s.playerFaithId) return 'Only a faith that broke from ours can be reconciled with.';
  if ((kin.hostility ?? KIN.defaultStart) <= KIN.sisterAt) return 'They are already a sister church.';
  if (s.coin < peaceCost(s, faithId)) return `Gifts and a delegation cost ${peaceCost(s, faithId)} coin.`;
  return null;
}

/** Make peace with a breakaway: a delegation, gifts and the old ties remembered. */
export function makePeace(ctx: Ctx, faithId: string): CheckResult {
  const { s, rng } = ctx;
  const p = playerFaith(s);
  const kin = s.faiths.find((f) => f.id === faithId)!;
  const cost = peaceCost(s, faithId);
  coinFlow(s, 'visits', -cost);
  const envoy = activeMembers(s, p.id)
    .filter((c) => c.status === 'free')
    .sort((a, b) => b.stats.cha + b.stats.emp - (a.stats.cha + a.stats.emp))[0];
  const h = kin.hostility ?? KIN.defaultStart;
  const r = check(rng, envoy ? statMod(envoy.stats.cha) + Math.floor(statMod(envoy.stats.emp) / 2) : 0, 8 + Math.floor(h / 12));
  const before = disposition(kin);
  kin.hostility = clamp(h + (r.band === 'triumph' ? -45 : r.band === 'success' ? -30 : r.band === 'partial' ? -15 : 5), 0, 100);
  ctx.emit('action', { action: 'peace', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, cost, name: kin.name }, { rival: kin.id, ...(envoy ? { who: envoy.id } : {}) });
  const after = disposition(kin);
  if (after !== before && after === 'sister') ctx.emit('rival', { move: 'warms' }, { rival: kin.id });
  return r;
}
