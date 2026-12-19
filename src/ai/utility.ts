// Utility AI for AI-run movements (rival upstarts and breakaways).
// Each year a movement scores its available moves from its goals, its
// personality and the current state, and plays the best one (with a little
// noise so it isn't predictable). Rulers and churches are still the thin
// threshold scaffolding in engine/actors.ts.

import { loyaltyOf, makeCharacter, nameGenFor, remember } from '../engine/characters';
import type { Ctx } from '../engine/ctx';
import { exposure } from '../engine/growth';
import { appealDelta } from '../engine/personas';
import {
  CLASSES,
  PERSONAS,
  activeMembers,
  charById,
  clamp,
  heatOf,
  nodeById,
  nodeShare,
  realmOfNode,
  type ClassName,
  type Faith,
  type NetNode,
  type Persona,
} from '../engine/state';

type Move =
  | { kind: 'expand'; node: NetNode }
  | { kind: 'poach'; node: NetNode }
  | { kind: 'court'; target: string }
  | { kind: 'lieLow'; realmId: string };

export function rivalAiStep(ctx: Ctx) {
  const { s } = ctx;
  for (const faith of s.faiths) {
    if (faith.kind !== 'movement' || faith.isPlayer) continue;
    if (!ensureLeader(ctx, faith)) continue;
    const move = chooseMove(ctx, faith);
    if (move) play(ctx, faith, move);
  }
}

/** An AI movement whose leader is gone raises a new one from its strongest node, or dies out. */
function ensureLeader(ctx: Ctx, faith: Faith): boolean {
  const { s, rng, content } = ctx;
  const leader = charById(s, faith.leaderId);
  if (leader && leader.status === 'free' && leader.faithId === faith.id) return true;
  const heirs = activeMembers(s, faith.id);
  if (heirs.length) {
    const h = heirs.sort((a, b) => b.stats.cha + b.stats.res - (a.stats.cha + a.stats.res))[0];
    faith.leaderId = h.id;
    h.rank = 3;
    h.role = 'founder';
    faith.successions++;
    return true;
  }
  let best: NetNode | null = null;
  for (const n of s.nodes) if (!best || nodeShare(n, faith.id) * n.pop > nodeShare(best, faith.id) * best.pop) best = n;
  if (!best || nodeShare(best, faith.id) * best.pop < 30) return false;
  const persona = rng.weighted(PERSONAS as unknown as Persona[], (p) => best!.members[faith.id][PERSONAS.indexOf(p)])!;
  const cls = rng.weighted(CLASSES as unknown as ClassName[], (c) => best!.classMix[CLASSES.indexOf(c)])!;
  const c = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: best.regionId, nodeId: best.id, cls, persona, faithId: faith.id });
  c.rank = 3;
  c.role = 'founder';
  s.characters.push(c);
  faith.leaderId = c.id;
  faith.successions++;
  return true;
}

function chooseMove(ctx: Ctx, faith: Faith): Move | null {
  const { s, rng, content } = ctx;
  const ai = faith.ai ?? { aggression: 0.5, caution: 0.5 };
  const leader = charById(s, faith.leaderId)!;
  const options: { move: Move; u: number }[] = [];
  const pid = s.playerFaithId;
  // Expand: the node where a push converts the most, among the faith's nodes and their neighbours.
  let bestExpand: { node: NetNode; v: number } | null = null;
  let bestPoach: { node: NetNode; v: number } | null = null;
  for (const n of s.nodes) {
    const own = nodeShare(n, faith.id);
    const e = exposure(s, n, faith.id);
    if (own <= 0 && e <= 0.005) continue;
    const d = appealDelta(s, content, n, faith);
    const pull = d.reduce((a, x, i) => a + Math.max(0, x) * n.personaMix[i], 0);
    const v = pull * (1 - own) * (0.3 + e);
    if (!bestExpand || v > bestExpand.v) bestExpand = { node: n, v };
    const theirs = nodeShare(n, pid);
    if (theirs > 0.005) {
      const pv = theirs * (1 - (n.fervor[pid] ?? 0) / 100) * (0.3 + e);
      if (!bestPoach || pv > bestPoach.v) bestPoach = { node: n, v: pv };
    }
  }
  const heatAt = (n: NetNode) => heatOf(s, realmOfNode(s, n).id, faith.id);
  if (bestExpand) options.push({ move: { kind: 'expand', node: bestExpand.node }, u: 1 + bestExpand.v * 3 - (heatAt(bestExpand.node) / 100) * ai.caution * 2 });
  if (bestPoach) options.push({ move: { kind: 'poach', node: bestPoach.node }, u: 0.6 + ai.aggression * 1.2 + bestPoach.v * 20 - (heatAt(bestPoach.node) / 100) * ai.caution * 2 });
  // Court a wavering member of the player's faith.
  const marks = activeMembers(s, pid).filter((c) => c.id !== s.faiths.find((f) => f.id === pid)!.leaderId && loyaltyOf(c) < 12 && !c.tags.includes(`courted:${faith.id}`));
  if (marks.length) {
    const t = marks.sort((a, b) => loyaltyOf(a) - loyaltyOf(b))[0];
    options.push({ move: { kind: 'court', target: t.id }, u: 0.5 + ai.aggression + (12 - loyaltyOf(t)) / 30 });
  }
  // Lie low where the heat is on.
  const realm = realmOfNode(s, nodeById(s, leader.nodeId));
  const h = heatOf(s, realm.id, faith.id);
  if (h > 45) options.push({ move: { kind: 'lieLow', realmId: realm.id }, u: (ai.caution * h) / 35 });
  if (!options.length) return null;
  for (const o of options) o.u += rng.gauss() * 0.25;
  options.sort((a, b) => b.u - a.u);
  return options[0].move;
}

function play(ctx: Ctx, faith: Faith, move: Move) {
  const { s } = ctx;
  const leader = charById(s, faith.leaderId)!;
  const pid = s.playerFaithId;
  switch (move.kind) {
    case 'expand':
    case 'poach': {
      const push = 0.08 + leader.stats.cha * 0.004;
      move.node.preach[faith.id] = (move.node.preach[faith.id] ?? 0) + push;
      const realm = realmOfNode(s, move.node);
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 2, 0, 100);
      if (move.kind === 'poach' || nodeShare(move.node, pid) > 0)
        ctx.emit('rival', { move: move.kind }, { rival: faith.id, where: move.node.id, who: leader.id });
      break;
    }
    case 'court': {
      const t = charById(s, move.target)!;
      t.loyalty.offers += 8 + (leader.stats.cha - 10);
      t.tags.push(`courted:${faith.id}`);
      remember(t, { year: s.year, kind: 'debt', about: leader.id, weight: 2, note: 'courted' });
      ctx.emit('rival', { move: 'court' }, { rival: faith.id, who: t.id, by: leader.id });
      break;
    }
    case 'lieLow': {
      const realm = s.realms.find((r) => r.id === move.realmId)!;
      realm.lowProfileUntil[faith.id] = s.year + 1;
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) - 8, 0, 100);
      break;
    }
  }
}
