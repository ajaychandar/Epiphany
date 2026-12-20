// Changing direction: switching the victory path once, at a cost.
// The leadership decides that the faith's aim was wrong. It is allowed once per
// chronicle, costs coin, unsettles the faithful, and the new aim starts from
// whatever the faith has already built.

import type { Ctx } from './ctx';
import { VICTORY_PATHS, clamp, coinFlow, playerFaith, type GameState, type VictoryPath } from './state';

export const REORIENT = { cost: 40, fervor: 4, strain: 5, minYear: 3 };

export const PATH_LABEL: Record<VictoryPath, string> = {
  dominance: 'Dominance: the largest faith in the world',
  patronage: 'Patronage: a ruler adopts the faith as the state religion',
  endurance: 'Endurance: survive generations of leaders',
  influence: 'Influence: shape the law and custom of the realms',
  fidelity: 'Fidelity: stay true to the founding teaching',
  capture: 'State capture: a believer on the throne, the court ours',
};

export function pathError(s: GameState, path: VictoryPath): string | null {
  if (!VICTORY_PATHS.includes(path)) return 'No such aim.';
  if (s.settings.switched) return 'The faith has already changed its aim once.';
  if (s.settings.victory === path) return 'That is already our aim.';
  if (s.year - s.startYear < REORIENT.minYear) return 'It is too early to say the aim was wrong.';
  if (s.coin < REORIENT.cost) return `Changing direction costs ${REORIENT.cost} coin.`;
  return null;
}

export function switchPath(ctx: Ctx, path: VictoryPath) {
  const { s } = ctx;
  const f = playerFaith(s);
  const from = s.settings.victory;
  coinFlow(s, 'court', -REORIENT.cost);
  s.settings.victory = path;
  s.settings.switched = true;
  f.strain = clamp(f.strain + REORIENT.strain, 0, 100);
  for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - REORIENT.fervor, 0, 100);
  ctx.emit('rites', { event: 'reorient', from: PATH_LABEL[from].split(':')[0], to: PATH_LABEL[path].split(':')[0] }, {});
}
