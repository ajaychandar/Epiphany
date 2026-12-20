// The economy: what the faith collects, what it costs to keep, and what things cost.
//
// Principles:
//   - Collection needs organisation. Members give in proportion to their means,
//     the faith's demands and their fervor, but a movement can only gather it
//     from as many people as its organisers and institutions can reach; past
//     that, more followers bring in less and less.
//   - A bigger faith costs more to keep: the work of the faith (gatherings,
//     travel, care of the flock) scales with followers, and people in roles
//     need stipends. Unpaid, fervor and goodwill suffer.
//   - Actions cost what their scale implies: feeding a region depends on its
//     size, a retreat on the size of the flock, gifts at court on how high the
//     faith already stands.
//   - Hoards leak: a fat treasury draws thieves.
// Every change goes through coinFlow, so the year's accounts are visible.

import { tractForce } from './tracts';
import { loyaltyOf, remember } from './characters';
import type { Ctx } from './ctx';
import { controlProfile } from './control';
import {
  CLASSES,
  activeMembers,
  clamp,
  coinFlow,
  followers,
  nodeFollowers,
  playerFaith,
  type GameState,
} from './state';

export const ECONOMY = {
  /** Tithe per follower-unit of means (see tithes()). */
  titheRate: 0.01,
  /** Freewill offerings: coin a year from each town with a congregation, at full fervor. */
  offeringPerRegion: 0.7,
  offeringMinFollowers: 30,
  offeringRegionCap: 10,
  /** Followers the faith can collect from with no organisation at all. */
  reachBase: 2500,
  /** Added reach per organiser and per standing institution. */
  reachPerOrganiser: 2500,
  reachPerInstitution: 4000,
  /** The work of the faith, coin per 1,000 followers per year. */
  carePer1000: 0.35,
  /** Stipends: per member holding a role, plus per inner-circle member. */
  stipendRole: 0.3,
  stipendInner: 0.7,
  /** Coin above this leaks away each year at hoardLeak. */
  hoardFree: 200,
  hoardLeak: 0.05,
};

/** Relative giving capacity per class. */
export const CLASS_WEALTH = [0.1, 0.3, 1, 3, 8];

/** How many followers the faith's organisation can collect from. */
export function reach(s: GameState): number {
  const f = playerFaith(s);
  const organisers = activeMembers(s, f.id).filter((c) => c.role === 'organiser').length;
  const insts = s.institutions.filter((i) => i.faithId === f.id && i.stability > 0).length;
  return ECONOMY.reachBase + organisers * ECONOMY.reachPerOrganiser + insts * ECONOMY.reachPerInstitution;
}

/** Share of what members would give that actually reaches the treasury, 0..1. */
export function collection(s: GameState): number {
  const F = followers(s, s.playerFaithId);
  if (F <= 0) return 1;
  const R = reach(s);
  return (R * (1 - Math.exp(-F / R))) / F;
}

/** What members would give this year if all of it could be collected. */
export function grossTithes(s: GameState): number {
  const faith = playerFaith(s);
  let t = 0;
  for (const n of s.nodes) {
    const f = nodeFollowers(n, faith.id);
    if (f <= 0) continue;
    const wealth = CLASSES.reduce((a, _, i) => a + n.classMix[i] * CLASS_WEALTH[i], 0);
    t += f * wealth * (0.5 + faith.doctrine.strictness / 20) * (0.4 + (n.fervor[faith.id] ?? 0) / 100) * ECONOMY.titheRate * (faith.tractAim === 'giving' ? 1 + tractForce(faith) * 0.3 : 1);
  }
  return t;
}

/** Small congregations pass the plate however few they are: it keeps a young faith alive. */
export function offerings(s: GameState): number {
  const f = playerFaith(s);
  const urge = 1 + (f.tractAim === 'giving' ? tractForce(f) * 0.3 : 0);
  let sum = 0;
  let n = 0;
  for (const r of s.regions) {
    let fol = 0;
    let fv = 0;
    for (const node of s.nodes) {
      if (node.regionId !== r.id) continue;
      const x = nodeFollowers(node, f.id);
      fol += x;
      fv += x * (node.fervor[f.id] ?? 0);
    }
    if (fol < ECONOMY.offeringMinFollowers) continue;
    sum += ECONOMY.offeringPerRegion * (0.3 + fv / fol / 100);
    if (++n >= ECONOMY.offeringRegionCap) break;
  }
  return sum * urge;
}

export const COLLECTION = { cooldown: 3, base: 5, perRoot: 0.35, cap: 70 };

/** What a collection would raise now, before the roll. */
export function collectionYield(s: GameState): number {
  const f = playerFaith(s);
  const fol = followers(s, f.id);
  let fv = 0;
  let w = 0;
  for (const n of s.nodes) {
    const x = nodeFollowers(n, f.id);
    fv += x * (n.fervor[f.id] ?? 0);
    w += x;
  }
  const fresh = (f.collectedYear ?? -99) <= s.year - COLLECTION.cooldown ? 1 : 0.35;
  return Math.min(COLLECTION.cap, (COLLECTION.base + Math.sqrt(fol) * COLLECTION.perRoot) * (0.4 + fv / Math.max(1, w) / 100)) * fresh;
}

export function careCost(s: GameState): number {
  return (followers(s, s.playerFaithId) / 1000) * ECONOMY.carePer1000;
}

export function stipends(s: GameState): number {
  const f = playerFaith(s);
  return activeMembers(s, f.id).reduce((a, c) => a + (c.role ? ECONOMY.stipendRole : 0) + (c.rank >= 2 ? ECONOMY.stipendInner : 0), 0);
}

// ---------------------------------------------------------------- action costs

export const COIN_GIFT = 10;
export const PROTECTION_COST = 5;

export function almsCost(s: GameState, regionId: string): number {
  const r = s.regions.find((x) => x.id === regionId);
  return Math.round(8 + (r?.pop ?? 40000) / 5000);
}

export function renewalCost(s: GameState): number {
  return Math.round(10 + followers(s, s.playerFaithId) / 1500);
}

export function courtCost(s: GameState, realmId: string): number {
  const realm = s.realms.find((r) => r.id === realmId);
  return Math.round(15 + (realm?.favour[s.playerFaithId] ?? 0) * 0.4);
}

// ---------------------------------------------------------------- yearly step

export function treasuryStep(ctx: Ctx): number {
  const { s, content } = ctx;
  const faith = playerFaith(s);
  // Income.
  const giving = 1 + controlProfile(s, content, faith).income; // "give everything" multiplies what members hand over
  const tithes = grossTithes(s) * giving * collection(s);
  let organisers = 0;
  let patrons = 0;
  for (const c of activeMembers(s, faith.id)) {
    if (c.role === 'organiser') organisers += c.stats.int * 0.4;
    if (c.role === 'patron') {
      const means = c.cls === 'elite' ? 16 : c.cls === 'wealthy' ? 10 : 3;
      patrons += loyaltyOf(c) > 0 ? means : means * 0.3;
    }
  }
  coinFlow(s, 'tithes', tithes);
  coinFlow(s, 'offerings', offerings(s) * giving);
  coinFlow(s, 'organisers', organisers);
  coinFlow(s, 'patrons', patrons);

  // Running costs. Stipends first: people notice when they are not paid.
  const due = stipends(s);
  const paid = -coinFlow(s, 'stipends', -due);
  if (paid < due - 0.01)
    for (const c of activeMembers(s, faith.id))
      if (c.id !== faith.leaderId && (c.role || c.rank >= 2)) remember(c, { year: s.year, kind: 'slighted', about: faith.leaderId ?? undefined, weight: 2, note: 'unpaid' });
  const care = careCost(s);
  const cared = -coinFlow(s, 'care', -care);
  if (cared < care - 0.01) {
    // Neglected: gatherings lapse, the poor go unhelped.
    const k = 1 - cared / Math.max(1, care);
    for (const n of s.nodes) if (n.fervor[faith.id]) n.fervor[faith.id] = clamp(n.fervor[faith.id] - 3 * k, 0, 100);
    if (k > 0.5 && s.year % 3 === 0) ctx.emit('treasury', { event: 'neglect' });
  }

  // Hoards leak.
  if (s.coin > ECONOMY.hoardFree) coinFlow(s, 'theft', -(s.coin - ECONOMY.hoardFree) * ECONOMY.hoardLeak);
  return tithes + organisers + patrons;
}
