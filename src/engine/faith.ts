// The faith's treasury (thin). Doctrine drift, member pull and visions land here next.

import { loyaltyOf } from './characters';
import type { Ctx } from './ctx';
import { CLASSES, activeMembers, nodeFollowers, playerFaith } from './state';

/** Relative giving capacity per class. */
const CLASS_WEALTH = [0.1, 0.3, 1, 3, 8];

export function treasuryStep(ctx: Ctx): number {
  const { s } = ctx;
  const faith = playerFaith(s);
  let income = 0;
  for (const n of s.nodes) {
    const f = nodeFollowers(n, faith.id);
    if (f <= 0) continue;
    const wealth = CLASSES.reduce((a, _, i) => a + n.classMix[i] * CLASS_WEALTH[i], 0);
    // Tithes scale with how much the faith asks and how committed members are.
    income += f * wealth * (0.5 + faith.doctrine.strictness / 20) * (0.4 + (n.fervor[faith.id] ?? 0) / 100) * 0.006;
  }
  for (const c of activeMembers(s, faith.id)) {
    if (c.role === 'organiser') income += c.stats.int * 0.4;
    if (c.role === 'patron') {
      const means = c.cls === 'elite' ? 16 : c.cls === 'wealthy' ? 10 : 3;
      income += loyaltyOf(c) > 0 ? means : means * 0.3;
    }
  }
  s.coin = Math.round((s.coin + income) * 10) / 10;
  return income;
}
