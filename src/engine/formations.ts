// Emergent formations and the extremist wing (design doc).
//
// Pressure builds from weighted measures of the faith's state, not a fixed
// checklist, so different combinations reach it: p = 0.8 p + 0.25 score each
// year. Past a formation's level, a member whose traits suit it starts the
// movement and the leadership answers on a decision card. The answer settles
// it into a persistent state whose yearly effects (and risk of a breakaway)
// apply from then on. The same answer plays out differently by circumstance.
//
// The extremist wing is modelled as a risk, not a tactic: its strength grows
// from the zealot share, persecution and inequality, and the player's job is
// to prevent or contain it. Left to grow it attacks (Heat, notoriety), and past
// a limit it splits away as a hostile faith.

import { applyEffects, dealEvent } from './events';
import type { Ctx } from './ctx';
import { breakaway } from './schism';
import {
  DARK,
  PERSONAS,
  STATS,
  activeMembers,
  charById,
  clamp,
  fervor,
  followers,
  playerFaith,
  realmOfNode,
  regionFollowers,
  type Character,
  type Faith,
  type GameState,
} from './state';
import type { Term } from './formationDefs';

export const FORMATIONS = {
  carry: 0.8,
  gain: 0.25,
  /** Years before a formation that was not settled for good can form again. */
  retry: 25,
  /** Wing: score above this feeds it (gain per point); it decays 5% a year. */
  wingFloor: 1.6,
  wingGain: 6,
  /** Strength at which the wing declares itself, starts attacking, and splits away. */
  wingForms: 25,
  wingAttacks: 40,
  wingSplits: 80,
};

const ZEALOT = PERSONAS.indexOf('zealot');

function zealotShare(s: GameState, f: Faith): number {
  let z = 0;
  let t = 0;
  for (const n of s.nodes) {
    const m = n.members[f.id];
    if (!m) continue;
    for (let i = 0; i < m.length; i++) {
      const c = m[i] * n.personaMix[i] * n.pop;
      t += c;
      if (i === ZEALOT) z += c;
    }
  }
  return t > 0 ? z / t : 0;
}

/** The measures pressure draws on, each 0..1. */
export function measure(s: GameState, f: Faith): Record<Term, number> {
  const members = activeMembers(s, f.id).filter((c) => c.id !== f.leaderId);
  const leader = charById(s, f.leaderId);
  const present = s.realms.filter((r) => !r.stub);
  let hunger = 0;
  let hw = 0;
  let status = 0;
  for (const n of s.nodes) {
    const fol = n.members[f.id] ? n.pop * n.members[f.id].reduce((a, x, i) => a + x * n.personaMix[i], 0) : 0;
    if (fol <= 0) continue;
    hunger += fol * n.needs.hunger;
    status += fol * n.needs.status;
    hw += fol;
  }
  const best = members.reduce((m, c) => Math.max(m, (c.stats.dev + c.stats.cha) / 40), 0);
  const mystics = members.filter((c) => c.stats.dev >= 14).length;
  return {
    exclusivity: (f.doctrine.exclusivity + 10) / 20,
    fervor: fervor(s, f.id) / 100,
    persecution: Math.max(0, ...present.map((r) => r.heat[f.id] ?? 0)) / 100,
    zealots: clamp(zealotShare(s, f) * 4, 0, 1),
    martial: members.length ? members.filter((c) => c.stats.res >= 13).length / members.length : 0,
    resolve: (leader?.stats.res ?? 10) / 20,
    ruth: (leader?.dark.ruth ?? 8) / 20,
    coin: Math.min(1, s.coin / 150),
    ascetic: (10 - f.doctrine.ethics) / 20,
    devotion: members.length ? members.reduce((a, c) => a + c.stats.dev, 0) / members.length / 20 : 0,
    mystics: Math.min(1, mystics / 4),
    secrecy: (f.doctrine.secrecy + 10) / 20,
    famine: hw > 0 ? hunger / hw : 0,
    revelation: (f.doctrine.revelation + 10) / 20,
    mystic: best,
    inequality: hw > 0 ? status / hw : 0,
    strain: f.strain / 100,
  };
}

/** Who starts it: the member best matching the formation's trait weights. */
function pickLeader(s: GameState, f: Faith, weights: Record<string, number>): Character | undefined {
  const score = (c: Character) => {
    let t = 0;
    for (const [k, w] of Object.entries(weights)) {
      if ((STATS as readonly string[]).includes(k)) t += w * c.stats[k as keyof Character['stats']];
      else if ((DARK as readonly string[]).includes(k)) t += w * c.dark[k as keyof Character['dark']];
    }
    return t;
  };
  return activeMembers(s, f.id)
    .filter((c) => c.id !== f.leaderId)
    .sort((a, b) => score(b) - score(a))[0];
}

/** The realm where we have the most followers (the card's {realm}). */
function mainRealmId(s: GameState, f: Faith): string | undefined {
  const by = new Map<string, number>();
  for (const n of s.nodes) {
    const r = realmOfNode(s, n);
    by.set(r.id, (by.get(r.id) ?? 0) + (n.members[f.id] ? n.pop * n.members[f.id].reduce((a, x, i) => a + x * n.personaMix[i], 0) : 0));
  }
  return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function refsFor(s: GameState, f: Faith, who: Character) {
  const realm = mainRealmId(s, f);
  const region = s.regions.find((r) => r.id === who.regionId);
  return { who: who.id, ...(region ? { region: region.id } : {}), ...(realm ? { realm } : {}) };
}

/** Record a formation settling into a state (called by event outcomes). */
export function settleFormation(ctx: Ctx, f: Faith, spec: string, leaderId?: string) {
  const [id, state] = spec.split(':');
  (f.formations ??= {})[id] = { state, year: ctx.s.year, ...(leaderId ? { leaderId } : {}) };
}

export function wingState(f: Faith) {
  return (f.wing ??= { strength: 0 });
}

/** Add to the wing's strength (effects); creates a leader when it first stirs. */
export function addWing(ctx: Ctx, f: Faith, delta: number) {
  const w = wingState(f);
  w.strength = clamp(w.strength + delta, 0, 100);
  if (w.strength > 0 && !charById(ctx.s, w.leaderId)?.id) w.leaderId = wingLeader(ctx.s, f)?.id;
}

function wingLeader(s: GameState, f: Faith): Character | undefined {
  return pickLeader(s, f, { dev: 1, ruth: 1, res: 0.5, cha: 0.3 });
}

/** The wing breaks away as a hostile faith, taking a share of its leader's people. */
export function expelWing(ctx: Ctx, f: Faith, cause: 'expelled' | 'split') {
  const { s } = ctx;
  const w = wingState(f);
  const leader = charById(s, w.leaderId);
  if (!leader || leader.status === 'dead' || leader.status === 'departed' || leader.faithId !== f.id) {
    w.strength = 0;
    return;
  }
  const share = clamp(w.strength / 400 + 0.04, 0.04, 0.25);
  const nf = breakaway(ctx, leader, f, share, 'extremists', {
    hostility: cause === 'split' ? 85 : 75,
    doctrine: { ...f.doctrine, strictness: clamp(f.doctrine.strictness + 4, -10, 10), exclusivity: clamp(f.doctrine.exclusivity + 4, -10, 10), outreach: clamp(f.doctrine.outreach - 2, -10, 10) },
  });
  ctx.emit('wing', { event: cause === 'split' ? 'splits' : 'expelled', faith: nf.name }, { who: leader.id, rival: nf.id });
  w.strength = 8;
  w.leaderId = undefined;
}

// ---------------------------------------------------------------- the yearly step

export function formationsStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const m = measure(s, f);
  f.pressure ??= {};
  f.formations ??= {};

  // Persistent states: yearly effects, and the risk their leader breaks away.
  for (const fm of content.formations) {
    const cur = f.formations[fm.id];
    const st = cur && fm.states[cur.state];
    if (!cur || !st) continue;
    if (st.yearly) applyEffects(ctx, f, st.yearly, {});
    if (st.schismRisk) {
      const leader = charById(s, cur.leaderId);
      if (leader && leader.status === 'free' && leader.faithId === f.id && rng.chance(st.schismRisk * (leader.dark.narc >= 13 ? 1.5 : 1))) {
        const nf = breakaway(ctx, leader, f, clamp(0.05 + leader.stats.cha * 0.006, 0.05, 0.2), `formation-${fm.id}`, { regionWide: false });
        ctx.emit('formation', { event: 'splits', formation: fm.label, faith: nf.name }, { who: leader.id, rival: nf.id });
        delete f.formations[fm.id];
      }
    }
  }

  // Pressure builds; past its level a member starts the formation.
  const free = !f.event;
  for (const fm of content.formations) {
    const score = fm.pressure.reduce((a, t) => a + t.w * m[t.term], 0);
    f.pressure[fm.id] = (f.pressure[fm.id] ?? 0) * FORMATIONS.carry + score * FORMATIONS.gain;
    const cur = f.formations[fm.id];
    if (cur) {
      const st = fm.states[cur.state];
      if (!(st?.retry && s.year - cur.year >= FORMATIONS.retry)) continue;
    }
    if (!free || f.event || f.pressure[fm.id] < fm.at) continue;
    const who = pickLeader(s, f, fm.leader);
    if (!who) continue;
    f.pressure[fm.id] = fm.at * 0.4; // it has formed; pressure spends itself
    dealEvent(ctx, f, fm.event, refsFor(s, f, who));
    return wingStep(ctx, f, m);
  }
  wingStep(ctx, f, m);
}

function wingStep(ctx: Ctx, f: Faith, m: Record<Term, number>) {
  const { s, rng } = ctx;
  const w = wingState(f);
  const score = 1.5 * m.zealots + 0.8 * m.persecution + 0.8 * m.inequality + 0.3 * m.strain + 0.3 * m.martial;
  const inflow = Math.max(0, score - FORMATIONS.wingFloor) * FORMATIONS.wingGain;
  w.strength = clamp(w.strength * 0.95 + inflow, 0, 100);
  if (w.strength < 3) return;
  if (!charById(s, w.leaderId) || charById(s, w.leaderId)!.status !== 'free' || charById(s, w.leaderId)!.faithId !== f.id) w.leaderId = wingLeader(s, f)?.id;
  const leader = charById(s, w.leaderId);
  // It declares itself: a card asks how to answer.
  if (leader && w.strength >= FORMATIONS.wingForms && !f.event && s.year - (w.dealtYear ?? -99) >= 8) {
    w.dealtYear = s.year;
    dealEvent(ctx, f, 'extremistWing', refsFor(s, f, leader));
    return;
  }
  // Left to itself it strikes, then splits.
  if (w.strength >= FORMATIONS.wingAttacks && rng.chance((w.strength - 30) / 300)) {
    const realms = s.realms.filter((r) => !r.stub && s.nodes.some((n) => realmOfNode(s, n).id === r.id && followers(s, f.id) > 0 && regionFollowers(s, n.regionId, f.id) > 30));
    const realm = realms.length ? rng.pick(realms) : undefined;
    if (realm) {
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 7, 0, 100);
      f.notoriety = clamp(f.notoriety + 5, 0, 100);
      w.strength *= 0.9;
      ctx.emit('wing', { event: 'attack' }, { realm: realm.id, ...(leader ? { who: leader.id } : {}) });
    }
  }
  if (w.strength >= FORMATIONS.wingSplits) expelWing(ctx, f, 'split');
}

/** For the ledger: what is forming, what has formed, and the wing. */
export function formationRows(content: Ctx['content'], f: Faith) {
  return content.formations.map((fm) => {
    const cur = f.formations?.[fm.id];
    return { id: fm.id, label: fm.label, pressure: (f.pressure?.[fm.id] ?? 0) / fm.at, state: cur ? fm.states[cur.state]?.label : undefined, leaderId: cur?.leaderId, year: cur?.year };
  });
}
