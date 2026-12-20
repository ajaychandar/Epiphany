// Social dynamics (design doc): groups, upliftment and leader conversion.
//
// Everyone belongs to one of ten groups: a class in either urban or rural
// settlements (content/groups.json), each with a standing in the old order and
// a relationship table (allied, rival, dependent). One reaction formula drives
// how every group feels about the faith (its mood, -40..40):
//
//   target = own conversion (+8)
//          + each converted group: allies +9, rivals -11, patrons' dependents +10, scaled by tie strength
//          + the group the faith is "coded" as (allies +6, rivals -8)
//          + an equality tenet: low-status groups +10, high-status -10
//          + upliftment: delivered promises (+) or broken ones (-)
//          + dependents echo their patrons' mood either way
//   mood moves a quarter of the way to its target each year, and feeds each
//   node's appeal in proportion to that group's share of its people.
//
// Past a threshold a hostile, well-placed group counter-mobilises: it rallies to
// the old church, radicalises, or backs a rival movement. Upliftment and leader
// conversion (notables who bring dependents as a block) live here too.

import { loyaltyOf, makeCharacter, nameGenFor, remember } from './characters';
import type { Content, GroupSpec } from './content';
import type { Ctx } from './ctx';
import { check, statMod } from './dice';
import { Rng } from './rng';
import { connectorScore, neighbours } from './network';
import {
  CLASSES,
  activeMembers,
  charById,
  clamp,
  coinFlow,
  followers,
  nodeById,
  nodeFollowers,
  playerFaith,
  realmOfNode,
  rel,
  type Character,
  type Faith,
  type GameState,
  type GroupsState,
  type NetNode,
} from './state';

export const GROUPS = {
  /** Share of a group's people in the faith that counts as "converted". */
  converted: 0.18,
  unconverted: 0.08,
  minMembers: 120,
  /** Share of our members a group must make up (with hysteresis) for the faith to be coded as theirs... */
  coded: 0.26,
  codedKeep: 0.2,
  /** ...and at least this much over-represented compared with its share of the population. */
  over: 1.3,
  overKeep: 1.15,
  /** Appeal delta per point of mood at a node entirely of one group. */
  appeal: 0.012,
  moodStep: 0.25,
  counterAt: -16,
  counterGap: 12,
  upliftCost: 20,
  /** Block size by roll band: the fraction of a node's unconverted people who follow. */
  block: { partial: 0.2, success: 0.45, triumph: 0.65 } as Record<string, number>,
  /** Fervor of people who followed a notable rather than the faith. */
  nominal: 12,
  wooCost: 15,
};

export function groupsState(f: Faith): GroupsState {
  return (f.groups ??= { mood: {}, converted: {}, offered: {}, delivered: {}, counter: {}, blocks: [] });
}

// ---------------------------------------------------------------- who belongs where

interface Index {
  byCell: Map<string, string>;
  specs: Map<string, GroupSpec>;
}
const idx = new WeakMap<Content, Index>();
function index(content: Content): Index {
  let i = idx.get(content);
  if (!i) {
    i = { byCell: new Map(), specs: new Map() };
    for (const g of content.groups) {
      i.specs.set(g.id, g);
      for (const c of g.classes) i.byCell.set(`${g.urban}:${c}`, g.id);
    }
    idx.set(content, i);
  }
  return i;
}

export const isUrban = (n: NetNode) => n.kind === 'quarter' || n.kind === 'town';
export const groupSpec = (content: Content, id: string): GroupSpec => index(content).specs.get(id)!;

/** The share of a node's people in each group. */
export function nodeGroups(content: Content, n: NetNode): Record<string, number> {
  const i = index(content);
  const out: Record<string, number> = {};
  CLASSES.forEach((c, k) => {
    const gid = i.byCell.get(`${isUrban(n)}:${c}`)!;
    out[gid] = (out[gid] ?? 0) + n.classMix[k];
  });
  return out;
}

/** Which classes a faith's doctrine draws: flat, poor faiths pull the poor; strict, prosperous ones the comfortable. */
function lean(f: Faith): number {
  return clamp((-f.doctrine.wealth * 0.5 - f.doctrine.authority * 0.5) / 12, -0.7, 0.7);
}

export interface GroupRow {
  id: string;
  label: string;
  members: number;
  size: number;
  share: number;
  mood: number;
  status: number;
  converted: boolean;
  offered: boolean;
  delivered: number;
}

/** Members and size of every group, for the faith. */
export function groupRows(s: GameState, content: Content, f: Faith): GroupRow[] {
  const st = groupsState(f);
  const i = index(content);
  const members: Record<string, number> = {};
  const size: Record<string, number> = {};
  const l = lean(f);
  for (const n of s.nodes) {
    const fol = nodeFollowers(n, f.id);
    const urban = isUrban(n);
    let norm = 0;
    const aff = CLASSES.map((_, k) => {
      const a = n.classMix[k] * (1 + (l * (2 - k)) / 2);
      norm += a;
      return a;
    });
    CLASSES.forEach((c, k) => {
      const gid = i.byCell.get(`${urban}:${c}`)!;
      size[gid] = (size[gid] ?? 0) + n.pop * n.classMix[k];
      if (fol > 0 && norm > 0) members[gid] = (members[gid] ?? 0) + (fol * aff[k]) / norm;
    });
  }
  return content.groups.map((g) => ({
    id: g.id,
    label: g.label,
    members: members[g.id] ?? 0,
    size: size[g.id] ?? 0,
    share: (members[g.id] ?? 0) / Math.max(1, size[g.id] ?? 1),
    mood: st.mood[g.id] ?? 0,
    status: g.status,
    converted: !!st.converted[g.id],
    offered: st.offered[g.id] !== undefined,
    delivered: st.delivered[g.id] ?? 0,
  }));
}

/** How the faith is seen, e.g. "a labourers' faith", if one group dominates its membership. */
export function codedAs(content: Content, f: Faith): string | null {
  const id = f.groups?.coded;
  return id ? groupSpec(content, id).faithLabel : null;
}

/** Appeal shift for a node from how its groups feel about the faith (added to every persona). */
export function groupPull(content: Content, f: Faith, n: NetNode): number {
  const st = f.groups;
  if (!st) return 0;
  let pull = 0;
  const w = nodeGroups(content, n);
  for (const [gid, share] of Object.entries(w)) pull += share * (st.mood[gid] ?? 0);
  return pull * GROUPS.appeal;
}

// ---------------------------------------------------------------- the yearly step

function relationsOf(content: Content, gid: string) {
  return content.groupRelations
    .filter((r) => r.a === gid || r.b === gid)
    .map((r) => ({ other: r.a === gid ? r.b : r.a, type: r.type, w: r.w, dependentIsMe: r.type === 'dependent' && r.a === gid }));
}

/** The equality tenet: a flat-authority faith promises standing to the low and threatens the high. */
export function equality(f: Faith): number {
  return clamp((-f.doctrine.authority - 2) / 6, 0, 1);
}

function target(content: Content, f: Faith, gid: string): number {
  const st = groupsState(f);
  const spec = groupSpec(content, gid);
  let t = st.converted[gid] ? 8 : 0;
  for (const r of relationsOf(content, gid)) {
    const conv = st.converted[r.other] ? 1 : 0;
    if (r.type === 'allied') t += 9 * r.w * conv;
    else if (r.type === 'rival') t -= 11 * r.w * conv;
    else if (r.dependentIsMe) t += 10 * r.w * conv + 0.4 * r.w * (st.mood[r.other] ?? 0); // follow the patron, either way
    if (st.coded && st.coded === r.other) t += r.type === 'allied' ? 6 * r.w : r.type === 'rival' ? -8 * r.w : 0;
  }
  const eq = equality(f);
  if (spec.status <= 0.35) t += 10 * eq;
  else if (spec.status >= 0.7) t -= 10 * eq;
  if (st.offered[gid] !== undefined) t += ((st.delivered[gid] ?? 0) - 40) / 4;
  return t;
}

/** Realms where a group has the most people. */
function mainRealm(s: GameState, content: Content, gid: string) {
  const pop = new Map<string, number>();
  for (const n of s.nodes) {
    const w = nodeGroups(content, n)[gid] ?? 0;
    if (w <= 0) continue;
    const r = realmOfNode(s, n);
    pop.set(r.id, (pop.get(r.id) ?? 0) + n.pop * w);
  }
  const best = [...pop.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? s.realms.find((r) => r.id === best[0])! : undefined;
}

export function groupsStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const st = groupsState(f);
  const rows = groupRows(s, content, f);
  const total = rows.reduce((a, r) => a + r.members, 0);
  const label = (gid: string) => groupSpec(content, gid).label;

  // Conversions and the shock of each on its allies and rivals.
  for (const r of rows) {
    const was = !!st.converted[r.id];
    if (!was && r.share >= GROUPS.converted && r.members >= GROUPS.minMembers) {
      st.converted[r.id] = true;
      ctx.emit('group', { event: 'converted', group: r.label });
      for (const rr of relationsOf(content, r.id)) {
        const k = rr.type === 'allied' ? 4 : rr.type === 'rival' ? -6 : 0;
        if (k) st.mood[rr.other] = clamp((st.mood[rr.other] ?? 0) + k * rr.w, -40, 40);
      }
      // Elites watching the low convert see a threat and lean on the ruler.
      if (r.status <= 0.35) {
        const realm = mainRealm(s, content, r.id);
        if (realm) realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 4, 0, 100);
      }
      if (equality(f) > 0.3 && r.status <= 0.35 && st.offered[r.id] === undefined) {
        st.offered[r.id] = s.year;
        st.delivered[r.id] = 30;
      }
    } else if (was && r.share < GROUPS.unconverted) st.converted[r.id] = false;
  }

  // Coding: the faith is identified with the group that dominates it.
  // The group most over-represented among us, if it is also a large part of the flock.
  const popTotal = rows.reduce((a, r) => a + r.size, 0);
  const odds = (r: GroupRow) => (total > 0 ? r.members / total / Math.max(1e-6, r.size / popTotal) : 0);
  const top = [...rows].filter((r) => r.members / Math.max(1, total) >= (st.coded === r.id ? GROUPS.codedKeep : GROUPS.coded)).sort((a, b) => odds(b) - odds(a))[0];
  const bar = st.coded === top?.id ? GROUPS.overKeep : GROUPS.over;
  const coded = top && total >= 300 && odds(top) >= bar ? top.id : undefined;
  if (coded !== st.coded) {
    st.coded = coded;
    if (coded) ctx.emit('group', { event: 'coded', group: label(coded), faith: groupSpec(content, coded).faithLabel });
    else ctx.emit('group', { event: 'uncoded' });
  }

  // Delivery on upliftment: institutions help; promises decay if not kept.
  const helpers = s.institutions.filter((i) => i.faithId === f.id && ['school', 'granary', 'meetingHouse'].includes(i.type)).length;
  const meals = f.practices.includes('sharedMeals') ? 3 : 0;
  for (const gid of Object.keys(st.offered)) {
    const before = st.delivered[gid] ?? 0;
    st.delivered[gid] = clamp(before - 3 + Math.min(8, helpers * 2) + meals, 0, 100);
    if (before >= 25 && st.delivered[gid] < 25 && converted(st, gid)) ctx.emit('group', { event: 'disillusion', group: label(gid) });
    if (st.delivered[gid] < 25)
      for (const n of s.nodes) if ((nodeGroups(content, n)[gid] ?? 0) >= 0.4 && n.fervor[f.id] !== undefined) n.fervor[f.id] = clamp(n.fervor[f.id] - 0.8, 0, 100);
  }

  // Moods move toward their targets.
  const next: Record<string, number> = {};
  for (const g of content.groups) next[g.id] = clamp((st.mood[g.id] ?? 0) + (target(content, f, g.id) - (st.mood[g.id] ?? 0)) * GROUPS.moodStep, -40, 40);
  st.mood = next;

  // Where the powerful are threatened by equality, heat rises.
  const eq = equality(f);
  if (eq > 0.3)
    for (const realm of s.realms) {
      if (realm.stub) continue;
      let top = 0;
      let pop = 0;
      let ours = 0;
      for (const rg of s.regions) {
        if (rg.realmId !== realm.id) continue;
        for (const id of rg.nodeIds) {
          const n = nodeById(s, id);
          pop += n.pop;
          top += n.pop * (n.classMix[3] + n.classMix[4]);
          ours += nodeFollowers(n, f.id);
        }
      }
      if (ours >= 50 && pop > 0) realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + eq * 2.5 * (top / pop), 0, 100);
    }

  // Counter-mobilisation: a hostile, well-placed group acts.
  for (const r of rows) {
    const spec = groupSpec(content, r.id);
    if (st.mood[r.id] > GROUPS.counterAt || st.converted[r.id] || spec.status < 0.4) continue;
    if (s.year - (st.counter[r.id] ?? -99) < GROUPS.counterGap) continue;
    const realm = mainRealm(s, content, r.id);
    if (!realm) continue;
    const rival = s.faiths.find((x) => x.kind === 'movement' && !x.isPlayer && x.id !== f.id && followers(s, x.id) >= 100 && realmOfNode(s, s.nodes.find((n) => nodeFollowers(n, x.id) > 5) ?? s.nodes[0]).id === realm.id);
    const mode = rng.weighted(['church', 'radicalise', 'rival'] as const, (m) => (m === 'church' ? 1 : m === 'radicalise' ? (spec.status >= 0.7 ? 0.8 : 0.3) : rival ? 0.7 : 0))!;
    st.counter[r.id] = s.year;
    st.mood[r.id] = -8;
    if (mode === 'church') {
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 8, 0, 100);
      rel(realm, f.id).churchGrudge += 8;
      rel(realm, f.id).lobby += 3;
    } else if (mode === 'radicalise') {
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 5, 0, 100);
      f.notoriety = clamp(f.notoriety + 5, 0, 100);
    } else if (rival) {
      for (const n of s.nodes) {
        if ((nodeGroups(content, n)[r.id] ?? 0) < 0.15 || realmOfNode(s, n).id !== realm.id) continue;
        const m = n.members[f.id];
        const rm = (n.members[rival.id] ??= m ? m.map(() => 0) : []);
        if (!m) continue;
        for (let k = 0; k < m.length; k++) {
          const take = m[k] * 0.05;
          m[k] -= take;
          rm[k] += take;
        }
      }
    }
    ctx.emit('group', { event: `counter-${mode === 'rival' && !rival ? 'church' : mode}`, group: r.label, ...(rival ? { rival: rival.name } : {}) }, { realm: realm.id, ...(rival ? { rival: rival.id } : {}) });
  }

  blocksStep(ctx);
}

const converted = (st: GroupsState, gid: string) => !!st.converted[gid];

// ---------------------------------------------------------------- upliftment

export function upliftError(s: GameState, content: Content, groupId: string): string | null {
  const g = content.groups.find((x) => x.id === groupId);
  if (!g) return 'Unknown group.';
  if (g.status > 0.5) return 'They already have standing; upliftment is for the low.';
  if (s.coin < GROUPS.upliftCost) return `Upliftment costs ${GROUPS.upliftCost} coin.`;
  const row = groupRows(s, content, playerFaith(s)).find((r) => r.id === groupId)!;
  return row.members < 30 ? 'We have no one of theirs to raise up.' : null;
}

/** Equal standing, schooling, a seat in the circle and mutual aid for a low-status group. High-status groups see it as a threat. */
export function uplift(ctx: Ctx, groupId: string) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const st = groupsState(f);
  const spec = groupSpec(content, groupId);
  coinFlow(s, 'uplift', -GROUPS.upliftCost);
  st.offered[groupId] = s.year;
  st.delivered[groupId] = clamp((st.delivered[groupId] ?? 0) + 35, 0, 100);
  st.mood[groupId] = clamp((st.mood[groupId] ?? 0) + 6, -40, 40);
  // Leadership roles: the most devout of them gets a place.
  const urbanCls = new Set(spec.classes);
  const pick = activeMembers(s, f.id)
    .filter((c) => c.id !== f.leaderId && urbanCls.has(c.cls))
    .sort((a, b) => b.stats.dev + b.stats.cha - (a.stats.dev + a.stats.cha))[0];
  if (pick) {
    pick.rank = Math.max(pick.rank, 1);
    pick.loyalty.gratitude += 8;
  }
  for (const g of content.groups) if (g.status >= 0.7) st.mood[g.id] = clamp((st.mood[g.id] ?? 0) - 5, -40, 40);
  f.doctrine.authority = clamp(f.doctrine.authority - 0.3, -10, 10);
  const realm = mainRealm(s, content, groupId);
  if (realm) realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 3, 0, 100);
  ctx.emit('group', { event: 'uplift', group: spec.label }, pick ? { who: pick.id } : {});
}

// ---------------------------------------------------------------- notables and leader conversion

/** Dependents of a notable's node: its own people and those bound to it by patronage or kin. */
export function blockNodes(s: GameState, nodeId: string): NetNode[] {
  const out = [nodeById(s, nodeId)];
  for (const nb of neighbours(s, nodeId)) if ((nb.type === 'patronage' && !nb.patron) || (nb.type === 'kin' && nb.w >= 0.5)) out.push(nb.node);
  return out;
}

const NOTABLE_TITLES: Record<string, string> = { village: 'village headman', estate: 'steward of the estate', town: 'guild master', quarter: 'quarter elder' };

/** Chiefs, headmen and stewards the faith can try to win over (created at world start on their own random stream). */
export function seedNotables(s: GameState, content: Content) {
  const rng = Rng.derive(s.seed, 'notables');
  const names = nameGenFor(s, rng);
  for (const region of s.regions) {
    const realm = s.realms.find((r) => r.id === region.realmId)!;
    if (realm.stub) continue;
    const nodes = region.nodeIds.map((id) => nodeById(s, id));
    // The best-connected rural node and the largest urban one.
    const rural = nodes.filter((n) => !isUrban(n)).sort((a, b) => blockNodes(s, b.id).length - blockNodes(s, a.id).length)[0];
    const urban = nodes.filter(isUrban).sort((a, b) => b.pop - a.pop)[0];
    for (const n of [rural, urban]) {
      if (!n) continue;
      const c = makeCharacter(s, rng, names, content, {
        regionId: region.id,
        nodeId: n.id,
        cls: n.kind === 'estate' || n.kind === 'town' ? 'wealthy' : 'middling',
        persona: rng.pick(['traditionalist', 'statusSeeker', 'pragmatist'] as const),
        faithId: realm.churchId,
        age: rng.int(38, 62),
        idPrefix: 'n',
      });
      c.title = NOTABLE_TITLES[n.kind];
      c.occupation = c.title;
      c.stats.cha = Math.max(c.stats.cha, 12);
      c.tags.push('notable');
      s.characters.push(c);
    }
  }
}

export const isNotable = (c: Character) => c.tags.includes('notable');
export type Offer = 'title' | 'seat' | 'protector';
export const OFFERS: Record<Offer, { label: string; bonus: number; rank: number }> = {
  title: { label: 'a title in the faith', bonus: 2, rank: 1 },
  seat: { label: 'a seat in the inner circle', bonus: 3, rank: 2 },
  protector: { label: 'recognition as protector of the faith', bonus: 1, rank: 1 },
};

/** Notables within the faith's reach: where it has followers, or one trade route away. */
export function reachableNotables(s: GameState, f: Faith): Character[] {
  const here = new Set<string>();
  for (const r of s.regions) {
    let fol = 0;
    for (const id of r.nodeIds) fol += nodeFollowers(nodeById(s, id), f.id);
    if (fol >= 30) {
      here.add(r.id);
      for (const t of r.trade) here.add(t);
    }
  }
  return s.characters.filter((c) => isNotable(c) && c.status === 'free' && c.faithId !== f.id && here.has(c.regionId));
}

export function wooError(s: GameState, f: Faith, charId: string, offer: Offer): string | null {
  const c = charById(s, charId);
  if (!c || !isNotable(c) || c.status !== 'free' || c.faithId === f.id) return 'No one of that kind to win over.';
  if (!OFFERS[offer]) return 'Unknown offer.';
  if (!reachableNotables(s, f).some((x) => x.id === c.id)) return 'Out of reach: we need followers there or a trade route to it.';
  if (s.coin < GROUPS.wooCost) return `Courting a notable costs ${GROUPS.wooCost} coin.`;
  return null;
}

/** A missionary on station in the notable's region can make the approach: they go in person. */
export function envoyFor(s: GameState, f: Faith, c: Character): Character | undefined {
  return activeMembers(s, f.id).find((m) => m.status === 'free' && m.role === 'missionary' && m.mission?.arrived !== undefined && m.mission.regionId === c.regionId);
}

/** The better of the leader and a missionary on the spot: Charisma, plus a talent for knowing people. */
export function envoyMod(s: GameState, f: Faith, c: Character): number {
  const leader = charById(s, f.leaderId);
  const lead = statMod(leader?.stats.cha ?? 10);
  const m = envoyFor(s, f, c);
  return m ? Math.max(lead, statMod(m.stats.cha) + Math.min(2, Math.floor(connectorScore(s, m)))) : lead;
}

export function wooChance(s: GameState, f: Faith, c: Character, offer: Offer): number {
  const mod = envoyMod(s, f, c) + OFFERS[offer].bonus + (c.persona === 'statusSeeker' && offer !== 'protector' ? 2 : 0) - (c.persona === 'traditionalist' ? 2 : 0);
  const dc = 13 + Math.max(0, Math.floor((c.stats.dev - 10) / 2)) - (c.dark.narc >= 13 ? 2 : 0);
  return clamp((21 - (dc - mod)) / 20, 0.05, 0.95);
}

/** Court a chief, headman or steward. If they come, their dependents follow as a block (nominal converts, low fervor). */
export function woo(ctx: Ctx, charId: string, offer: Offer) {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const c = charById(s, charId)!;
  coinFlow(s, 'court', -GROUPS.wooCost);
  const envoy = envoyFor(s, f, c);
  const mod = envoyMod(s, f, c) + OFFERS[offer].bonus + (c.persona === 'statusSeeker' && offer !== 'protector' ? 2 : 0) - (c.persona === 'traditionalist' ? 2 : 0);
  const dc = 13 + Math.max(0, Math.floor((c.stats.dev - 10) / 2)) - (c.dark.narc >= 13 ? 2 : 0);
  const r = check(rng, mod, dc);
  const realm = s.realms.find((x) => x.id === s.regions.find((g) => g.id === c.regionId)!.realmId)!;
  const refs = { who: c.id, region: c.regionId, realm: realm.id, ...(envoy ? { by: envoy.id } : {}) };
  if (r.band === 'failure') {
    if (envoy) realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 2, 0, 100); // a missionary's clumsy approach is noticed
    // Offended: they take it to the church.
    realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 3, 0, 100);
    rel(realm, f.id).churchGrudge += 3;
    ctx.emit('group', { event: 'woo-failed', offer: OFFERS[offer].label }, refs);
    return;
  }
  if (r.band === 'partial') {
    ctx.emit('group', { event: 'woo-wavers', offer: OFFERS[offer].label }, refs);
    return;
  }
  c.faithId = f.id;
  c.rank = OFFERS[offer].rank;
  c.role = c.cls === 'wealthy' ? 'patron' : 'recruiter';
  c.joinedYear = s.year;
  c.loyalty.gratitude += 12;
  c.loyalty.belief = Math.max(c.loyalty.belief, 2);
  if (offer === 'protector') c.tags.push('protector');
  // The block: dependents follow, low in fervor.
  const nodes = blockNodes(s, c.nodeId);
  const frac = GROUPS.block[r.band] ?? 0.45;
  let won = 0;
  for (const n of nodes) {
    const m = (n.members[f.id] ??= n.personaMix.map(() => 0));
    const before = nodeFollowers(n, f.id);
    for (let i = 0; i < m.length; i++) {
      let others = 0;
      for (const [fid, om] of Object.entries(n.members)) if (fid !== f.id) others += om[i];
      const free = Math.max(0, 1 - m[i] - others);
      m[i] += free * frac * (n.id === c.nodeId ? 1 : 0.7);
    }
    const gained = nodeFollowers(n, f.id) - before;
    won += gained;
    const tot = before + gained;
    n.fervor[f.id] = tot > 0 ? ((n.fervor[f.id] ?? 0) * before + GROUPS.nominal * gained) / tot : GROUPS.nominal;
  }
  groupsState(f).blocks.push({ charId: c.id, nodeIds: nodes.map((n) => n.id), year: s.year });
  // Knock-on: rival groups resent it; a risen leader worries rulers; flat faiths resent special status.
  const gid = [...Object.entries(nodeGroups(content, nodeById(s, c.nodeId)))].sort((a, b) => b[1] - a[1])[0][0];
  for (const rr of relationsOf(content, gid)) if (rr.type === 'rival') groupsState(f).mood[rr.other] = clamp((groupsState(f).mood[rr.other] ?? 0) - 5 * rr.w, -40, 40);
  if (OFFERS[offer].rank >= 2) realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 3, 0, 100);
  if (f.doctrine.authority <= -3 && offer !== 'protector') {
    for (const o of activeMembers(s, f.id)) if (o.id !== c.id && o.id !== f.leaderId && o.stats.dev >= 13) remember(o, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight: 3 });
  }
  f.doctrine.authority = clamp(f.doctrine.authority + 0.2, -10, 10);
  ctx.emit('group', { event: r.band === 'triumph' ? 'woo-triumph' : 'woo', offer: OFFERS[offer].label, won: Math.round(won) }, refs);
}

/** Yearly: single point of failure. If the leader who brought a block is lost or offended, it may leave with them. */
function blocksStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const st = groupsState(f);
  for (const b of st.blocks) {
    if (b.gone) continue;
    const c = charById(s, b.charId);
    if (!c) continue;
    const lost = c.status === 'dead' || c.status === 'departed' || c.faithId !== f.id;
    const offended = !lost && loyaltyOf(c) < -4;
    if (!lost && !offended) continue;
    const p = c.status === 'dead' ? 0.4 : lost ? 0.85 : 0.35;
    if (!rng.chance(p)) {
      if (c.status === 'dead') b.gone = true; // the dependents stayed
      continue;
    }
    b.gone = true;
    let left = 0;
    for (const id of b.nodeIds) {
      const n = nodeById(s, id);
      const m = n.members[f.id];
      if (!m) continue;
      const before = nodeFollowers(n, f.id);
      for (let i = 0; i < m.length; i++) m[i] *= 0.45;
      left += before - nodeFollowers(n, f.id);
      n.fervor[f.id] = Math.max(0, (n.fervor[f.id] ?? 0) - 10);
    }
    if (!lost && offended) {
      c.faithId = s.realms.find((r) => r.id === s.regions.find((g) => g.id === c.regionId)!.realmId)!.churchId;
      c.role = null;
      c.rank = 0;
    }
    f.notoriety = clamp(f.notoriety + 3, 0, 100);
    ctx.emit('group', { event: 'block-leaves', cause: c.status === 'dead' ? 'died' : lost ? 'left' : 'was offended', count: Math.round(left) }, { who: c.id });
  }
}

export function blockOf(f: Faith, charId: string) {
  return f.groups?.blocks.find((b) => b.charId === charId && !b.gone);
}
