// The yearly loop. One turn = one year.
//  1. Draw events (event system: not yet built)
//  2-3. Player actions, resolved with d20 + modifiers
//  4. Faith spreads on the network
//  5. Faith morphs (member pull, visions: not yet built)
//  6. Characters act: age, loyalty, betrayal, death
//  7. Rival actors respond
//  8. Succession, new characters, win and loss

import { actorsStep } from './actors';
import { ACTIONS_PER_YEAR, isFree, resolveAction, type PlayerAction } from './actions';
import { charactersStep } from './characters';
import { loadContent } from './content';
import { newScratch, type Ctx } from './ctx';
import { treasuryStep } from './faith';
import { newConvertsStep, replaceDeadPowers, successionStep } from './generations';
import { spreadStep } from './growth';
import { Rng } from './rng';
import {
  charById,
  fervor,
  followers,
  nodeShare,
  playerFaith,
  type GameState,
  type Outcome,
  type SimEvent,
} from './state';
import { createGame, type NewGameOptions } from './world';

export const WIN = { endurance: 3, dominanceRegions: 0.6, dissolvedYears: 8, dissolvedFervor: 20 };

export function newGame(opts: NewGameOptions): GameState {
  const s = createGame(opts);
  const f = playerFaith(s);
  s.log.push({ year: s.year, kind: 'founding', data: { followers: Math.round(followers(s, f.id)) }, refs: { who: f.leaderId ?? '' } });
  recordStats(s);
  return s;
}

function makeCtx(s: GameState): Ctx {
  const rng = new Rng(s.rng);
  return {
    s,
    rng,
    content: loadContent(),
    turn: newScratch(),
    emit(kind, data = {}, refs) {
      s.log.push({ year: s.year, kind, data, ...(refs ? { refs } : {}) });
    },
  };
}

/** Play one year. Mutates and returns the state's new log entries. */
export function playYear(s: GameState, actions: PlayerAction[]): SimEvent[] {
  if (s.outcome) return [];
  const logStart = s.log.length;
  s.year += 1;
  const ctx = makeCtx(s);
  const faith = playerFaith(s);

  // 1. Events: TODO (event system).
  // 2-3. Player actions.
  let used = 0;
  for (const a of actions) {
    if (!isFree(a)) {
      if (used >= ACTIONS_PER_YEAR) continue;
      used++;
    }
    resolveAction(ctx, a);
  }
  // 4. Spread.
  spreadStep(ctx);
  // 5. Morph: TODO (member pull, visions).
  // 6. Characters.
  const leader = charById(s, faith.leaderId);
  ctx.turn.leaderless = !leader || leader.status !== 'free';
  charactersStep(ctx);
  // 7. Rival actors.
  actorsStep(ctx);
  // 8. Succession, generations, treasury, end checks.
  const hasLeader = successionStep(ctx);
  replaceDeadPowers(ctx);
  newConvertsStep(ctx);
  treasuryStep(ctx);
  recordStats(s);
  const outcome = hasLeader ? checkOutcome(s) : { kind: 'crushed' as const, reason: 'The leadership was wiped out with no one to succeed.' };
  if (outcome) {
    s.outcome = outcome;
    ctx.emit('gameOver', { outcome: outcome.kind, reason: outcome.reason });
  }
  return s.log.slice(logStart);
}

export function recordStats(s: GameState) {
  const f = playerFaith(s);
  const heat: Record<string, number> = {};
  let maxHeat = 0;
  for (const r of s.realms) {
    const h = Math.round(r.heat[f.id] ?? 0);
    heat[r.id] = h;
    maxHeat = Math.max(maxHeat, h);
  }
  const present = s.regions.filter((r) => r.nodeIds.some((id) => (s.nodes.find((n) => n.id === id)!.members[f.id] ?? []).some((x) => x > 0))).length;
  s.history.push({
    year: s.year,
    followers: Math.round(followers(s, f.id)),
    fervor: Math.round(fervor(s, f.id) * 10) / 10,
    coin: s.coin,
    maxHeat,
    heat,
    regionsPresent: present,
  });
}

export function checkOutcome(s: GameState): Outcome | null {
  const f = playerFaith(s);
  const total = followers(s, f.id);
  if (total < 1) return { kind: 'crushed', reason: 'The last of the faithful are gone.' };
  const fv = fervor(s, f.id);
  s.counters.lowFervorYears = fv < WIN.dissolvedFervor ? s.counters.lowFervorYears + 1 : 0;
  if (s.counters.lowFervorYears >= WIN.dissolvedYears)
    return { kind: 'dissolved', reason: `Fervor stayed under ${WIN.dissolvedFervor} for ${WIN.dissolvedYears} years; the faith faded into folk custom.` };
  let majority = 0;
  for (const r of s.regions) {
    let fol = 0;
    let pop = 0;
    for (const id of r.nodeIds) {
      const n = s.nodes.find((x) => x.id === id)!;
      fol += nodeShare(n, f.id) * n.pop;
      pop += n.pop;
    }
    if (fol / pop > 0.5) majority++;
  }
  if (majority / s.regions.length >= WIN.dominanceRegions)
    return { kind: 'dominance', reason: `The faith holds a majority in ${majority} of ${s.regions.length} regions.` };
  if (f.successions >= WIN.endurance) return { kind: 'endurance', reason: `The faith has survived ${f.successions} successions.` };
  return null;
}
