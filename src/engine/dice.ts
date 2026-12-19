// d20 resolution. Dice are seasoning: callers build the modifier and the
// difficulty from simulated state; the roll only adds uncertainty.

import type { Rng } from './rng';

export type Band = 'triumph' | 'success' | 'partial' | 'failure';

export interface CheckResult {
  roll: number;
  modifier: number;
  difficulty: number;
  total: number;
  margin: number;
  band: Band;
}

export function bandFor(margin: number): Band {
  if (margin >= 10) return 'triumph';
  if (margin >= 0) return 'success';
  if (margin >= -5) return 'partial';
  return 'failure';
}

/** Stat 1..20 to a modifier, D&D style: 10 -> 0, 20 -> +5, 1 -> -4. */
export function statMod(stat: number): number {
  return Math.floor((stat - 10) / 2);
}

export function check(rng: Rng, modifier: number, difficulty: number): CheckResult {
  const roll = rng.int(1, 20);
  const total = roll + modifier;
  const margin = total - difficulty;
  return { roll, modifier, difficulty, total, margin, band: bandFor(margin) };
}

/** Contested roll, e.g. Cunning vs Cunning. Positive margin means the attacker wins. */
export function contest(rng: Rng, attackerMod: number, defenderMod: number): CheckResult {
  const defence = rng.int(1, 20) + defenderMod;
  return check(rng, attackerMod, defence);
}

/** Scale an effect by band: triumph adds a bonus, partial halves, failure zero. */
export function bandScale(band: Band): number {
  switch (band) {
    case 'triumph':
      return 1.5;
    case 'success':
      return 1;
    case 'partial':
      return 0.5;
    case 'failure':
      return 0;
  }
}
