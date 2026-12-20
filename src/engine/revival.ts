// Revival: a rival movement that has died out is not always gone. Years later a few people gather
// again around an old name, with a new leader. Played by the world, not by us.
import { Rng } from './rng';
import type { Ctx } from './ctx';
import { PERSONAS, followers, type NetNode } from './state';

export const REVIVAL = { after: 12, chance: 0.04, share: 0.03 };

export function revivalStep(ctx: Ctx) {
  const { s } = ctx;
  for (const f of s.faiths) {
    if (f.kind !== 'movement' || f.isPlayer || f.mergedInto) continue;
    if (followers(s, f.id) >= 1) {
      delete f.collapsedYear;
      continue;
    }
    f.collapsedYear ??= s.year;
    if (s.year - f.collapsedYear < REVIVAL.after) continue;
    const rng = Rng.derive(s.seed, `revival:${f.id}:${s.year}`);
    if (rng.next() > REVIVAL.chance) continue;
    const home = s.nodes.filter((n) => n.regionId === f.homeRegionId);
    const pool = home.length ? home : s.nodes;
    const node: NetNode = rng.pick(pool);
    const m = (node.members[f.id] ??= node.personaMix.map(() => 0));
    for (let i = 0; i < PERSONAS.length; i++) m[i] = Math.max(m[i], REVIVAL.share);
    node.fervor[f.id] = 60;
    f.leaderId = null; // the rival AI raises a new one from this town
    delete f.collapsedYear;
    ctx.emit('rival', { move: 'revival' }, { rival: f.id, where: node.id });
  }
}
