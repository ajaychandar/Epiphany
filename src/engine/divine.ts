// The divine king: proclaim a ruler more than a man. A bold bid for patronage
// (design doc: Patronage). Courts that are already warm take to it; a cold
// court, a rival church or the devout who hold God above kings do not.
// While it stands the ruler's favour is topped up each year, at the price of
// strain among the faithful and a quarrel with the established church.
// A new ruler ends it, and the old devotion goes sour.

import type { Ctx } from './ctx';
import { realmFollowersPop } from './actors';
import { check, statMod, type CheckResult } from './dice';
import { activeMembers, charById, clamp, coinFlow, playerFaith, rel, type Faith, type GameState, type Realm } from './state';

export const DIVINE = {
  cost: 30,
  minFavour: 20,
  minFollowers: 100,
  /** Yearly favour while the proclamation stands, up to the cap. */
  keep: 1.5,
  cap: 90,
  strainYear: 0.5,
  grudgeYear: 1,
  /** Favour lost with a successor who inherits a cult they never asked for. */
  lapse: 10,
};

export function divineError(s: GameState, f: Faith, realmId: string): string | null {
  const realm = s.realms.find((r) => r.id === realmId);
  if (!realm || !realm.rulerId) return 'There is no ruler there.';
  const ruler = charById(s, realm.rulerId);
  if (!ruler || ruler.status === 'dead') return 'There is no ruler there.';
  if (ruler.faithId === f.id) return 'The ruler already follows us.';
  if (realm.divine?.[f.id]) return 'We already proclaim this ruler divine.';
  if (realmFollowersPop(s, realm, f.id).followers < DIVINE.minFollowers) return `We need ${DIVINE.minFollowers} followers in the realm for the claim to be heard.`;
  if ((realm.favour[f.id] ?? 0) < DIVINE.minFavour) return `The ruler's favour must be at least ${DIVINE.minFavour}; they will not hear flattery from strangers.`;
  if (s.coin < DIVINE.cost) return `The rites cost ${DIVINE.cost} coin.`;
  return null;
}

export function divineChance(s: GameState, f: Faith, realm: Realm) {
  const leader = charById(s, f.leaderId);
  const mod = statMod(leader?.stats.cha ?? 10) + Math.floor(f.doctrine.authority / 4);
  const dc = 12 + Math.floor((rel(realm, f.id).churchGrudge ?? 0) / 5);
  return { mod, dc };
}

export function proclaimDivine(ctx: Ctx, realmId: string): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const realm = s.realms.find((r) => r.id === realmId)!;
  const { mod, dc } = divineChance(s, f, realm);
  const r = check(rng, mod, dc);
  coinFlow(s, 'court', -DIVINE.cost);
  const rl = rel(realm, f.id);
  const bump = (fav: number, heat: number, trust: number) => {
    realm.favour[f.id] = clamp((realm.favour[f.id] ?? 0) + fav, 0, 100);
    realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + heat, 0, 100);
    rl.trust = clamp(rl.trust + trust, -50, 60);
  };
  const refs = { realm: realm.id, ...(realm.rulerId ? { by: realm.rulerId } : {}) };
  if (r.band === 'failure') {
    bump(-15, 10, -8);
    rl.churchGrudge += 4;
    f.notoriety = clamp(f.notoriety + 4, 0, 100);
    ctx.emit('divine', { event: 'scorned', roll: r.roll, total: r.total, dc: r.difficulty }, refs);
    return r;
  }
  const k = r.band === 'triumph' ? 1.6 : r.band === 'success' ? 1 : 0.4;
  bump(15 * k, r.band === 'partial' ? 3 : -5 * k, 6 * k);
  realm.divine = { ...(realm.divine ?? {}), [f.id]: { rulerId: realm.rulerId!, since: s.year } };
  f.doctrine.authority = clamp(f.doctrine.authority + 2, -10, 10);
  f.doctrine.state = clamp(f.doctrine.state + 1, -10, 10);
  f.strain = clamp(f.strain + 4, 0, 100);
  rl.churchGrudge += 3;
  // The devout hold God above kings.
  for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - 3, 0, 100);
  ctx.emit('divine', { event: r.band === 'partial' ? 'grudging' : 'proclaimed', roll: r.roll, total: r.total, dc: r.difficulty }, refs);
  return r;
}

/** Yearly: the cult keeps the ruler sweet and the faithful uneasy; a new ruler ends it. */
export function divineStep(ctx: Ctx) {
  const { s } = ctx;
  const f = playerFaith(s);
  for (const realm of s.realms) {
    const d = realm.divine?.[f.id];
    if (!d) continue;
    const ruler = charById(s, realm.rulerId);
    if (!ruler || ruler.status === 'dead' || realm.rulerId !== d.rulerId) {
      delete realm.divine![f.id];
      const succ = ruler && ruler.faithId === f.id;
      if (!succ) realm.favour[f.id] = clamp((realm.favour[f.id] ?? 0) - DIVINE.lapse, 0, 100);
      ctx.emit('divine', { event: 'lapsed' }, { realm: realm.id });
      continue;
    }
    if (realm.favour[f.id] < DIVINE.cap) realm.favour[f.id] = clamp(realm.favour[f.id] + DIVINE.keep, 0, DIVINE.cap);
    f.strain = clamp(f.strain + DIVINE.strainYear, 0, 100);
    rel(realm, f.id).churchGrudge += DIVINE.grudgeYear;
    // Our own more devout members mutter: a bit more for the very pious.
    for (const c of activeMembers(s, f.id)) if (c.stats.dev >= 15 && c.loyalty.belief > 0 && ctx.rng.chance(0.05)) c.loyalty.belief -= 1;
  }
}
