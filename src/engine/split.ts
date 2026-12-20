// Schism choice (design doc: Schism). When a breakaway takes a real share of
// the faith, the leadership must decide where it stands: stay with the
// mother church and face them as a rival or a sister, or follow the
// breakaway and carry the movement's name forward under its new leader.
// Following means starting again with what the dissenter took, the
// dissenter's doctrine, and friends who went along; the old church becomes
// an AI-run rival that remembers who walked out.

import type { Ctx } from './ctx';
import { startingHostility } from './kin';
import { activeMembers, charById, clamp, followers, playerFaith, type Faith, type GameState } from './state';

export const SPLIT = {
  /** A breakaway holds this share of what the faith had before it left for the leadership to be asked. */
  share: 0.08,
  /** Causes that offer the choice (internal formation splits do not). */
  causes: ['succession', 'heresy', 'revelation', 'variant'],
  patience: 2,
  /** Members the new faith has at least, borrowed from the old if need be. */
  minMembers: 4,
};

/** Called by breakaway(): offer the choice if the split is large enough. */
export function offerChoice(ctx: Ctx, origin: Faith, kin: Faith, moved: number, cause: string) {
  const { s } = ctx;
  if (!origin.isPlayer || !SPLIT.causes.includes(cause) || origin.split) return;
  const left = followers(s, origin.id);
  if (moved < SPLIT.share * (left + moved)) return;
  origin.split = { newId: kin.id, year: s.year, cause };
}

export function splitError(s: GameState, f: Faith): string | null {
  const sp = f.split;
  if (!sp) return 'No split awaits an answer.';
  const kin = s.faiths.find((x) => x.id === sp.newId);
  if (!kin || kin.kind !== 'movement' || followers(s, kin.id) < 1) return 'The breakaway is gone.';
  const lead = charById(s, kin.leaderId);
  if (!lead || lead.status !== 'free') return 'The breakaway has lost its leader.';
  return null;
}

/** Yearly: an unanswered split settles itself: we stay. */
export function splitStep(ctx: Ctx) {
  const f = playerFaith(ctx.s);
  const sp = f.split;
  if (!sp) return;
  if (splitError(ctx.s, f) || ctx.s.year - sp.year >= SPLIT.patience) {
    delete f.split;
    ctx.emit('split', { event: 'stayed' }, { rival: sp.newId });
  }
}

export function answerSplit(ctx: Ctx, choice: 'stay' | 'follow') {
  const { s } = ctx;
  const old = playerFaith(s);
  const sp = old.split;
  if (!sp) return;
  const kin = s.faiths.find((x) => x.id === sp.newId);
  delete old.split;
  if (!kin || choice === 'stay') {
    ctx.emit('split', { event: 'stayed' }, { rival: sp.newId });
    return;
  }
  // The leadership walks over to the breakaway and takes the helm of it.
  const lead = charById(s, kin.leaderId)!;
  const mine = () => activeMembers(s, kin.id);
  // Friends and the faithful in the dissenter's region come too, then the nearest to make up a council.
  const spare = activeMembers(s, old.id)
    .filter((c) => c.id !== old.leaderId)
    .sort((a, b) => Number(b.regionId === lead.regionId) - Number(a.regionId === lead.regionId) || b.loyalty.belief - a.loyalty.belief);
  for (const c of spare) {
    if (mine().length >= SPLIT.minMembers) break;
    c.faithId = kin.id;
  }
  // Carry the player's own record to the new faith: what people feel, and the standing it earned.
  if (old.groups) kin.groups = JSON.parse(JSON.stringify(old.groups)) as typeof old.groups;
  kin.isPlayer = true;
  kin.kind = 'movement';
  delete kin.hostility;
  delete kin.ai;
  s.playerFaithId = kin.id;
  old.isPlayer = false;
  old.ai = { aggression: 0.5, caution: 0.5 };
  old.hostility = clamp(startingHostility(kin, 'heresy', lead.regionId, 10, false) + 10, 0, 100);
  old.heirId = undefined;
  old.event = undefined;
  old.vision = undefined;
  lead.rank = Math.max(lead.rank, 3);
  lead.role = 'founder';
  s.log.push({ year: s.year, kind: 'split', data: { event: 'followed', name: kin.name, old: old.name }, refs: { who: lead.id, rival: old.id } });
}
