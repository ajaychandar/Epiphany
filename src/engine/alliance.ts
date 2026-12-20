// Rival alliances: when one movement runs far ahead, two lesser rivals may make common cause against it.
// Allies stop poaching each other and denounce us together. The pact lapses when one of them fades or after a time.
import { Rng } from './rng';
import type { Ctx } from './ctx';
import { followers, playerFaith, type Faith } from './state';

export const ALLIANCE = { leadShare: 0.3, minShare: 0.05, chance: 0.07, lasts: 14, poachFactor: 0.2, denounceBoost: 1.4 };

export function alliedWith(a: Faith, b: Faith): boolean {
  return !!a.allies && b.id in a.allies;
}

export function allianceStep(ctx: Ctx) {
  const { s } = ctx;
  const movements = s.faiths.filter((f) => f.kind === 'movement' && followers(s, f.id) >= 1);
  const alive = new Set(movements.map((f) => f.id));
  for (const f of s.faiths) {
    if (!f.allies) continue;
    for (const [id, since] of Object.entries(f.allies)) {
      if (alive.has(f.id) && alive.has(id) && s.year - since < ALLIANCE.lasts) continue;
      delete f.allies[id];
      const other = s.faiths.find((x) => x.id === id);
      if (other?.allies) delete other.allies[f.id];
      if (f.id < id) if (other) ctx.emit('alliance', { event: 'ended', a: f.name, b: other.name }, {});
    }
    if (!Object.keys(f.allies).length) delete f.allies;
  }
  const total = movements.reduce((a, f) => a + followers(s, f.id), 0);
  if (total <= 0) return;
  const p = playerFaith(s);
  if (followers(s, p.id) / total < ALLIANCE.leadShare) return;
  const rng = Rng.derive(s.seed, `alliance:${s.year}`);
  if (rng.next() > ALLIANCE.chance) return;
  const rivals = movements
    .filter((f) => !f.isPlayer && followers(s, f.id) / total >= ALLIANCE.minShare && !Object.keys(f.allies ?? {}).length && !(f.parentId === p.id && f.hostility !== undefined && f.hostility < 30))
    .sort((a, b) => followers(s, b.id) - followers(s, a.id));
  if (rivals.length < 2) return;
  const [a, b] = rivals;
  (a.allies ??= {})[b.id] = s.year;
  (b.allies ??= {})[a.id] = s.year;
  ctx.emit('alliance', { event: 'formed', a: a.name, b: b.name }, {});
}
