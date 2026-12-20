// Secularisation: where bellies are full and schools are open, a few of the old believers drift into doubt.
// A slow change in who lives in each town (the persona mix), not a switch.
import type { Ctx } from './ctx';
import { PERSONAS } from './state';

export const SECULAR = { rate: 0.00012, schoolBoost: 0.5, cap: 0.3, from: ['traditionalist', 'zealot'] as const };

export function secularStep(ctx: Ctx) {
  const { s } = ctx;
  const sk = PERSONAS.indexOf('skeptic');
  for (const n of s.nodes) {
    const schools = s.institutions.filter((i) => i.type === 'school' && i.regionId === n.regionId && i.stability > 20).length;
    const r = SECULAR.rate * (1 - n.needs.hunger) * (1 + SECULAR.schoolBoost * Math.min(schools, 3));
    if (r <= 0 || n.personaMix[sk] >= SECULAR.cap) continue;
    let moved = 0;
    for (const p of SECULAR.from) {
      const i = PERSONAS.indexOf(p);
      const d = Math.min(n.personaMix[i] * r * 10, n.personaMix[i] * 0.5);
      n.personaMix[i] -= d;
      moved += d;
    }
    n.personaMix[sk] += moved;
  }
}
