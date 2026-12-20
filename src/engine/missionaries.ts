// Missionaries (design doc: bridges). A member with the missionary role is
// posted to a region and travels one region a year along trade links. On
// station they seed followers by their Resolve, Charisma and Health, and each
// year the mission is welcomed, rebuffed, arrested, martyred, or the
// missionary goes native. Foreign rulers treat a mission as interference.
// Foreign churches (the Corsin Empire) send missionaries of their own: they
// fund alms and schools, win elites and report on us, and blunt ours.

import { arrest, martyr, realmFollowersPop } from './actors';
import { loyaltyOf } from './characters';
import type { Ctx } from './ctx';
import { check, statMod } from './dice';
import {
  charById,
  clamp,
  coinFlow,
  nodeById,
  nodeFollowers,
  playerFaith,
  realmById,
  regionById,
  regionFollowers,
  rel,
  type Character,
  type GameState,
  type Region,
} from './state';

export const ENVOY = { cost: 8, arrestHeat: 60 };

export const MISSION = {
  /** Share of a node's people seeded each year by a missionary of middling skill (scaled by skill and roll). */
  seedBase: 0.008,
  seedSkill: 0.016,
  /** Fervor of people who joined through a missionary rather than a long conversation. */
  fervor: 25,
  /** Years on station abroad before they may go native. */
  nativeAfter: 5,
  /** Years a foreign church's mission works a region. */
  foreignYears: 4,
};

/** Resolve, Charisma and Health, 0..1. */
export const missionSkill = (c: Character) => clamp((c.stats.res + c.stats.cha + c.stats.hea) / 60, 0, 1);

/** The regions to pass through (excluding the start) along trade links, or null if there is no route. */
export function tradePath(s: GameState, fromId: string, toId: string): string[] | null {
  if (fromId === toId) return [];
  const prev = new Map<string, string>([[fromId, '']]);
  const queue = [fromId];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const nx of regionById(s, cur).trade) {
      if (prev.has(nx)) continue;
      prev.set(nx, cur);
      if (nx === toId) {
        const path: string[] = [];
        for (let r = toId; r && r !== fromId; r = prev.get(r)!) path.unshift(r);
        return path;
      }
      queue.push(nx);
    }
  }
  return null;
}

function biggestNode(s: GameState, r: Region) {
  return r.nodeIds.map((id) => nodeById(s, id)).sort((a, b) => b.pop - a.pop)[0];
}

export function missionError(s: GameState, charId: string, regionId: string): string | null {
  const c = charById(s, charId);
  if (!c || c.faithId !== s.playerFaithId || c.status !== 'free') return 'They are not free to travel.';
  if (c.role !== 'missionary') return 'Only a missionary can be posted: give them that role first.';
  if (!s.regions.some((r) => r.id === regionId)) return 'No such region.';
  if (c.regionId === regionId && c.mission?.regionId === regionId) return 'They are already there.';
  return tradePath(s, c.regionId, regionId) ? null : 'No trade route leads there.';
}

/** The region of a realm where its court sits: the largest one. */
export function courtRegion(s: GameState, realmId: string): Region {
  return s.regions.filter((r) => r.realmId === realmId).sort((a, b) => b.pop - a.pop)[0];
}

export function envoyError(s: GameState, charId: string, realmId: string): string | null {
  const c = charById(s, charId);
  if (!c || c.faithId !== s.playerFaithId || c.status !== 'free') return 'They are not free to travel.';
  if (c.role !== 'envoy') return 'Only an envoy can be sent to court: give them that role first.';
  const realm = s.realms.find((r) => r.id === realmId);
  if (!realm || realm.stub) return 'No such court.';
  if (s.coin < ENVOY.cost) return `Gifts and travel cost ${ENVOY.cost} coin.`;
  const to = courtRegion(s, realmId);
  if (c.regionId === to.id && c.mission?.envoy) return 'They are already at that court.';
  return tradePath(s, c.regionId, to.id) ? null : 'No trade route leads there.';
}

/** Send an envoy to a ruler's court: they travel one region a year, then work it for favour and grip. */
export function sendEnvoy(ctx: Ctx, charId: string, realmId: string) {
  const { s } = ctx;
  const c = charById(s, charId)!;
  const to = courtRegion(s, realmId);
  coinFlow(s, 'court', -ENVOY.cost);
  c.mission = { regionId: to.id, since: s.year, envoy: true, ...(c.regionId === to.id ? { arrived: s.year } : {}) };
  const path = tradePath(s, c.regionId, to.id)!;
  ctx.emit('mission', { event: 'envoySent', years: path.length }, { who: c.id, region: to.id, realm: realmId });
}

/** Post a missionary: they set out along the trade links, one region a year. */
export function sendMission(ctx: Ctx, charId: string, regionId: string) {
  const { s } = ctx;
  const c = charById(s, charId)!;
  c.mission = { regionId, since: s.year, ...(c.regionId === regionId ? { arrived: s.year } : {}) };
  const path = tradePath(s, c.regionId, regionId)!;
  ctx.emit('mission', { event: 'sent', years: path.length }, { who: c.id, region: regionId, realm: regionById(s, regionId).realmId });
}

export function recall(ctx: Ctx, charId: string) {
  const c = charById(ctx.s, charId);
  if (!c?.mission) return;
  c.mission = undefined;
  ctx.emit('mission', { event: 'recalled' }, { who: c.id, region: c.regionId });
}

/** Add a share of the node's uncommitted people to the faith, as new, lightly committed members. */
function seed(s: GameState, nodeId: string, faithId: string, share: number) {
  const n = nodeById(s, nodeId);
  const m = (n.members[faithId] ??= n.personaMix.map(() => 0));
  const before = nodeFollowers(n, faithId);
  for (let i = 0; i < m.length; i++) {
    let others = 0;
    for (const [fid, om] of Object.entries(n.members)) if (fid !== faithId) others += om[i];
    const free = Math.max(0, 1 - m[i] - others);
    m[i] += free * share;
  }
  const gained = nodeFollowers(n, faithId) - before;
  const tot = before + gained;
  n.fervor[faithId] = tot > 0 ? ((n.fervor[faithId] ?? 0) * before + MISSION.fervor * gained) / tot : MISSION.fervor;
  return gained;
}

/** Yearly: missionaries travel, work their posts, and meet what they meet. */
export function missionariesStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  for (const c of s.characters) {
    if (!c.mission) continue;
    if (c.faithId !== f.id || c.status === 'dead' || c.status === 'departed') {
      c.mission = undefined;
      continue;
    }
    if (c.status !== 'free') continue; // in prison: the post waits
    const target = regionById(s, c.mission.regionId);
    if (c.regionId !== target.id) {
      const path = tradePath(s, c.regionId, target.id);
      if (!path || !path.length) {
        c.mission = undefined; // the road is gone
        continue;
      }
      const next = regionById(s, path[0]);
      c.regionId = next.id;
      c.nodeId = biggestNode(s, next).id;
      if (next.id === target.id) {
        c.mission.arrived = s.year;
        ctx.emit('mission', { event: c.mission.envoy ? 'envoyArrived' : 'arrived' }, { who: c.id, region: next.id, realm: next.realmId });
      }
      continue;
    }
    c.mission.arrived ??= s.year;
    c.nodeId = biggestNode(s, target).id;
    const realm = realmById(s, target.realmId);
    if (c.mission.envoy) {
      // At court the envoy's favour-work runs in the victory step; here they only risk the ruler's displeasure.
      const h = realm.heat[f.id] ?? 0;
      if (h >= ENVOY.arrestHeat && rng.chance(0.08)) arrest(ctx, c, realm, rng.int(1, 3));
      continue;
    }
    const ours = realmFollowersPop(s, realm, f.id).followers;
    const foreign = ours < 100;
    const heat = realm.heat[f.id] ?? 0;
    const foreignChurch = (realm.foreignMissions?.[target.id] ?? -1) >= s.year;
    const mod = statMod(c.stats.res) + Math.floor(statMod(c.stats.cha) / 2) + Math.floor(statMod(c.stats.hea) / 2);
    const r = check(rng, mod, 9 + Math.floor(heat / 10) + (foreignChurch ? 2 : 0));
    const node = nodeById(s, c.nodeId);
    const k = r.band === 'triumph' ? 2 : r.band === 'success' ? 1 : r.band === 'partial' ? 0.4 : 0;
    const share = (MISSION.seedBase + MISSION.seedSkill * missionSkill(c)) * k * (foreignChurch ? 0.5 : 1);
    const won = share > 0 ? seed(s, node.id, f.id, share) : 0;
    const refs = { who: c.id, region: target.id, realm: realm.id, where: node.id };
    const first = c.mission.arrived === s.year;
    if (r.band === 'triumph') {
      node.fervor[f.id] = clamp((node.fervor[f.id] ?? 0) + 4, 0, 100);
      ctx.emit('mission', { event: 'welcomed', won: Math.round(won) }, refs);
    } else if (r.band === 'success') {
      if (first || s.year % 4 === 0) ctx.emit('mission', { event: 'seeded', won: Math.round(won) }, refs);
    } else if (r.band === 'partial') {
      realm.heat[f.id] = clamp(heat + 2, 0, 100);
      if (first) ctx.emit('mission', { event: 'slow' }, refs);
    } else {
      realm.heat[f.id] = clamp(heat + 3, 0, 100);
      if (rng.chance(0.5)) ctx.emit('mission', { event: 'rebuffed' }, refs);
      if (heat >= 40 && rng.chance(0.35)) arrest(ctx, c, realm, rng.int(1, 3));
      else if (heat >= 60 && rng.chance(0.12)) martyr(ctx, c);
    }
    if (foreignChurch && k > 0 && first) ctx.emit('mission', { event: 'collides' }, refs);
    if (c.status !== 'free') continue;
    // A foreign ruler sees interference.
    if (foreign) {
      const rl = rel(realm, f.id);
      rl.trust = clamp(rl.trust - 0.4, -50, 60);
      realm.favour[f.id] = Math.max(0, (realm.favour[f.id] ?? 0) - 0.4);
    }
    // Years among strangers can change a person.
    const rooted = regionFollowers(s, target.id, f.id) / Math.max(1, target.pop) >= 0.1;
    if (!rooted && s.year - (c.mission.arrived ?? s.year) >= MISSION.nativeAfter && c.stats.dev <= 12 && loyaltyOf(c) < 15) {
      if (rng.chance(0.03 + (12 - c.stats.dev) * 0.01)) {
        c.faithId = realm.churchId;
        c.role = null;
        c.mission = undefined;
        ctx.emit('mission', { event: 'native' }, refs);
      }
    }
  }
}

/** Foreign churches that fund missionaries send them to a neighbour. */
export function foreignMissionsStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  for (const spec of content.realms) {
    if (!spec.missions || !rng.chance(spec.missions)) continue;
    // One campaign at a time per neighbour.
    const home = s.regions.filter((r) => r.realmId === spec.id);
    const reach = new Set<string>();
    for (const r of home) for (const t of r.trade) if (regionById(s, t).realmId !== spec.id) reach.add(t);
    const targets = [...reach];
    if (!targets.length) continue;
    const region = regionById(s, rng.pick(targets));
    const realm = realmById(s, region.realmId);
    const already = (realm.foreignMissions?.[region.id] ?? -1) >= s.year;
    (realm.foreignMissions ??= {})[region.id] = s.year + MISSION.foreignYears;
    realm.churchCharityUntil = Math.max(realm.churchCharityUntil, s.year + MISSION.foreignYears - 1);
    const mine = regionFollowers(s, region.id, f.id);
    if (!already && (mine >= 1 || realmFollowersPop(s, realm, f.id).followers >= 30)) {
      // They fund alms and schools, court the elite and report on the competition.
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 2, 0, 100);
      realm.favour[f.id] = Math.max(0, (realm.favour[f.id] ?? 0) - 2);
      ctx.emit('mission', { event: 'foreign', church: realmById(s, spec.id).name }, { region: region.id, realm: realm.id });
    }
  }
}
