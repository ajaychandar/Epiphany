// Lifetime value (LTV): what a person, a household or a community is worth to the
// faith over the years they have left, in three currencies that do not convert:
//   economic     coin they will bring in (giving, rites, a role's income),
//   spiritual    devotion they will carry (conviction held, example set),
//   expansionary people they will win over (their reach, their ties, their role).
// Pure estimates from the current state: nothing here changes the game. They
// tell the leadership whom to keep, whom to reward and where to invest.

import { CLASS_WEALTH, ECONOMY } from './economy';
import { connectorScore, neighbours } from './network';
import { HOUSE } from './households';
import { RITES, feeOf, riteCounts } from './rites';
import { loyaltyOf } from './characters';
import { appealDelta } from './personas';
import { loadContent } from './content';
import {
  CLASSES,
  charById,
  clamp,
  followers,
  nodeFollowers,
  nodeShare,
  playerFaith,
  type Character,
  type Family,
  type GameState,
  type NetNode,
  type Region,
} from './state';

export interface Ltv {
  /** Coin over the years ahead. */
  economic: number;
  /** Devotion-years: conviction carried and example set. */
  spiritual: number;
  /** People won over. */
  expansionary: number;
  /** Years of useful life or lasting presence this is counted over. */
  years: number;
}

export const LTV = { horizon: 25, discount: 0.96 };

const zero = (): Ltv => ({ economic: 0, spiritual: 0, expansionary: 0, years: 0 });
const add = (a: Ltv, b: Ltv): Ltv => ({ economic: a.economic + b.economic, spiritual: a.spiritual + b.spiritual, expansionary: a.expansionary + b.expansionary, years: Math.max(a.years, b.years) });
const scale = (a: Ltv, k: number): Ltv => ({ economic: a.economic * k, spiritual: a.spiritual * k, expansionary: a.expansionary * k, years: a.years });

/** Discounted expected years a person has ahead of them, given their age and health. */
export function yearsAhead(age: number, health: number): number {
  let alive = 1;
  let sum = 0;
  for (let t = 1; t <= LTV.horizon; t++) {
    const a = age + t;
    alive *= 1 - clamp(0.0004 * Math.exp(0.08 * a) * (1.6 - health / 20), 0, 1);
    sum += alive * LTV.discount ** t;
  }
  return sum;
}

/** Per-follower rites income per year at the current prices. */
function ritesPerHead(s: GameState): number {
  const f = playerFaith(s);
  const fol = followers(s, f.id) || 1;
  const counts = riteCounts(s, f);
  let t = 0;
  for (const c of ['marriage', 'naming', 'funeral', 'blessing'] as const) t += counts[c] * RITES.base[c] * RITES.mult[feeOf(f, c)];
  return t / fol;
}

const roleReach: Record<string, number> = { preacher: 2, recruiter: 2.4, missionary: 2.6, founder: 2, organiser: 0.8, envoy: 0.8 };

/** What one named person is worth. */
export function characterLtv(s: GameState, c: Character): Ltv {
  const f = playerFaith(s);
  if (c.status === 'dead' || c.status === 'departed') return zero();
  const node = s.nodes.find((n) => n.id === c.nodeId);
  const fv = (node?.fervor[f.id] ?? 40) / 100;
  const years = yearsAhead(c.age, c.stats.hea);
  const keep = clamp(0.45 + loyaltyOf(c) / 60, 0.1, 1); // the chance they stay
  const conn = connectorScore(s, c);
  // Economic: their own means, what a role brings in, and the rites they will pay for.
  const wealth = CLASS_WEALTH[Math.max(0, CLASSES.indexOf(c.cls))];
  const own = wealth * (0.4 + fv) * ECONOMY.titheRate * 40 + ritesPerHead(s) * (1 + wealth / 3) * 8;
  const roleIncome = c.role === 'organiser' ? c.stats.int * 0.4 : c.role === 'patron' ? (c.cls === 'elite' ? 16 : c.cls === 'wealthy' ? 10 : 3) : 0;
  // Spiritual: conviction, rank and role.
  const spirit = (c.stats.dev / 10) * (1 + c.rank * 0.5) * (c.role === 'preacher' || c.role === 'founder' ? 1.4 : 1) * (0.6 + fv * 0.8);
  // Expansionary: how many they will bring in a year, by reach and role.
  const reach = (0.4 + conn * 2) * (c.stats.cha / 10) * (roleReach[c.role ?? ''] ?? 0.6) * (c.rank >= 2 ? 1.2 : 1);
  return { economic: (own + roleIncome) * years * keep, spiritual: spirit * years * keep, expansionary: reach * 2 * years * keep, years };
}

/** A married couple, their children and the children still to come. */
export function householdLtv(s: GameState, fam: Family): Ltv {
  const f = playerFaith(s);
  const a = charById(s, fam.a);
  const b = charById(s, fam.b);
  let v = zero();
  const adults: Character[] = [];
  for (const c of [a, b]) if (c && c.faithId === f.id && c.status !== 'dead' && c.status !== 'departed') {
    v = add(v, characterLtv(s, c));
    adults.push(c);
  }
  if (!adults.length) return v;
  const mean = scale(adults.reduce((t, c) => add(t, characterLtv(s, c)), zero()), 1 / adults.length);
  const keep = clamp(HOUSE.keepBase + 0.2, 0.3, 0.9); // children who will keep the faith
  // Children not yet grown come of age after the years that remain to 16, and are worth less for the delay.
  for (const born of fam.kids) v = add(v, scale(mean, keep * LTV.discount ** Math.max(0, HOUSE.comingOfAge - (s.year - born))));
  // Children still to come, if the couple is young enough.
  const young = Math.min(a?.age ?? 99, b?.age ?? 99);
  if (young <= HOUSE.womanLimit) {
    const more = Math.max(0, HOUSE.maxKids - fam.kids.length - (fam.grown?.length ?? 0)) * clamp((HOUSE.womanLimit - young) / 15, 0, 1) * 0.5;
    v = add(v, scale(mean, more * keep * LTV.discount ** 20));
  }
  return { ...v, years: Math.max(v.years, 0) };
}

/** What a town is worth over the years ahead, with the flock renewed each year and the faith still as it is. */
export function nodeLtv(s: GameState, n: NetNode): Ltv {
  const f = playerFaith(s);
  const fol = nodeFollowers(n, f.id);
  if (fol <= 0) return zero();
  const fv = (n.fervor[f.id] ?? 0) / 100;
  const wealth = n.classMix.reduce((a, x, i) => a + x * CLASS_WEALTH[i], 0);
  const keep = clamp(HOUSE.keepBase + (fv * 100) / HOUSE.keepFervor, 0.3, 0.97);
  const retention = 1 - HOUSE.turnover * (1 - keep);
  let ladder = 0;
  for (let t = 1; t <= LTV.horizon; t++) ladder += (LTV.discount * retention) ** t;
  const economic = fol * wealth * (0.4 + fv) * ECONOMY.titheRate * ladder + fol * ritesPerHead(s) * (0.5 + 0.5 * Math.min(4, wealth)) * (0.4 + fv) * ladder;
  const spiritual = fol * fv * ladder;
  // Expansionary: who the town can reach that is not ours yet and is open to us.
  let reach = 0;
  const C = loadContent();
  const d = appealDelta(s, C, n, f);
  const open = d.reduce((a, x, i) => a + clamp(x + 0.3, 0, 1) * n.personaMix[i], 0);
  for (const nb of neighbours(s, n.id)) reach += nb.w * nb.node.pop * (1 - nodeShare(nb.node, f.id)) * clamp(open, 0, 1);
  const expansionary = (nodeShare(n, f.id) + 0.05) * reach * 0.02 * ladder * (0.5 + fv);
  return { economic, spiritual, expansionary, years: LTV.horizon };
}

export function regionLtv(s: GameState, r: Region): Ltv {
  return r.nodeIds.reduce((t, id) => add(t, nodeLtv(s, s.nodes.find((n) => n.id === id)!)), zero());
}

export const round = (n: number) => (n >= 100 ? Math.round(n / 10) * 10 : Math.round(n));
export const ltvText = (v: Ltv) => `${round(v.economic).toLocaleString()} coin, ${round(v.spiritual).toLocaleString()} devotion, ${round(v.expansionary).toLocaleString()} people won`;

