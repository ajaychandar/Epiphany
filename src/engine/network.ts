// The social graph: link generation and adjacency queries.

import type { RegionSpec } from './content';
import type { Rng } from './rng';
import { clamp, type GameState, type Link, type LinkType, type NetNode, type Region } from './state';

export const LINK_WEIGHT: Record<LinkType, number> = {
  kin: 0.9,
  neighbour: 0.5,
  trade: 0.45,
  guild: 0.5,
  patronage: 0.85,
};

export interface Neighbour {
  node: NetNode;
  w: number;
  type: LinkType;
  /** For patronage: true if the neighbour is this node's patron. */
  patron: boolean;
}

function addLink(links: Link[], seen: Set<string>, a: string, b: string, type: LinkType, rng: Rng) {
  if (a === b) return;
  const key = type === 'patronage' ? `${a}>${b}:${type}` : `${a < b ? a : b}|${a < b ? b : a}:${type}`;
  if (seen.has(key)) return;
  seen.add(key);
  const w = +(LINK_WEIGHT[type] * rng.range(0.75, 1.25)).toFixed(3);
  links.push({ a, b, type, w });
}

/**
 * Build the network: kin and neighbour ties inside a region, guild ties among
 * urban quarters, patronage from estates and towns to villages, and trade
 * bridges between regions on a trade route.
 */
export function buildLinks(rng: Rng, regions: Region[], nodes: NetNode[], specs: Map<string, RegionSpec>): Link[] {
  const links: Link[] = [];
  const seen = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const region of regions) {
    const ns = region.nodeIds.map((id) => byId.get(id)!);
    // Neighbour ring plus a few chords: every node has at least two local ties.
    for (let i = 0; i < ns.length; i++) {
      if (ns.length > 1) addLink(links, seen, ns[i].id, ns[(i + 1) % ns.length].id, 'neighbour', rng);
      if (ns.length > 3 && rng.chance(0.5)) addLink(links, seen, ns[i].id, rng.pick(ns).id, 'neighbour', rng);
    }
    // Kin: families span nearby settlements, most strongly among villages.
    const rural = ns.filter((n) => n.kind === 'village' || n.kind === 'estate');
    const kinPool = rural.length >= 2 ? rural : ns;
    const kinCount = Math.max(1, Math.round(kinPool.length * 0.6));
    for (let k = 0; k < kinCount && kinPool.length > 1; k++) {
      const a = rng.pick(kinPool);
      const b = rng.pick(kinPool);
      addLink(links, seen, a.id, b.id, 'kin', rng);
    }
    // Guild ties among urban quarters (dockworkers, weavers...).
    const urban = ns.filter((n) => n.kind === 'quarter' || n.kind === 'town');
    for (let i = 0; i + 1 < urban.length; i++)
      if (rng.chance(0.6)) addLink(links, seen, urban[i].id, urban[i + 1 + rng.int(0, Math.max(0, urban.length - i - 2))].id, 'guild', rng);
    // Patronage: the region's estate (or richest node) is patron to some villages.
    const patron =
      ns.find((n) => n.kind === 'estate') ??
      [...ns].sort((x, y) => y.classMix[3] + y.classMix[4] - (x.classMix[3] + x.classMix[4]))[0];
    for (const n of ns)
      if (n !== patron && (n.kind === 'village' || rng.chance(0.25))) addLink(links, seen, patron.id, n.id, 'patronage', rng);
  }
  // Trade bridges between regions.
  const done = new Set<string>();
  for (const region of regions) {
    for (const otherId of specs.get(region.id)!.trade) {
      const key = region.id < otherId ? `${region.id}|${otherId}` : `${otherId}|${region.id}`;
      if (done.has(key)) continue;
      done.add(key);
      const other = regions.find((r) => r.id === otherId)!;
      const hubA = tradeHub(region, byId);
      const hubB = tradeHub(other, byId);
      addLink(links, seen, hubA.id, hubB.id, 'trade', rng);
      // A second, weaker bridge from a random node: ideas leak along roads, not only through hubs.
      if (rng.chance(0.5)) addLink(links, seen, rng.pick(region.nodeIds), rng.pick(other.nodeIds), 'trade', rng);
    }
  }
  return links;
}

function tradeHub(region: Region, byId: Map<string, NetNode>): NetNode {
  const ns = region.nodeIds.map((id) => byId.get(id)!);
  return ns.find((n) => n.kind === 'town') ?? [...ns].sort((a, b) => b.pop - a.pop)[0];
}

// ---------------------------------------------------------------- adjacency (cached per links array)

const adjCache = new WeakMap<Link[], Map<string, { id: string; w: number; type: LinkType; patron: boolean }[]>>();

function adjacency(s: GameState) {
  let adj = adjCache.get(s.links);
  if (!adj) {
    adj = new Map();
    for (const n of s.nodes) adj.set(n.id, []);
    for (const l of s.links) {
      adj.get(l.a)!.push({ id: l.b, w: l.w, type: l.type, patron: false });
      // For patronage, b's link points at its patron a.
      adj.get(l.b)!.push({ id: l.a, w: l.w, type: l.type, patron: l.type === 'patronage' });
    }
    adjCache.set(s.links, adj);
  }
  return adj;
}

export function neighbours(s: GameState, nodeId: string): Neighbour[] {
  const byId = nodeIndex(s);
  return (adjacency(s).get(nodeId) ?? []).map((e) => ({ node: byId.get(e.id)!, w: e.w, type: e.type, patron: e.patron }));
}

const idxCache = new WeakMap<NetNode[], Map<string, NetNode>>();
export function nodeIndex(s: GameState): Map<string, NetNode> {
  let m = idxCache.get(s.nodes);
  if (!m) {
    m = new Map(s.nodes.map((n) => [n.id, n]));
    idxCache.set(s.nodes, m);
  }
  return m;
}

/** Regions reachable from a region by one trade route. */
export function tradeNeighbours(s: GameState, regionId: string): string[] {
  return s.regions.find((r) => r.id === regionId)?.trade ?? [];
}

/** Number of connected components (for tests: the world should be one graph). */
export function components(s: GameState): number {
  const adj = adjacency(s);
  const seen = new Set<string>();
  let count = 0;
  for (const n of s.nodes) {
    if (seen.has(n.id)) continue;
    count++;
    const stack = [n.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const e of adj.get(id) ?? []) if (!seen.has(e.id)) stack.push(e.id);
    }
  }
  return count;
}

/**
 * How well connected a person is: the weight of the ties their town has, scaled by
 * their charisma. A well-placed, sociable person carries the word further (0..~1.2).
 */
export function connectorScore(s: GameState, c: { nodeId: string; stats: { cha: number } }): number {
  let w = 0;
  for (const nb of neighbours(s, c.nodeId)) w += nb.w;
  return clamp((w - 2) / 5, 0, 1) * (0.5 + c.stats.cha / 20);
}
