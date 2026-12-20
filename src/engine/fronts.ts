// Front organisations: charities, study circles and businesses that recruit for
// the faith under another name (a staple of high-control groups; see Lalich).
// They turn coin into reach: steady recruiting pressure and charity in their
// region, and people there meet the friendly front, not the group, so control
// and notoriety put fewer of them off. An open faith has little to hide, so a
// front does most for a controlling one. Each costs upkeep, and each year it may
// be exposed as deceptive recruitment: closed, with notoriety and Heat to pay.

import type { Ctx } from './ctx';
import { clamp, coinFlow, nodeById, playerFaith, regionById, type Faith, type GameState } from './state';

export const FRONTS = {
  max: 4,
  /** Recruiting pressure added to every node of the region each year. */
  preach: 0.05,
  relief: 0.1,
  /** Fraction of control and notoriety's appeal penalty the front hides in its region. */
  shield: 0.5,
  exposeBase: 0.02,
  exposeNotoriety: 1 / 800,
  /** Only Heat past 50 means the authorities are digging. */
  exposeHeat: 1 / 1000,
  scandalNotoriety: 8,
  scandalHeat: 8,
};

const KINDS = ['a charity', 'a study circle', 'a trading house', 'a healing society', 'a reading room'];

export function regionPop(s: GameState, regionId: string): number {
  return regionById(s, regionId).nodeIds.reduce((a, id) => a + nodeById(s, id).pop, 0);
}
export function frontCost(s: GameState, regionId: string): number {
  return Math.round(30 + regionPop(s, regionId) / 8000);
}
export function frontUpkeep(s: GameState, regionId: string): number {
  return Math.round(5 + regionPop(s, regionId) / 20000);
}
export function hasFront(f: Faith, regionId: string): boolean {
  return f.fronts?.[regionId] !== undefined;
}

export function frontError(s: GameState, regionId: string): string | null {
  const f = playerFaith(s);
  if (!s.regions.some((r) => r.id === regionId)) return 'No such region.';
  if (hasFront(f, regionId)) return 'We already run a front there.';
  if (Object.keys(f.fronts ?? {}).length >= FRONTS.max) return `We can keep at most ${FRONTS.max} fronts going.`;
  if (s.coin < frontCost(s, regionId)) return `Founding a front there costs ${frontCost(s, regionId)} coin.`;
  return null;
}

export function foundFront(ctx: Ctx, regionId: string) {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const cost = frontCost(s, regionId);
  coinFlow(s, 'fronts', -cost);
  (f.fronts ??= {})[regionId] = s.year;
  (f.frontKinds ??= {})[regionId] = rng.pick(KINDS);
  ctx.emit('front', { event: 'founded', kind: f.frontKinds[regionId], cost, upkeep: frontUpkeep(s, regionId) }, { region: regionId });
}

/** Close a front by choice (no scandal). */
export function closeFront(ctx: Ctx, regionId: string) {
  const f = playerFaith(ctx.s);
  if (f.fronts) delete f.fronts[regionId];
  ctx.emit('front', { event: 'closed', kind: f.frontKinds?.[regionId] ?? 'the front' }, { region: regionId });
}

/** Yearly, before the spread: upkeep, recruiting, charity, and the risk of exposure. */
export function frontsStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  if (!f.fronts) return;
  for (const regionId of Object.keys(f.fronts)) {
    const upkeep = frontUpkeep(s, regionId);
    const kind = f.frontKinds?.[regionId] ?? 'the front';
    if (s.coin < upkeep) {
      delete f.fronts[regionId];
      ctx.emit('front', { event: 'unpaid', kind }, { region: regionId });
      continue;
    }
    coinFlow(s, 'fronts', -upkeep);
    const region = regionById(s, regionId);
    const realm = s.realms.find((r) => r.id === region.realmId)!;
    const heat = realm.heat[f.id] ?? 0;
    // A secretive doctrine keeps the trail to the faith cold.
    const hidden = 1 - Math.max(0, f.doctrine.secrecy) / 20;
    if (rng.chance((FRONTS.exposeBase + f.notoriety * FRONTS.exposeNotoriety + Math.max(0, heat - 50) * FRONTS.exposeHeat) * hidden)) {
      delete f.fronts[regionId];
      f.notoriety = clamp(f.notoriety + FRONTS.scandalNotoriety, 0, 100);
      realm.heat[f.id] = clamp(heat + FRONTS.scandalHeat, 0, 100);
      ctx.emit('front', { event: 'exposed', kind }, { region: regionId, realm: realm.id });
      continue;
    }
    for (const id of region.nodeIds) {
      const n = nodeById(s, id);
      n.preach[f.id] = (n.preach[f.id] ?? 0) + FRONTS.preach;
      n.relief[f.id] = clamp((n.relief[f.id] ?? 0) + FRONTS.relief, 0, 1);
    }
  }
}
