// Rites, fees, household decrees and initiatic degrees: the other ways a faith
// is paid (and what paying costs it).
//
//  - Ceremonies: marriages, namings of children, funerals and blessings happen
//    to members at population rates. The leadership sets a price level for
//    each: free, customary offering, fixed fee or premium. Richer members pay
//    more; the poor feel the price. Free rites earn goodwill.
//  - Decrees shape the household: early marriage, arranged matches,
//    dedication of infants, marriage within the faith only. They change how
//    many weddings and births there are, and so the income, and they cost
//    strain, notoriety and the church's friendship.
//  - Degrees: with the Initiation practice a faith can open grades of
//    initiation that members pay to enter. The devout and the well-off ascend,
//    the poor are left outside, and every degree is another secret to keep.
// Income is limited, like tithes, by how many organisers and halls can collect.

import { CLASS_WEALTH, collection } from './economy';
import type { Ctx } from './ctx';
import { controlProfile } from './control';
import { clamp, coinFlow, followers, nodeFollowers, playerFaith, realmOfNode, rel, type Faith, type GameState } from './state';

export const CEREMONIES = ['marriage', 'naming', 'funeral', 'blessing'] as const;
export type Ceremony = (typeof CEREMONIES)[number];
export const FEE_LEVELS = ['free', 'offering', 'fixed', 'premium'] as const;
export type FeeLevel = (typeof FEE_LEVELS)[number];

export const CEREMONY_LABEL: Record<Ceremony, [string, string]> = {
  marriage: ['Weddings', 'a wedding blessed by the faith'],
  naming: ['Namings of children', "dedicating a newborn to the faith (what other faiths call baptism)"],
  funeral: ['Funerals', 'burial rites and prayers for the dead'],
  blessing: ['Blessings', 'blessing a house, a field, a voyage or a sickbed'],
};
export const LEVEL_LABEL: Record<FeeLevel, string> = { free: 'free of charge', offering: 'a customary offering', fixed: 'a fixed fee', premium: 'a premium fee' };

export const RITES = {
  /** Rites per follower per year. */
  rate: { marriage: 0.006, naming: 0.03, funeral: 0.025, blessing: 0.02 } as Record<Ceremony, number>,
  /** Coin per rite at a fixed fee, before the payer's means. */
  base: { marriage: 0.12, naming: 0.035, funeral: 0.05, blessing: 0.025 } as Record<Ceremony, number>,
  mult: { free: 0, offering: 0.5, fixed: 1, premium: 2 } as Record<FeeLevel, number>,
  /** Defaults: customary offerings for the great rites, blessings free. */
  defaults: { marriage: 'offering', naming: 'offering', funeral: 'offering', blessing: 'free' } as Record<Ceremony, FeeLevel>,
};

export const DECREES = ['earlyMarriage', 'arranged', 'dedication', 'faithOnly'] as const;
export type Decree = (typeof DECREES)[number];
export const DECREE_LABEL: Record<Decree, [string, string]> = {
  earlyMarriage: ['Encourage early marriage', 'Young members are urged to marry from fifteen. More weddings, more births, more rites paid for, and more families bound to the faith. The world calls it exploitation: strain, notoriety and Heat build, and the young lose heart.'],
  arranged: ['Arranged matches', 'The elders choose partners within the faith. Marriages stay in the family of the faithful, and the bond is strong; the free-minded and the young resent it, and strain builds.'],
  dedication: ['Dedication of every newborn', 'Every child is brought to the faith in its first weeks. Many more children keep the faith, and each naming earns its fee; it adds to strain and a little to notoriety.'],
  faithOnly: ['Marry only within the faith', 'No member may marry an outsider unless they convert first. It keeps the flock whole and shuts out those who would have come with a spouse; the old church and the families cool toward us.'],
};

export const DEGREES = { max: 4, rate: 0.02, drop: 0.6, minFervor: 30, cost: 12, perDegreeFollowers: 400 };

export const feeOf = (f: Faith, c: Ceremony): FeeLevel => f.fees?.[c] ?? RITES.defaults[c];
export const decreeOn = (f: Faith, d: Decree) => !!f.decrees?.[d];

const wealthOf = (n: { classMix: number[] }) => n.classMix.reduce((a, x, i) => a + x * CLASS_WEALTH[i], 0);

/** Rites performed for the faith's members this year, by ceremony. */
export function riteCounts(s: GameState, f: Faith): Record<Ceremony, number> {
  const fol = followers(s, f.id);
  const rush = decreeOn(f, 'earlyMarriage') ? 1.5 : 1;
  const ded = decreeOn(f, 'dedication') ? 1.3 : 1;
  return { marriage: fol * RITES.rate.marriage * rush, naming: fol * RITES.rate.naming * ded * (decreeOn(f, 'earlyMarriage') ? 1.2 : 1), funeral: fol * RITES.rate.funeral, blessing: fol * RITES.rate.blessing };
}

/** Coin the rites would bring this year before limits on collection, by ceremony. */
export function ritesGross(s: GameState, f: Faith): Record<Ceremony, number> {
  const out = { marriage: 0, naming: 0, funeral: 0, blessing: 0 } as Record<Ceremony, number>;
  const fol = followers(s, f.id) || 1;
  const counts = riteCounts(s, f);
  for (const n of s.nodes) {
    const x = nodeFollowers(n, f.id);
    if (x <= 0) continue;
    const share = x / fol;
    const use = 0.4 + (n.fervor[f.id] ?? 0) / 100; // the devout use the faith's rites
    const pay = 0.5 + 0.5 * Math.min(4, wealthOf(n));
    for (const c of CEREMONIES) out[c] += counts[c] * share * use * RITES.base[c] * RITES.mult[feeOf(f, c)] * pay;
  }
  return out;
}

export function ritesIncome(s: GameState): number {
  const f = playerFaith(s);
  return Object.values(ritesGross(s, f)).reduce((a, b) => a + b, 0) * collection(s);
}

export function degreeError(s: GameState, f: Faith): string | null {
  if (!f.practices.includes('initiation')) return 'Adopt the Initiation grades practice first.';
  const n = f.degrees ?? 0;
  if (n >= DEGREES.max) return 'All the degrees are open.';
  if (followers(s, f.id) < DEGREES.perDegreeFollowers * (n + 1)) return `A degree needs ${DEGREES.perDegreeFollowers * (n + 1)} followers to be worth entering.`;
  if (s.coin < degreeCost(f)) return `The robes, rooms and ritual cost ${degreeCost(f)} coin.`;
  return null;
}
export const degreeCost = (f: Faith) => DEGREES.cost * ((f.degrees ?? 0) + 1);

/** Coin members pay for the degrees they have entered, before limits on collection. */
export function degreeGross(s: GameState, f: Faith): number {
  const d = f.degrees ?? 0;
  if (!d || !f.practices.includes('initiation')) return 0;
  let ladder = 0;
  for (let i = 0; i < d; i++) ladder += DEGREES.drop ** i;
  let t = 0;
  for (const n of s.nodes) {
    const x = nodeFollowers(n, f.id);
    if (x <= 0) continue;
    const part = clamp(((n.fervor[f.id] ?? 0) - DEGREES.minFervor) / 60, 0, 1);
    t += x * wealthOf(n) * part * DEGREES.rate * ladder;
  }
  return t;
}

export function openDegree(ctx: Ctx) {
  const { s } = ctx;
  const f = playerFaith(s);
  coinFlow(s, 'degrees', -degreeCost(f));
  f.degrees = (f.degrees ?? 0) + 1;
  // The first to ascend feel chosen.
  for (const n of s.nodes) if (n.fervor[f.id] && wealthOf(n) >= 0.6) n.fervor[f.id] = clamp(n.fervor[f.id] + 3, 0, 100);
  ctx.emit('rites', { event: 'degree', degree: f.degrees }, {});
}

export function setFee(ctx: Ctx, c: Ceremony, level: FeeLevel) {
  const f = playerFaith(ctx.s);
  (f.fees ??= {})[c] = level;
  ctx.emit('rites', { event: 'fee', ceremony: CEREMONY_LABEL[c][0].toLowerCase(), level: LEVEL_LABEL[level] }, {});
}

export function setDecree(ctx: Ctx, d: Decree, on: boolean) {
  const f = playerFaith(ctx.s);
  (f.decrees ??= {})[d] = on;
  ctx.emit('rites', { event: on ? 'decreed' : 'lifted', decree: DECREE_LABEL[d][0].toLowerCase() }, {});
}

/** Yearly income and the price of it. */
export function ritesStep(ctx: Ctx) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const giving = 1 + controlProfile(s, content, f).income;
  const g = ritesGross(s, f);
  const col = collection(s);
  for (const c of CEREMONIES) coinFlow(s, 'rites', g[c] * col * giving);
  coinFlow(s, 'degrees', degreeGross(s, f) * col * giving);

  // The price: the poor feel fixed and premium fees; free rites earn goodwill.
  let burden = 0;
  let goodwill = 0;
  for (const c of CEREMONIES) {
    const lv = feeOf(f, c);
    if (lv === 'fixed') burden += 0.4;
    if (lv === 'premium') burden += 2.5;
    if (lv === 'free') goodwill += RITES.rate[c] / 0.03;
  }
  const d = f.degrees ?? 0;
  for (const n of s.nodes) {
    const m = n.members[f.id];
    if (!m || !n.fervor[f.id]) continue;
    const w = clamp(wealthOf(n), 0, 3);
    const poor = 1 - w / 3;
    n.fervor[f.id] = clamp(n.fervor[f.id] - burden * 0.1 * poor + goodwill * 0.35 * poor - d * 0.12 * poor + d * 0.15 * (1 - poor), 0, 100);
    // At premium prices, the poorest go to the church, whose rites are cheaper.
    if (burden >= 2.5) for (let i = 0; i < m.length; i++) m[i] *= 1 - 0.0012 * burden * poor;
  }
  f.strain = clamp(f.strain + burden * 0.1 + d * 0.3 + (decreeOn(f, 'earlyMarriage') ? 0.4 : 0) + (decreeOn(f, 'arranged') ? 0.2 : 0) + (decreeOn(f, 'dedication') ? 0.1 : 0), 0, 100);
  f.notoriety = clamp(f.notoriety + burden * 0.12 + (decreeOn(f, 'earlyMarriage') ? 0.4 : 0) + (decreeOn(f, 'dedication') ? 0.05 : 0), 0, 100);
  for (const r of s.realms) {
    if (r.stub) continue;
    const here = s.nodes.some((n) => realmOfNode(s, n).id === r.id && nodeFollowers(n, f.id) > 0);
    if (!here) continue;
    if (decreeOn(f, 'earlyMarriage')) r.heat[f.id] = clamp((r.heat[f.id] ?? 0) + 0.35, 0, 100);
    if (decreeOn(f, 'faithOnly')) rel(r, f.id).churchGrudge += 0.4;
  }
}
