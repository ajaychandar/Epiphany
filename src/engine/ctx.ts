// Per-turn context passed to every system step.

import type { Content } from './content';
import type { Rng } from './rng';
import type { GameState, SimEvent, SimEventKind } from './state';

export interface Ctx {
  s: GameState;
  rng: Rng;
  content: Content;
  emit(kind: SimEventKind, data?: SimEvent['data'], refs?: SimEvent['refs']): void;
  /** Per-turn scratch values shared between steps (cleared each year). */
  turn: TurnScratch;
}

export interface TurnScratch {
  /** New converts this year per node id (player faith). */
  converts: Record<string, number>;
  /** Realms whose leadership was disrupted this year (opening for betrayal). */
  leaderless: boolean;
  /** Characters arrested this year. */
  arrested: string[];
}

export function newScratch(): TurnScratch {
  return { converts: {}, leaderless: false, arrested: [] };
}
