// Faith spread on the network (core loop step 4).
// Complex contagion: a persona slice only listens once exposure (own node +
// converted neighbours + preaching) crosses its threshold; the response is a
// steep sigmoid, so one contact is rarely enough. Appeal against the local
// church decides how many of those who listen actually join, and who leaves.

import { ALLIANCE, alliedWith } from './alliance';
import type { Ctx } from './ctx';
import { connectorScore, neighbours } from './network';
import { appealDelta, appealVector } from './personas';
import { regionEffects, type RegionEffects } from './institutions';
import { controlProfile } from './control';
import { loadContent } from './content';
import {
  PERSONAS,
  activeMembers,
  clamp,
  heatOf,
  nodeById,
  nodeShare,
  realmOfNode,
  type Faith,
  type GameState,
  type NetNode,
} from './state';

export const GROWTH = {
  rateIn: 0.25,
  rateOut: 0.25,
  /** Steepness of the threshold response. */
  steep: 30,
  /** Weight of converted neighbours in exposure. */
  neighbourWeight: 0.25,
  /** Share at which a neighbour starts / fully counts as "converted" for complex contagion. */
  inflLo: 0.01,
  inflHi: 0.15,
  seekerChurn: 0.03,
  /** Yearly rate at which uncommitted members drift to a better-suited rival movement. */
  poachRate: 0.12,
  /** Members inside a cell are its loudest voices. */
  ownWeight: 2.0,
};

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const smoothstep = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Publicness of a faith's activity: outreach shows, secrecy hides. */
export function publicness(f: Faith): number {
  return clamp(1 + f.doctrine.outreach / 20 - f.doctrine.secrecy / 25, 0.3, 1.6);
}

export function exposure(s: GameState, node: NetNode, faithId: string): number {
  let net = 0;
  let wsum = 0;
  for (const nb of neighbours(s, node.id)) {
    wsum += nb.w;
    net += nb.w * smoothstep(GROWTH.inflLo, GROWTH.inflHi, nodeShare(nb.node, faithId));
  }
  // Members who have cut ties with outsiders no longer carry the faith along them.
  const f = s.faiths.find((x) => x.id === faithId);
  const cut = f && f.kind === 'movement' && f.practices.length ? controlProfile(s, loadContent(), f).kinCut : 0;
  const fromNeighbours = wsum > 0 ? (net / wsum) * GROWTH.neighbourWeight * Math.min(1.5, wsum) * (1 - cut) : 0;
  return nodeShare(node, faithId) * GROWTH.ownWeight + fromNeighbours + (node.preach[faithId] ?? 0);
}

/** Characters with roles add pressure, relief and coin before the spread. */
export function applyRoles(ctx: Ctx, faith: Faith) {
  const { s } = ctx;
  for (const c of activeMembers(s, faith.id)) {
    const node = nodeById(s, c.nodeId);
    const quiet = (realmOfNode(s, node).lowProfileUntil[faith.id] ?? -1) >= s.year;
    if ((c.role === 'founder' || c.role === 'preacher') && !quiet) {
      const p = (0.01 + c.stats.cha * 0.004) * (1 + 0.5 * connectorScore(s, c));
      node.preach[faith.id] = (node.preach[faith.id] ?? 0) + p;
      for (const nb of neighbours(s, node.id))
        if (nb.node.regionId === node.regionId) nb.node.preach[faith.id] = (nb.node.preach[faith.id] ?? 0) + p * 0.35;
      // Preaching is seen.
      const realm = realmOfNode(s, node);
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 0.3 * publicness(faith), 0, 100);
    } else if (c.role === 'healer') {
      node.relief[faith.id] = clamp((node.relief[faith.id] ?? 0) + c.stats.emp / 50, 0, 1);
    } else if (c.role === 'missionary' && !quiet) {
      // A missionary's word carries in their posting town and a little beyond it.
      const p = (0.008 + c.stats.cha * 0.003) * (1 + 0.5 * connectorScore(s, c));
      node.preach[faith.id] = (node.preach[faith.id] ?? 0) + p;
      for (const nb of neighbours(s, node.id))
        if (nb.node.regionId === node.regionId) nb.node.preach[faith.id] = (nb.node.preach[faith.id] ?? 0) + p * 0.35;
    } else if (c.role === 'crier' && !quiet) {
      // Heard in the square and the market: a loud, public voice, felt in the town and the villages beside it.
      const p = (0.006 + c.stats.cha * 0.003) * (1 + 0.5 * connectorScore(s, c));
      node.preach[faith.id] = (node.preach[faith.id] ?? 0) + p;
      for (const nb of neighbours(s, node.id))
        if (nb.node.regionId === node.regionId) nb.node.preach[faith.id] = (nb.node.preach[faith.id] ?? 0) + p * 0.35;
      const realm = realmOfNode(s, node);
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 0.25 * publicness(faith), 0, 100);
    } else if (c.role === 'recruiter') {
      node.preach[faith.id] = (node.preach[faith.id] ?? 0) + (0.005 + c.stats.cha * 0.003) * (1 + 0.5 * connectorScore(s, c));
    }
  }
}

/** Fervor boost from mild persecution (martyr effect); terror above ~85 breaks it. */
export function persecutionFervor(heat: number): number {
  if (heat < 20) return 0;
  if (heat <= 85) return 15 * Math.sin(((heat - 20) / 65) * Math.PI);
  return -10 * ((heat - 85) / 15);
}

export function spreadStep(ctx: Ctx) {
  const { s, content } = ctx;
  for (const faith of s.faiths) {
    if (faith.kind !== 'movement') continue;
    applyRoles(ctx, faith);
    const fx = new Map<string, RegionEffects>();
    for (const r of s.regions) {
      const e = regionEffects(s, content, r.id, faith.id);
      fx.set(r.id, e);
      if (e.preach || e.relief)
        for (const id of r.nodeIds) {
          const n = nodeById(s, id);
          n.preach[faith.id] = (n.preach[faith.id] ?? 0) + e.preach;
          n.relief[faith.id] = clamp((n.relief[faith.id] ?? 0) + e.relief, 0, 1);
        }
    }
    // Practices: recruiters' quotas everywhere the faith is; exit costs hold would-be leavers.
    const ctl = controlProfile(s, content, faith);
    if (ctl.preach) for (const n of s.nodes) if (nodeShare(n, faith.id) > 0) n.preach[faith.id] = (n.preach[faith.id] ?? 0) + ctl.preach;
    // Deployable agents: fervent members of a total cause recruit on their own, at home and next door.
    if (ctl.labour > 0)
      for (const n of s.nodes) {
        const sh = nodeShare(n, faith.id);
        if (sh <= 0) continue;
        const push = Math.min(0.15, sh * ((n.fervor[faith.id] ?? 0) / 100) * ctl.labour * 1.0);
        n.preach[faith.id] = (n.preach[faith.id] ?? 0) + push;
        for (const nb of neighbours(s, n.id)) nb.node.preach[faith.id] = (nb.node.preach[faith.id] ?? 0) + push * 0.3 * nb.w;
      }
    // Compute all flows from the same snapshot, then apply (order-independent).
    const updates: { node: NetNode; members: number[]; converts: number; leavers: number }[] = [];
    for (const node of s.nodes) {
      const m = node.members[faith.id];
      if (!m) continue;
      const E = exposure(s, node, faith.id);
      if (E <= 1e-6 && nodeShare(node, faith.id) <= 0) {
        updates.push({ node, members: m, converts: 0, leavers: 0 });
        continue;
      }
      const delta = appealDelta(s, content, node, faith);
      const fervor = node.fervor[faith.id] ?? 0;
      let converts = 0;
      let leavers = 0;
      const next = m.map((share, i) => {
        const spec = content.personas[PERSONAS[i]];
        let others = 0;
        for (const [fid, om] of Object.entries(node.members)) if (fid !== faith.id) others += om[i];
        const free = Math.max(0, 1 - share - others);
        let threshold = spec.threshold;
        if (PERSONAS[i] === 'struggler') threshold *= 1 - 0.6 * node.needs.hunger; // hunger lowers the bar
        const listen = sigmoid(GROWTH.steep * (E - threshold));
        const inflow = GROWTH.rateIn * free * Math.min(1, E) * listen * sigmoid(2 * delta[i]);
        let outRate = GROWTH.rateOut * (1 - 0.7 * (fervor / 100)) * sigmoid(-2 * delta[i]) * (1 - fx.get(node.regionId)!.retention) * (1 - ctl.exitCost);
        if (PERSONAS[i] === 'seeker') outRate += GROWTH.seekerChurn;
        const outflow = share * outRate;
        const slice = node.pop * node.personaMix[i];
        converts += inflow * slice;
        leavers += outflow * slice;
        return clamp(share + inflow - outflow, 0, 1);
      });
      updates.push({ node, members: next, converts, leavers });
    }
    for (const u of updates) {
      const before = nodeShare(u.node, faith.id) * u.node.pop;
      u.node.members[faith.id] = u.members;
      const after = nodeShare(u.node, faith.id) * u.node.pop;
      updateFervor(ctx, u.node, faith, before, u.converts, u.leavers, fx.get(u.node.regionId)!.fervor + ctl.fervor);
      if (faith.isPlayer) {
        ctx.turn.converts[u.node.id] = u.converts;
        if (before < 25 && after >= 25) {
          const region = s.regions.find((r) => r.id === u.node.regionId)!;
          ctx.emit('growth', { count: Math.round(after) }, { where: u.node.id, region: region.id });
        }
      }
      // Members below one person vanish.
      if (after < 1) u.node.members[faith.id] = u.members.map(() => 0);
      // Preaching pressure is spent each year (roles re-apply it); relief lingers a little.
      u.node.preach[faith.id] = 0;
      u.node.relief[faith.id] = (u.node.relief[faith.id] ?? 0) * 0.5;
    }
  }
  poachStep(ctx);
}

/**
 * Rival movements poach each other's members where both are present: members
 * drift to whichever movement suits their persona better, in proportion to the
 * rival's exposure and their own lack of commitment.
 */
export function poachStep(ctx: Ctx) {
  const { s, content } = ctx;
  const movements = s.faiths.filter((f) => f.kind === 'movement');
  if (movements.length < 2) return;
  const lost: Record<string, Record<string, number>> = {};
  for (const node of s.nodes) {
    const present = movements.filter((f) => nodeShare(node, f.id) > 0);
    if (present.length < 2) continue;
    const appeal = new Map(present.map((f) => [f.id, appealVector(s, content, node, f)]));
    const exp = new Map(present.map((f) => [f.id, Math.min(1, exposure(s, node, f.id))]));
    const flows: { from: string; to: string; i: number; x: number }[] = [];
    for (const a of present)
      for (const b of present) {
        if (a === b) continue;
        const ma = node.members[a.id];
        const commit = (1 - (node.fervor[a.id] ?? 0) / 100) * (1 - controlProfile(s, content, a).exitCost);
        for (let i = 0; i < ma.length; i++) {
          const pull = sigmoid(2 * (appeal.get(b.id)![i] - appeal.get(a.id)![i]));
          const x = GROWTH.poachRate * ma[i] * exp.get(b.id)! * pull * commit * (alliedWith(a, b) ? ALLIANCE.poachFactor : 1);
          if (x > 0) flows.push({ from: a.id, to: b.id, i, x });
        }
      }
    for (const f of flows) {
      const take = Math.min(f.x, node.members[f.from][f.i]);
      node.members[f.from][f.i] -= take;
      node.members[f.to][f.i] = clamp(node.members[f.to][f.i] + take, 0, 1);
      const people = take * node.pop * node.personaMix[f.i];
      ((lost[f.from] ??= {})[f.to] ??= 0);
      lost[f.from][f.to] += people;
    }
  }
  const pid = s.playerFaithId;
  for (const [to, n] of Object.entries(lost[pid] ?? {}))
    if (n >= 20) ctx.emit('poach', { count: Math.round(n), dir: 'lost' }, { rival: to });
  for (const [from, m] of Object.entries(lost))
    if (from !== pid && (m[pid] ?? 0) >= 20) ctx.emit('poach', { count: Math.round(m[pid]), dir: 'won' }, { rival: from });
}

function updateFervor(ctx: Ctx, node: NetNode, faith: Faith, before: number, converts: number, leavers: number, institutionFervor = 0) {
  const { s, content } = ctx;
  const m = node.members[faith.id];
  const total = m.reduce((a, x, i) => a + x * node.personaMix[i], 0) * node.pop;
  if (total < 1) {
    node.fervor[faith.id] = 0;
    return;
  }
  // Composition target: who the members are.
  let target = 0;
  m.forEach((x, i) => (target += x * node.personaMix[i] * node.pop * content.personas[PERSONAS[i]].fervor));
  target /= total;
  target += persecutionFervor(heatOf(s, realmOfNode(s, node).id, faith.id));
  target += faith.doctrine.strictness * 0.8; // costly signals screen out free-riders
  // Institutions: local effect, and institutionalisation cools the whole faith.
  target += institutionFervor - 0.5 * s.institutions.filter((i) => i.faithId === faith.id).length;
  for (const c of activeMembers(s, faith.id))
    if (c.nodeId === node.id && (c.role === 'preacher' || c.role === 'founder' || c.role === 'organiser'))
      target += (c.stats.dev - 8) * 0.6;
  // Leavers are the least committed; new converts arrive lukewarm.
  let f = node.fervor[faith.id] ?? 0;
  const stayed = Math.max(0, before - leavers);
  if (stayed > 0 && leavers > 0) f = Math.min(100, f + (leavers / Math.max(1, before)) * 10);
  f = (f * stayed + target * 0.55 * converts) / Math.max(1, stayed + converts);
  f += (clamp(target, 0, 100) - f) * 0.2;
  node.fervor[faith.id] = clamp(f, 0, 100);
}
