// Denounce and slander: turning a ruler against another faith. A denunciation
// reports what is true (a rival's real notoriety, Heat or violence) and is safe
// but needs something real to report. A slander invents or inflates a charge:
// it works against anyone and bites harder, and if it is traced home the
// ruler's trust, our name and our members' peace pay for it.

import type { Ctx } from './ctx';
import { check, statMod, type CheckResult } from './dice';
import { arrest, realmFollowersPop } from './actors';
import { activeMembers, clamp, coinFlow, playerFaith, rel, type Character, type Faith, type GameState, type Realm } from './state';

export type SmearMode = 'denounce' | 'slander';

export const SMEAR = {
  cost: 10,
  minPresence: 30,
  /** A denunciation needs this much real fault (0..1) to report. */
  minFault: 0.15,
  dc: 12,
  /** Slander is easier to make stick... */
  slanderBonus: 3,
  /** ...and, when it works, falls on the target harder. */
  harm: { denounce: 9, slander: 14 },
  /** Chance a slander is traced home (before the envoy's cunning): when it lands, and when it fails. */
  exposed: { landed: 0.3, failed: 0.65 },
  hostility: { denounce: 8, slander: 16 },
};

/** How much true fault there is to report against a faith in a realm, 0..1. */
export function faultOf(_s: GameState, target: Faith, realm: Realm): number {
  return clamp(Math.max(target.notoriety / 100, ((realm.heat[target.id] ?? 0) / 100) * 0.9, (target.strain ?? 0) / 150), 0, 1);
}

export function smearError(s: GameState, mode: SmearMode, faithId: string, realmId: string): string | null {
  const f = playerFaith(s);
  const target = s.faiths.find((x) => x.id === faithId);
  const realm = s.realms.find((r) => r.id === realmId);
  if (!target || target.isPlayer || target.kind !== 'movement') return 'No such faith.';
  if (!realm || realm.stub || !realm.rulerId) return 'There is no court there to hear it.';
  if (realmFollowersPop(s, realm, target.id).followers < SMEAR.minPresence) return 'They have no presence in that realm.';
  if (realmFollowersPop(s, realm, f.id).followers < 1 && !activeMembers(s, f.id).some((c) => s.regions.find((r) => r.id === c.regionId)?.realmId === realm.id)) return 'We have no one in that realm to carry the word.';
  if (mode === 'denounce' && faultOf(s, target, realm) < SMEAR.minFault) return 'There is nothing true enough to report against them there.';
  if (s.coin < SMEAR.cost) return `Envoys and gifts cost ${SMEAR.cost} coin.`;
  return null;
}

function envoyOf(s: GameState, f: Faith, realm: Realm): Character | undefined {
  const pool = activeMembers(s, f.id).filter((c) => c.status === 'free');
  const near = pool.filter((c) => s.regions.find((r) => r.id === c.regionId)?.realmId === realm.id);
  return [...(near.length ? near : pool)].sort((a, b) => b.stats.cun + b.stats.cha / 2 - (a.stats.cun + a.stats.cha / 2))[0];
}

export function smearOdds(s: GameState, mode: SmearMode, target: Faith, realm: Realm) {
  const f = playerFaith(s);
  const envoy = envoyOf(s, f, realm);
  const fault = faultOf(s, target, realm);
  const trust = rel(realm, target.id).trust;
  const mod = (envoy ? statMod(envoy.stats.cun) : 0) + (mode === 'slander' ? SMEAR.slanderBonus : Math.floor(fault * 6)) - Math.floor(Math.max(0, trust) / 15);
  const dc = SMEAR.dc;
  return { mod, dc, envoy, fault, chance: clamp((21 - (dc - mod)) / 20, 0.05, 0.95) };
}

export function smear(ctx: Ctx, mode: SmearMode, faithId: string, realmId: string): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const target = s.faiths.find((x) => x.id === faithId)!;
  const realm = s.realms.find((r) => r.id === realmId)!;
  const { mod, dc, envoy } = smearOdds(s, mode, target, realm);
  const r = check(rng, mod, dc);
  coinFlow(s, 'court', -SMEAR.cost);
  const refs = { realm: realm.id, rival: target.id, ...(envoy ? { who: envoy.id } : {}) };
  const rl = rel(realm, target.id);
  const k = r.band === 'triumph' ? 1.5 : r.band === 'success' ? 1 : r.band === 'partial' ? 0.4 : 0;
  if (k > 0) {
    realm.heat[target.id] = clamp((realm.heat[target.id] ?? 0) + SMEAR.harm[mode] * k, 0, 100);
    rl.trust = clamp(rl.trust - 6 * k, -50, 60);
    realm.favour[target.id] = clamp((realm.favour[target.id] ?? 0) - 6 * k, 0, 100);
    target.notoriety = clamp(target.notoriety + 3 * k, 0, 100);
    if (target.hostility !== undefined) target.hostility = clamp(target.hostility + SMEAR.hostility[mode] * (k > 0.5 ? 1 : 0.5), 0, 100);
  } else if (target.hostility !== undefined) target.hostility = clamp(target.hostility + SMEAR.hostility[mode] * 0.5, 0, 100);
  let exposed = false;
  if (mode === 'slander') {
    const p = (k > 0 ? SMEAR.exposed.landed : SMEAR.exposed.failed) - (envoy ? statMod(envoy.stats.cun) * 0.04 : 0);
    exposed = rng.chance(clamp(p, 0.05, 0.9));
    if (exposed) {
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 8, 0, 100);
      rel(realm, f.id).trust = clamp(rel(realm, f.id).trust - 6, -50, 60);
      f.notoriety = clamp(f.notoriety + 5, 0, 100);
      f.strain = clamp(f.strain + 3, 0, 100);
      if (target.hostility !== undefined) target.hostility = clamp(target.hostility + 8, 0, 100);
      for (const c of activeMembers(s, f.id)) if (c.stats.dev >= 14 && c.loyalty.belief > 0) c.loyalty.belief -= 1; // the honest are ashamed
      if (envoy && rng.chance(0.2)) arrest(ctx, envoy, realm, rng.int(1, 2));
    }
  }
  ctx.emit('smear', { event: `${mode}-${exposed ? 'exposed' : k > 0 ? 'landed' : 'failed'}`, band: r.band, roll: r.roll, total: r.total, dc: r.difficulty }, refs);
  return r;
}
