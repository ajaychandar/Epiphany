// Schism (thin): a charismatic dissenter walks out and founds a breakaway
// movement, AI-run, that inherits the parent's doctrine with a twist toward
// what its founder wants, and takes loyal members along the network.
// The tension meter and the player's choice of branch come with the full
// schism system.

import type { Ctx } from './ctx';
import { startingHostility } from './kin';
import { offerChoice } from './split';
import { mutateSymbol } from './symbols';
import { neighbours } from './network';
import {
  newRelations,
  PERSONAS,
  activeMembers,
  clamp,
  nodeById,
  type Axis,
  type Character,
  type Doctrine,
  type Faith,
} from './state';

const PALETTE = ['#2e5e4e', '#5b3a7a', '#a0522d', '#3b5b92', '#6b7b2a', '#8b2252', '#2f4f4f', '#b5651d'];

function memberName(leader: string): string {
  const base = leader.split(' ')[0];
  return /[aeiou]$/i.test(base) ? `${base}ns` : `${base}ites`;
}

/**
 * Create a breakaway from `origin` led by `leader`. `share` is the fraction of
 * the leader's own node that follows; neighbours in the same region follow at
 * a lower rate. Returns the new faith.
 */
export interface BreakawayOpts {
  /** Use this doctrine instead of twisting the parent's toward the founder. */
  doctrine?: Doctrine;
  /** Take `share` from every node of the leader's region, not just home and neighbours. */
  regionWide?: boolean;
  name?: string;
  /** Hostility toward the player's faith; by default set from the cause. */
  hostility?: number;
}

export function breakaway(ctx: Ctx, leader: Character, origin: Faith, share: number, cause: string, opts: BreakawayOpts = {}): Faith {
  const { s, content, rng } = ctx;
  const id = `f${s.counters.nextId++}`;
  const doctrine = opts.doctrine ? { ...opts.doctrine } : { ...origin.doctrine };
  if (!opts.doctrine) {
    // Twist the doctrine toward the founder's persona: the three axes they care most about.
    const w = content.personas[leader.persona].weights;
    const axes = (Object.keys(w) as Axis[]).sort((a, b) => Math.abs(w[b]!) - Math.abs(w[a]!)).slice(0, 3);
    for (const ax of axes) doctrine[ax] = clamp(Math.round(doctrine[ax] + Math.sign(w[ax]!) * rng.int(3, 5)), -10, 10);
    if (leader.dark.narc >= 13) doctrine.authority = clamp(doctrine.authority + 3, -10, 10); // a cult of personality
  }
  const used = new Set(s.faiths.map((f) => f.colour));
  const faith: Faith = {
    id,
    name: opts.name ?? `${leader.name.split(' ')[0]}'s ${origin.name.replace(/^the /i, '')}`,
    memberName: memberName(leader.name),
    kind: 'movement',
    isPlayer: false,
    doctrine,
    founding: { ...doctrine },
    colour: PALETTE.find((c) => !used.has(c)) ?? rng.pick(PALETTE),
    leaderId: leader.id,
    foundedYear: s.year,
    parentId: origin.id,
    successions: 0,
    // A breakaway keeps its parent's practices and inherits half its unspoken strain.
    practices: [...origin.practices],
    tenets: origin.tenets.map((t) => ({ ...t })),
    strain: origin.strain * 0.5,
    notoriety: origin.notoriety * 0.5,
    apostates: 0,
    ai: { aggression: clamp(leader.dark.ruth / 20 + leader.dark.narc / 40, 0, 1), caution: clamp(leader.stats.cun / 20, 0, 1) },
    homeRegionId: leader.regionId,
  };
  if (origin.isPlayer) faith.hostility = opts.hostility ?? startingHostility(origin, cause, leader.regionId, leader.dark.ruth, false);
  if (origin.symbol) faith.symbol = mutateSymbol(origin.symbol, s.seed, id);
  s.faiths.push(faith);
  for (const r of s.realms) {
    r.heat[id] = (r.heat[origin.id] ?? 0) * 0.5;
    r.favour[id] = 0;
    r.influence[id] = 0;
    r.lowProfileUntil[id] = -1;
    r.relations[id] = newRelations(r.heat[id], (r.relations[origin.id]?.churchGrudge ?? 0) / 2);
  }
  for (const n of s.nodes) {
    n.members[id] = PERSONAS.map(() => 0);
    n.fervor[id] = 0;
  }
  // Followers split along the network: the leader's node, then same-region neighbours.
  const home = nodeById(s, leader.nodeId);
  const take = new Map<string, number>([[home.id, share]]);
  if (opts.regionWide) {
    for (const n of s.nodes) if (n.regionId === home.regionId) take.set(n.id, share);
  } else for (const nb of neighbours(s, home.id)) if (nb.node.regionId === home.regionId) take.set(nb.node.id, Math.max(take.get(nb.node.id) ?? 0, share * 0.35 * nb.w));
  let moved = 0;
  for (const [nid, k] of take) {
    const n = nodeById(s, nid);
    const from = n.members[origin.id];
    if (!from) continue;
    for (let i = 0; i < from.length; i++) {
      const x = from[i] * k;
      from[i] -= x;
      n.members[id][i] += x;
      moved += x * n.pop * n.personaMix[i];
    }
    n.fervor[id] = clamp((n.fervor[origin.id] ?? 50) + 10, 0, 100); // the faithful who leave are the fierce ones
  }
  leader.faithId = id;
  leader.rank = 3;
  leader.role = 'founder';
  leader.tags.push('heresiarch');
  // Disaffected friends in the same region may follow their leader out.
  for (const c of activeMembers(s, origin.id))
    if (c.regionId === leader.regionId && c.id !== origin.leaderId && c.loyalty.belief < 10 && rng.chance(0.35)) {
      c.faithId = id;
      c.rank = Math.max(1, c.rank);
    }
  offerChoice(ctx, origin, faith, moved, cause);
  ctx.emit('schism', { count: Math.round(moved), cause, name: faith.name }, { who: leader.id, where: home.id, rival: id });
  return faith;
}

export function lineage(s: { faiths: Faith[] }, rootId: string, depth = 0): string[] {
  const f = s.faiths.find((x) => x.id === rootId);
  if (!f) return [];
  return [`${'  '.repeat(depth)}${f.name} (founded year ${f.foundedYear})`, ...s.faiths.filter((x) => x.parentId === rootId).flatMap((c) => lineage(s, c.id, depth + 1))];
}

