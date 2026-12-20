import { belongingOf, fellowship } from './households';
// Personas and appeal.
// appeal = sum(weight x doctrine axis) + needs met - cost - social risk
// A persona converts when a movement's appeal beats the church it already
// belongs to AND local exposure crosses its threshold (see growth.ts).

import { groupPull } from './groups';
import type { Content, PersonaSpec } from './content';
import { regionEffects } from './institutions';
import { cohesion, controlProfile } from './control';
import { localDoctrine } from './variants';
import { FRONTS } from './fronts';
import {
  AXES,
  PERSONAS,
  clamp,
  heatOf,
  nodeShare,
  realmOfNode,
  type Doctrine,
  type Faith,
  type GameState,
  type NetNode,
} from './state';

export function appealOfDoctrine(spec: PersonaSpec, d: Doctrine): number {
  let a = 0;
  for (const ax of AXES) a += (spec.weights[ax] ?? 0) * (d[ax] / 10);
  return a;
}

/** Demands of the faith: time, money, discipline. Zealots have negative costSens: they want it costly. */
export function costOf(spec: PersonaSpec, d: Doctrine): number {
  return spec.costSens * ((d.strictness + 10) / 20) * 0.8;
}

export interface NeedsMet {
  hunger: number;
  insecurity: number;
  meaning: number;
  status: number;
  belonging: number;
}

/** What a faith delivers on each need in a node, 0..~1, scaled by how acute the need is. */
export function needsMet(_s: GameState, node: NetNode, faith: Faith): NeedsMet {
  const d = faith.doctrine;
  if (faith.kind === 'church') {
    const charity = realmOfNode(_s, node).churchCharityUntil >= _s.year ? 0.25 : 0;
    return {
      hunger: node.needs.hunger * (0.15 + charity),
      insecurity: node.needs.insecurity * 0.35,
      meaning: node.needs.meaning * 0.2,
      status: node.needs.status * 0.5,
      belonging: belongingOf(node) * fellowship(_s, faith, node.regionId),
    };
  }
  const share = nodeShare(node, faith.id);
  const relief = node.relief[faith.id] ?? 0;
  const standing = clamp(share * 2, 0, 0.6);
  return {
    hunger: node.needs.hunger * clamp(relief + (0.15 * Math.max(0, -d.wealth)) / 10, 0, 1),
    insecurity: node.needs.insecurity * 0.25 * clamp(share * 3 + relief * 0.5, 0, 1),
    meaning: node.needs.meaning * clamp(0.4 + (0.03 * (d.revelation + d.secrecy)) / 2, 0, 1),
    status: node.needs.status * standing,
    belonging: belongingOf(node) * fellowship(_s, faith, node.regionId),
  };
}

export function needsScore(spec: PersonaSpec, met: NeedsMet): number {
  return (
    (spec.needs.hunger ?? 0) * met.hunger +
    (spec.needs.insecurity ?? 0) * met.insecurity +
    (spec.needs.meaning ?? 0) * met.meaning +
    (spec.needs.status ?? 0) * met.status +
    (spec.needs.belonging ?? 0) * met.belonging
  );
}

/** Persecution and family disapproval; fades as more of the node has joined. */
export function socialRisk(s: GameState, spec: PersonaSpec, node: NetNode, faith: Faith): number {
  if (faith.kind === 'church') return 0;
  const heat = heatOf(s, realmOfNode(s, node).id, faith.id);
  const share = nodeShare(node, faith.id);
  return spec.riskSens * ((heat / 100) * (1 - share) * 1.2 + 0.1 * (1 - clamp(share * 3, 0, 1)));
}

/** Appeal of a faith to each persona in a node (indexed by PERSONAS). */
export function appealVector(s: GameState, content: Content, node: NetNode, faith: Faith): number[] {
  const met = needsMet(s, node, faith);
  const ctl = faith.kind === 'movement' ? controlProfile(s, content, faith).appeal : null;
  // Locals judge the faith as it is practised where they live.
  const d = faith.isPlayer ? localDoctrine(faith, node.regionId) : faith.doctrine;
  return PERSONAS.map((p) => {
    const spec = content.personas[p];
    let a = appealOfDoctrine(spec, d) + needsScore(spec, met) - costOf(spec, d) - socialRisk(s, spec, node, faith);
    if (faith.kind === 'church') a += spec.establishment;
    // A church denunciation makes respectable people keep their distance.
    else if ((realmOfNode(s, node).relations[faith.id]?.denouncedUntil ?? -1) >= s.year && (p === 'traditionalist' || p === 'statusSeeker' || p === 'pragmatist')) a -= 0.3;
    // Where the faith runs a front, people meet the friendly face, not the group: control and notoriety put off fewer.
    if (ctl) a += ctl[PERSONAS.indexOf(p)] < 0 && faith.fronts?.[node.regionId] !== undefined ? ctl[PERSONAS.indexOf(p)] * (1 - FRONTS.shield) : ctl[PERSONAS.indexOf(p)];
    return a;
  }).map((a, i) => (faith.kind === 'movement' && s.institutions.length ? a + regionEffects(s, content, node.regionId, faith.id).appeal[i] : a));
}

/** How a movement takes over the establishment's pull as it grows: from `from` share of a node to `full`. */
export const CUSTOM = { from: 0.35, full: 0.7, swing: 1.0 };
export function customTip(share: number): number {
  return clamp((share - CUSTOM.from) / (CUSTOM.full - CUSTOM.from), 0, 1);
}

/** Per-persona appeal advantage of a movement over the node's church. */
export function appealDelta(s: GameState, content: Content, node: NetNode, movement: Faith): number[] {
  const church = s.faiths.find((f) => f.id === realmOfNode(s, node).churchId)!;
  const m = appealVector(s, content, node, movement);
  const c = appealVector(s, content, node, church);
  // Becoming the custom: once a movement holds a large part of a place, joining
  // it is what respectable people do, and the church's home advantage passes to it.
  // Where a disciplined bloc runs the town, people go along with it as if it were the majority.
  const tip = customTip(nodeShare(node, movement.id) * cohesion(s, content, movement));
  const pull = movement.isPlayer ? groupPull(content, movement, node) : 0;
  return m.map((x, i) => x - c[i] + pull + (tip ? content.personas[PERSONAS[i]].establishment * tip * CUSTOM.swing : 0));
}

/** "Who will listen" readout for the founding screen: share-weighted appeal advantage per persona across a set of nodes. */
export function listenReadout(s: GameState, content: Content, faith: Faith, nodes: NetNode[]): { persona: string; delta: number }[] {
  const sums = PERSONAS.map(() => 0);
  let w = 0;
  for (const n of nodes) {
    const d = appealDelta(s, content, n, faith);
    d.forEach((x, i) => (sums[i] += x * n.pop * n.personaMix[i]));
    w += n.pop;
  }
  return PERSONAS.map((p, i) => ({
    persona: content.personas[p].label,
    delta: sums[i] / Math.max(1, nodes.reduce((a, n) => a + n.pop * n.personaMix[i], 0)) || 0,
  })).map((r) => ({ ...r, delta: +r.delta.toFixed(2) })).filter(() => w > 0);
}
