// The yearly loop. One turn = one year.
//  1. Draw events (dealt after this year's answers; answered next turn)
//  2-3. Player actions, resolved with d20 + modifiers
//  4. Faith spreads on the network
//  5. Faith morphs: member pull against holding power; visions; regional variants
//  6. Characters act: age, loyalty, betrayal, death
//  7. Rival actors respond
//  8. Succession, new characters, control and strain, win and loss

import { revivalStep } from './revival';
import { ordinationStep } from './ordination';
import { tractsStep } from './tracts';
import { persecutionStep } from './persecution';
import { secularStep } from './secular';
import { allianceStep } from './alliance';
import { actorsStep } from './actors';
import { agentsStep, plantAgents } from './agents';
import { rivalAiStep } from '../ai/utility';
import { institutionDrift, institutionsStep } from './institutions';
import { checkOutcome, favourInfluenceStep } from './victory';
import { ACTIONS_PER_YEAR, isFree, resolveAction, type PlayerAction } from './actions';
import { charactersStep } from './characters';
import { loadContent } from './content';
import { newScratch, type Ctx } from './ctx';
import { treasuryStep } from './economy';
import { newConvertsStep, replaceDeadPowers, successionStep } from './generations';
import { spreadStep } from './growth';
import { controlProfile } from './control';
import { controlStep } from './practices';
import { doctrineStep } from './doctrine';
import { visionsStep } from './visions';
import { variantsStep } from './variants';
import { captureStep } from './capture';
import { kinStep } from './kin';
import { frontsStep } from './fronts';
import { eventsStep } from './events';
import { groupsStep } from './groups';
import { formationsStep } from './formations';
import { divineStep } from './divine';
import { householdsStep } from './households';
import { ritesStep } from './rites';
import { splitStep } from './split';
import { strikeStep } from './strike';
import { foreignMissionsStep, missionariesStep } from './missionaries';
import { Rng } from './rng';
import {
  charById,
  fervor,
  followers,
  playerFaith,
  type GameState,
  type SimEvent,
} from './state';
import { createGame, type NewGameOptions } from './world';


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
  s.accounts = {};
  const ctx = makeCtx(s);
  const faith = playerFaith(s);

  // 2-3. Player actions (answers to last year's event among them).
  let used = 0;
  for (const a of actions) {
    if (!isFree(a)) {
      if (used >= ACTIONS_PER_YEAR) continue;
      used++;
    }
    resolveAction(ctx, a);
  }
  // 1. Events: goals come due, a lapsed event takes its default, and the deck
  // may deal a new one for the coming turn (dealt after the answers, so the
  // leadership always sees it before it must act).
  formationsStep(ctx);
  eventsStep(ctx);
  groupsStep(ctx);
  // 4. Spread (fronts add their recruiting first).
  frontsStep(ctx);
  spreadStep(ctx);
  // 5. Morph: members pull the doctrine; institutions pull toward hierarchy (below).
  doctrineStep(ctx);
  visionsStep(ctx);
  variantsStep(ctx);
  // 6. Characters.
  const leader = charById(s, faith.leaderId);
  ctx.turn.leaderless = !leader || leader.status !== 'free';
  const ctl = controlProfile(s, ctx.content, faith);
  ctx.turn.control = { total: ctl.total, surveillance: ctl.surveillance };
  charactersStep(ctx);
  agentsStep(ctx);
  // 7. Rival actors.
  actorsStep(ctx);
  secularStep(ctx);
  revivalStep(ctx);
  persecutionStep(ctx);
  allianceStep(ctx);
  rivalAiStep(ctx);
  foreignMissionsStep(ctx);
  missionariesStep(ctx);
  divineStep(ctx);
  splitStep(ctx);
  householdsStep(ctx);
  ritesStep(ctx);
  strikeStep(ctx);
  kinStep(ctx);
  plantAgents(ctx);
  favourInfluenceStep(ctx);
  captureStep(ctx);
  // 8. Succession, generations, institutions, treasury, end checks.
  const hasLeader = successionStep(ctx);
  replaceDeadPowers(ctx);
  newConvertsStep(ctx);
  controlStep(ctx);
  institutionDrift(ctx);
  treasuryStep(ctx);
  institutionsStep(ctx);
  ordinationStep(ctx);
  tractsStep(ctx);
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
    accounts: { ...s.accounts },
  });
}


export { checkOutcome };
