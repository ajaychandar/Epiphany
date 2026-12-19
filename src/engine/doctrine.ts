// Doctrine drift (design doc: "the members who join pull the doctrine, which
// changes who joins next").
//
//  Member pull. Each persona wants certain axes pushed one way (the weights in
//  content/personas.json). Every year each movement's doctrine moves toward
//  the weighted wish of its membership. Committed members (high fervor) and
//  anyone given "a voice in doctrine" count for more.
//
//  Holding power resists the pull: a closed belief system and the leader's word
//  (the control dimensions), a theologian who codifies the teaching, seminaries,
//  and a closed canon. An open, prophetic faith with no theologian goes wherever
//  its people take it.
//
//  Purists notice. Devout members resent drift (puristGrievance in
//  characters.ts), which feeds betrayal and, through heresy, schism.
//
//  Two leadership acts: restate the founding creed (a council; pulls back toward
//  the founding, angers those who liked the new ways) or bless the new ways
//  (moves with the members; fervor up, purists slighted).

import { controlProfile } from './control';
import type { Content } from './content';
import type { Ctx } from './ctx';
import { bandScale, check, statMod, type CheckResult } from './dice';
import { remember } from './characters';
import { appealOfDoctrine } from './personas';
import {
  AXES,
  PERSONAS,
  activeMembers,
  charById,
  clamp,
  coinFlow,
  drift,
  followers,
  personaIndex,
  playerFaith,
  type Axis,
  type Doctrine,
  type Faith,
  type GameState,
} from './state';

export const DRIFT = {
  /** Fraction of the gap to the members' wish closed per year, at full opinion and no holding power. */
  rate: 0.08,
  /** Opinion strength (sum of share x |weight|) treated as "full". */
  fullOpinion: 0.25,
  /** A persona's ideal on an axis is weight x this, clamped to -10..10. */
  idealScale: 35,
  /** Extra weight of a character with a voice in doctrine, in follower-equivalents. */
  voiceWeight: 400,
};

export interface MemberWish {
  /** What the membership would make each axis. */
  target: Doctrine;
  /** How strongly the membership cares about each axis, 0..~0.4. */
  strength: Record<Axis, number>;
}

/** The doctrine the faith's members would choose, and how hard they push. */
export function memberWish(s: GameState, content: Content, f: Faith, regionId?: string): MemberWish {
  const weight = PERSONAS.map(() => 0);
  for (const n of s.nodes) {
    if (regionId && n.regionId !== regionId) continue;
    const m = n.members[f.id];
    if (!m) continue;
    const fv = 0.5 + (n.fervor[f.id] ?? 50) / 100; // the committed speak louder
    for (let i = 0; i < m.length; i++) weight[i] += m[i] * n.pop * n.personaMix[i] * fv;
  }
  for (const c of activeMembers(s, f.id)) if (c.tags.includes('voice') && (!regionId || c.regionId === regionId)) weight[personaIndex(c.persona)] += DRIFT.voiceWeight;
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const target = { ...f.doctrine };
  const strength = Object.fromEntries(AXES.map((ax) => [ax, 0])) as Record<Axis, number>;
  for (const ax of AXES) {
    let num = 0;
    let den = 0;
    PERSONAS.forEach((p, i) => {
      const w = content.personas[p].weights[ax];
      if (!w) return;
      const share = weight[i] / total;
      num += share * Math.abs(w) * clamp(w * DRIFT.idealScale, -10, 10);
      den += share * Math.abs(w);
    });
    if (den > 0) target[ax] = num / den;
    strength[ax] = den;
  }
  return { target, strength };
}

export interface HoldingPower {
  total: number;
  parts: { label: string; value: number }[];
}

/** How strongly the faith resists the members' pull, 0..0.85. */
export function holdingPower(s: GameState, content: Content, f: Faith): HoldingPower {
  const ctl = controlProfile(s, content, f);
  const theologian = activeMembers(s, f.id)
    .filter((c) => c.role === 'theologian')
    .reduce((best, c) => Math.max(best, (c.stats.int + c.stats.dev) / 40), 0);
  const seminaries = s.institutions.filter((i) => i.faithId === f.id && i.type === 'seminary').length;
  const parts = [
    { label: 'habit', value: 0.1 },
    { label: 'a closed belief system', value: (ctl.dims.belief / 25) * 0.35 },
    { label: "the leader's word", value: (ctl.dims.authority / 25) * 0.3 },
    { label: 'a theologian', value: theologian * 0.25 },
    { label: 'seminaries', value: Math.min(2, seminaries) * 0.07 },
    { label: f.doctrine.revelation > 0 ? 'ongoing prophecy' : 'a closed canon', value: (-f.doctrine.revelation / 10) * 0.15 },
    { label: 'recognised regional variants', value: -Math.min(3, f.recognised?.length ?? 0) * 0.04 },
  ];
  return { total: clamp(parts.reduce((a, p) => a + p.value, 0), 0, 0.85), parts };
}

/** The axes the members are pulling hardest, with direction, for the Ledger. */
export function strongestPulls(s: GameState, content: Content, f: Faith, n = 3): { axis: Axis; dir: 'up' | 'down'; force: number }[] {
  const w = memberWish(s, content, f);
  return AXES.map((axis) => {
    const gap = w.target[axis] - f.doctrine[axis];
    return { axis, dir: gap >= 0 ? ('up' as const) : ('down' as const), force: Math.abs(gap) * w.strength[axis] };
  })
    .filter((x) => x.force >= 0.3)
    .sort((a, b) => b.force - a.force)
    .slice(0, n);
}

/** Yearly drift for every movement. */
export function doctrineStep(ctx: Ctx) {
  const { s, content } = ctx;
  for (const f of s.faiths) {
    if (f.kind !== 'movement' || followers(s, f.id) < 1) continue;
    const wish = memberWish(s, content, f);
    const hold = holdingPower(s, content, f).total;
    for (const ax of AXES) {
      const k = DRIFT.rate * Math.min(1.5, wish.strength[ax] / DRIFT.fullOpinion) * (1 - hold);
      f.doctrine[ax] = clamp(f.doctrine[ax] + (wish.target[ax] - f.doctrine[ax]) * k, -10, 10);
    }
    if (f.isPlayer) noteDrift(ctx, f);
  }
}

/** Chronicle the moments drift becomes visible: an axis moving 3 and 6 from the founding, and drift passing 15% and 30%. */
function noteDrift(ctx: Ctx, f: Faith) {
  const noted = (f.driftNoted ??= {});
  for (const ax of AXES) {
    const gap = f.doctrine[ax] - f.founding[ax];
    const level = Math.abs(gap) >= 6 ? 2 : Math.abs(gap) >= 3 ? 1 : 0;
    const was = noted[ax] ?? 0;
    if (level > was) ctx.emit('drift', { event: level === 2 ? 'axisFar' : 'axis', shift: ctx.content.drift[ax][gap > 0 ? 'up' : 'down'] }, {});
    // Hysteresis: forget a level only once well back inside it.
    noted[ax] = level > was ? level : Math.abs(gap) < (was === 2 ? 4.5 : 2) ? level : was;
  }
  const d = drift(f.doctrine, f.founding);
  const band = d >= 30 ? 2 : d >= 15 ? 1 : 0;
  const wasBand = f.driftBand ?? 0;
  if (band > wasBand) ctx.emit('drift', { event: band === 2 ? 'far' : 'noticed', drift: Math.round(d) }, {});
  f.driftBand = band > wasBand ? band : d < (wasBand === 2 ? 25 : 11) ? band : wasBand;
}

// ---------------------------------------------------------------- leadership acts

export function councilCost(s: GameState): number {
  return Math.round(12 + followers(s, s.playerFaithId) / 2000);
}

/** Who speaks for the faith at a council: the best theologian, else the leader. */
function councilVoice(s: GameState, f: Faith) {
  const theologians = activeMembers(s, f.id).filter((c) => c.role === 'theologian');
  const best = theologians.sort((a, b) => b.stats.int + b.stats.dev - (a.stats.int + a.stats.dev))[0];
  return best ?? charById(s, f.leaderId);
}

/** Who among the named members would gain or lose by a doctrine change. */
function reactions(ctx: Ctx, f: Faith, before: Doctrine, onLoss: 'slighted' | null, puristsWin: boolean) {
  const { s, content } = ctx;
  for (const c of activeMembers(s, f.id)) {
    if (c.id === f.leaderId) continue;
    const spec = content.personas[c.persona];
    const delta = appealOfDoctrine(spec, f.doctrine) - appealOfDoctrine(spec, before);
    const purist = c.stats.dev >= 13;
    if (purist && puristsWin) c.loyalty.gratitude += 5;
    else if (purist && !puristsWin) remember(c, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight: 4 });
    if (onLoss && !purist && delta < -0.03) remember(c, { year: s.year, kind: onLoss, about: f.leaderId ?? undefined, weight: 3 });
  }
}

/** Call a council to restate the founding creed: pulls doctrine back toward the founding. */
export function restate(ctx: Ctx): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const cost = councilCost(s);
  coinFlow(s, 'council', -cost);
  const voice = councilVoice(s, f);
  const d = drift(f.doctrine, f.founding);
  const r = check(rng, voice ? statMod(voice.stats.int) + Math.floor(statMod(voice.stats.dev) / 2) : -2, 10 + Math.floor(d / 4));
  const k = Math.max(0.3, bandScale(r.band));
  const before = { ...f.doctrine };
  for (const ax of AXES) f.doctrine[ax] += (f.founding[ax] - f.doctrine[ax]) * 0.3 * k;
  // Those who liked the new ways feel shut out.
  for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - (r.band === 'failure' ? 4 : 2), 0, 100);
  reactions(ctx, f, before, 'slighted', true);
  ctx.emit('action', { action: 'restate', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, cost, drift: Math.round(drift(f.doctrine, f.founding)) }, voice ? { who: voice.id } : {});
  return r;
}

/** Bless the new ways: move the teaching toward what the faithful already believe. */
export function embrace(ctx: Ctx) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const wish = memberWish(s, content, f);
  const before = { ...f.doctrine };
  for (const ax of AXES) f.doctrine[ax] = clamp(f.doctrine[ax] + (wish.target[ax] - f.doctrine[ax]) * 0.3 * Math.min(1, wish.strength[ax] / DRIFT.fullOpinion), -10, 10);
  for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] + 4, 0, 100);
  reactions(ctx, f, before, null, false);
  ctx.emit('action', { action: 'embrace', band: 'success', drift: Math.round(drift(f.doctrine, f.founding)) }, charById(s, f.leaderId) ? { who: f.leaderId! } : {});
}
