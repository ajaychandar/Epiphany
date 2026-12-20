// Control: practices, bounded choice and its hidden costs.
//
// Inspired by Janja Lalich's work on cultic groups (Bounded Choice, 2004; Take
// Back Your Life, with Madeleine Tobias). Lalich describes a group's grip as
// four interlocking dimensions: charismatic authority, a transcendent belief
// system, systems of control and systems of influence. Together they make a
// "self-sealing" world in which members' choices are bounded: staying looks
// like the only rational option, doubt has no words, and leaving costs
// everything. That is how we model it:
//
//   - Practices and doctrine add points to the four dimensions; their sum is
//     the faith's Control (0-100).
//   - Control works: members leave less often (exit costs), fervor runs high,
//     betrayal is deterred and seen sooner, recruiters push harder.
//   - Control costs: outsiders keep their distance, rulers see a dangerous
//     group, and members carry Strain nobody voices. Strain burns people out.
//   - The system seals itself: the loyalty the leadership sees is performed,
//     warnings stop, and discontent goes underground instead of away.
//   - Leavers become witnesses. Their testimony feeds Notoriety and Heat;
//     shunning and severed ties make them speak louder.
//   - When Strain is high, a shock (the leader's death, a testimony, terror)
//     breaks the dam: an exodus. Hearing grievances and reform let it out
//     slowly instead, at the price of some departures now.
//
// This file holds the pure profile; the yearly step and actions are in practices.ts.

import { CONTROL_DIMS, type Content, type ControlDim, type PracticeSpec } from './content';
import { PERSONAS, charById, clamp, fervor, type Faith, type GameState } from './state';

export const MAX_PRACTICES = 6;

/** How strongly each persona recoils from a high-control group (negative: drawn to it). */
const AVERSION: Record<(typeof PERSONAS)[number], number> = {
  seeker: 0.1,
  struggler: 0.4,
  skeptic: 1.0,
  traditionalist: 0.7,
  statusSeeker: 0.6,
  zealot: -0.6,
  pragmatist: 0.8,
};

export interface ControlProfile {
  dims: Record<ControlDim, number>;
  /** 0..100 */
  total: number;
  exitCost: number;
  surveillance: number;
  kinCut: number;
  fervor: number;
  heat: number;
  preach: number;
  /** Per persona, indexed like PERSONAS: practice appeal, aversion to control, notoriety. */
  appeal: number[];
  strainRate: number;
  income: number;
  upkeep: number;
  leaderBond: number;
  zeal: number;
  bitterness: number;
  /** How much of the control outsiders know about, 0.25..1.5: grows with notoriety. */
  known: number;
  /** Recruiting pressure fervent members add by themselves (deployable agents). */
  labour: number;
}

export function practiceSpecs(content: Content, f: Faith): PracticeSpec[] {
  return (f.practices ?? []).map((id) => content.practices[id]).filter(Boolean);
}

const memo = new WeakMap<Faith, { key: string; p: ControlProfile }>();

export function controlProfile(s: GameState, content: Content, f: Faith): ControlProfile {
  const leader = charById(s, f.leaderId);
  const key = `${s.year}|${f.practices.join(',')}|${Math.round(f.notoriety)}|${f.leaderId}|${leader?.status}|${Object.values(f.doctrine).join(',')}`;
  const hit = memo.get(f);
  if (hit && hit.key === key) return hit.p;
  const p = computeProfile(s, content, f);
  memo.set(f, { key, p });
  return p;
}

function computeProfile(s: GameState, content: Content, f: Faith): ControlProfile {
  const specs = practiceSpecs(content, f);
  const d = f.doctrine;
  const pos = (x: number) => Math.max(0, x);
  const dims: Record<ControlDim, number> = {
    authority: pos(d.authority) * 1.0,
    belief: pos(d.exclusivity) * 0.8 + pos(d.revelation) * 0.4,
    control: pos(d.strictness) * 0.8,
    influence: pos(d.secrecy) * 0.6,
  };
  const sum = (k: keyof PracticeSpec) => specs.reduce((a, p) => a + ((p[k] as number | undefined) ?? 0), 0);
  for (const p of specs) for (const k of CONTROL_DIMS) dims[k] += p.dims[k] ?? 0;
  for (const k of CONTROL_DIMS) dims[k] = clamp(dims[k], 0, 25);
  const total = CONTROL_DIMS.reduce((a, k) => a + dims[k], 0);
  // Charismatic authority runs on the leader's person.
  const leader = charById(s, f.leaderId);
  const leaderCha = leader && leader.status === 'free' ? leader.stats.cha : 8;
  const charisma = (dims.authority / 25) * (leaderCha / 15);
  const notoriety = f.notoriety ?? 0;
  // Outsiders meet the friendly front, not the inner life: what they recoil from is what they have heard.
  const known = clamp(0.25 + notoriety / 40 + Math.max(0, d.outreach) / 40 - Math.max(0, d.secrecy) / 40, 0.25, 1.5);
  const appeal = PERSONAS.map((p) => {
    let a = specs.reduce((x, s2) => x + (s2.appeal?.[p] ?? 0), 0);
    a -= (total / 100) * 0.4 * AVERSION[p] * known;
    a -= (notoriety / 100) * (p === 'zealot' ? 0.2 : 0.7);
    return a;
  });
  return {
    dims,
    total,
    exitCost: clamp((total / 100) * 0.5 + sum('exitCost') + charisma * 0.1, 0, 0.8),
    surveillance: clamp(sum('surveillance') + dims.control / 100, 0, 0.7),
    kinCut: clamp(sum('kinCut'), 0, 0.8),
    fervor: sum('fervor') + total * 0.12 + charisma * 6,
    heat: sum('heat'),
    preach: sum('preach'),
    appeal,
    strainRate: 0.5 * sum('strain') + Math.max(0, total - 20) / 12,
    income: sum('income'),
    upkeep: sum('upkeep'),
    leaderBond: sum('leaderBond') + dims.authority / 25,
    zeal: sum('zeal'),
    bitterness: sum('bitterness'),
    known,
    labour: (dims.influence + dims.belief) / 50,
  };
}

/** How much the faith's grip depends on its leader's person (0..~2). Raises the stakes of succession. */
export function charismaticDependence(s: GameState, content: Content, f: Faith): number {
  return controlProfile(s, content, f).leaderBond;
}

/** A vague reading of strain, as a leader might sense it. */
export function strainBand(strain: number): 'little' | 'some' | 'heavy' | 'breaking' {
  return strain < 20 ? 'little' : strain < 45 ? 'some' : strain < 70 ? 'heavy' : 'breaking';
}


/**
 * Cohesion: how much a disciplined bloc counts for beyond its numbers. A faith
 * that meets, votes, works and gives as one is weighed by rulers, councils and
 * towns as if it were larger. ~1 for an open faith, ~2 under heavy control.
 * Fervor matters too: control over the half-hearted holds nothing together.
 */
export const COHESION = { from: 20, per: 30, max: 2.5 };
const cohesionMemo = new WeakMap<Faith, { year: number; v: number }>();
export function cohesion(s: GameState, content: Content, f: Faith): number {
  const hit = cohesionMemo.get(f);
  if (hit && hit.year === s.year) return hit.v; // settled once a year: it is read for every node
  const ctl = controlProfile(s, content, f);
  const fv = fervor(s, f.id);
  const v = clamp(1 + (Math.max(0, ctl.total - COHESION.from) / COHESION.per) * clamp(fv / 60, 0.5, 1.2), 1, COHESION.max);
  cohesionMemo.set(f, { year: s.year, v });
  return v;
}
