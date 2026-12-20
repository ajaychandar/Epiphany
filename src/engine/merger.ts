// Merger: a sister church, or any friendly splinter, can be taken back into the fold.
// Its people and leaders join us; its distinct teaching is folded into ours.
import type { Ctx } from './ctx';
import { disposition } from './kin';
import { AXES, clamp, coinFlow, followers, playerFaith, type Faith, type GameState } from './state';

export const MERGER = { cost: 30, maxHostility: 45, minFollowers: 20, keep: 0.9, strain: 3, blend: 0.25 };

export function mergeable(s: GameState): Faith[] {
  const p = playerFaith(s);
  return s.faiths.filter((f) => f.kind === 'movement' && !f.isPlayer && f.parentId === p.id && (f.hostility ?? 50) <= MERGER.maxHostility && disposition(f) !== 'hostile' && followers(s, f.id) >= MERGER.minFollowers);
}

export function mergerError(s: GameState, faithId: string): string | null {
  const f = s.faiths.find((x) => x.id === faithId);
  if (!f || !mergeable(s).includes(f)) return 'That church cannot be joined to ours.';
  if (s.coin < MERGER.cost) return `A merger costs ${MERGER.cost} coin.`;
  return null;
}

export function merge(ctx: Ctx, faithId: string) {
  const { s } = ctx;
  const p = playerFaith(s);
  const k = s.faiths.find((x) => x.id === faithId)!;
  coinFlow(s, 'court', -MERGER.cost);
  for (const n of s.nodes) {
    const from = n.members[k.id];
    if (!from) continue;
    const to = (n.members[p.id] ??= from.map(() => 0));
    for (let i = 0; i < from.length; i++) {
      to[i] = clamp(to[i] + from[i] * MERGER.keep, 0, 1);
      from[i] = 0;
    }
    if (n.fervor[k.id] !== undefined) n.fervor[p.id] = n.fervor[p.id] === undefined ? n.fervor[k.id] : (n.fervor[p.id] + n.fervor[k.id]) / 2;
  }
  for (const c of s.characters) {
    if (c.faithId !== k.id) continue;
    c.faithId = p.id;
    c.rank = Math.min(c.rank, 2);
    if (c.id === k.leaderId) c.role = 'preacher';
  }
  // The joined church's emphases pull our teaching a little toward theirs.
  for (const a of AXES) p.doctrine[a] += (k.doctrine[a] - p.doctrine[a]) * MERGER.blend;
  p.strain = clamp(p.strain + MERGER.strain, 0, 100);
  k.mergedInto = p.id;
  k.leaderId = null;
  k.hostility = undefined;
  k.ai = undefined;
  ctx.emit('rites', { event: 'merged', name: k.name }, { ...(k.homeRegionId ? { region: k.homeRegionId } : {}) });
}
