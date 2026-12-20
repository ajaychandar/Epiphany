// Persecution that escalates. Heat is the ruler's reaction to what we do; wariness is the ruler's reaction
// to what we are. The larger and louder a faith grows in a realm, the more the court fears it, whatever it
// does. Wariness builds slowly and shows itself in three steps: a levy on the heretics, the seizure of
// our houses, and an edict against our leaders. It is eased by the ruler's favour, by lying low, by envoys
// at court, by a patron; and it ends where a believer holds the throne. After an edict breaks, the storm
// passes and wariness falls back.
import { arrest } from './actors';
import type { Ctx } from './ctx';
import { Rng } from './rng';
import { realmFollowersPop } from './actors';
import { charById, clamp, coinFlow, playerFaith, type Faith, type GameState, type Realm } from './state';

export const WARY = {
  /** Wariness gained per year: (share% ^ exponent) * scale. */
  exponent: 0.85,
  scale: 0.4,
  notoriety: 1 / 45,
  wing: 1 / 60,
  /** Eased per year by: the ruler's favour, lying low, each envoy at court, a patron ruler. */
  favour: 1 / 32,
  lowProfile: 1.2,
  envoy: 0.5,
  patron: 3,
  decay: 0.015,
  levyAt: 35,
  seizeAt: 60,
  edictAt: 85,
  levy: 2,
  seizeChance: 0.3,
  edictChance: 0.2,
  edictHeat: 6,
  stormRelief: 28,
  /** Followers in the realm who recant or flee: a yearly bleed once the court is hostile, and a blow when an edict falls. */
  bleed: 0.08,
  edictBlow: 0.2,
  fervorHit: 8,
  /** A faith under this share of a realm is beneath notice. */
  minShare: 0.02,
};

export type Wariness = 'unconcerned' | 'uneasy' | 'hostile' | 'afraid' | 'set against us';

export function wariness(realm: Realm, faithId: string): number {
  return realm.wary?.[faithId] ?? 0;
}

export function wariWord(w: number): Wariness {
  return w >= WARY.edictAt ? 'set against us' : w >= WARY.seizeAt ? 'afraid' : w >= WARY.levyAt ? 'hostile' : w >= 12 ? 'uneasy' : 'unconcerned';
}

/** Per-year change in wariness, split into pressure and relief, for one realm. */
export function waryFlow(s: GameState, f: Faith, realm: Realm, share: number): { up: number; down: number } {
  const ruler = charById(s, realm.rulerId);
  const devout = ruler ? 0.75 + Math.min(20, ruler.stats.dev) / 20 : 1; // a devout ruler fears heresy more
  const up = (Math.pow(share * 100, WARY.exponent) * WARY.scale + f.notoriety * WARY.notoriety + (f.wing?.strength ?? 0) * WARY.wing) * devout;
  const envoys = s.characters.filter((c) => c.faithId === f.id && c.role === 'envoy' && c.status === 'free' && s.regions.find((r) => r.id === c.regionId)?.realmId === realm.id).length;
  const low = (realm.lowProfileUntil[f.id] ?? -1) >= s.year ? WARY.lowProfile : 0;
  const patron = (f.patronYears?.[realm.id] ?? 0) > 0 ? WARY.patron : 0;
  const down = (realm.favour[f.id] ?? 0) * WARY.favour + low + envoys * WARY.envoy + patron;
  return { up, down };
}

export function persecutionStep(ctx: Ctx) {
  const { s } = ctx;
  const f = playerFaith(s);
  const rng = Rng.derive(s.seed, `persecute:${s.year}`);
  for (const realm of s.realms) {
    if (realm.stub) continue;
    const w0 = wariness(realm, f.id);
    const ruler = charById(s, realm.rulerId);
    const { followers, pop } = realmFollowersPop(s, realm, f.id);
    const share = pop > 0 ? followers / pop : 0;
    if (ruler?.faithId === f.id) {
      if (w0 > 0) (realm.wary ??= {})[f.id] = 0;
      continue;
    }
    if (share < WARY.minShare && w0 <= 0) continue;
    const { up, down } = waryFlow(s, f, realm, share);
    let w = clamp(w0 + (share >= WARY.minShare ? up : 0) - down - w0 * WARY.decay, 0, 100);
    (realm.wary ??= {})[f.id] = w;
    const rname = realm.id;
    if (w0 < WARY.levyAt && w >= WARY.levyAt) ctx.emit('persecution', { event: 'turns' }, { realm: rname });
    // The faithful in the realm lose heart as the court turns: a yearly bleed that grows with wariness.
    if (w >= WARY.levyAt) scaleRealm(s, realm, f.id, 1 - (WARY.bleed * (w - WARY.levyAt)) / (100 - WARY.levyAt));
    // Step 1: a levy on the heretics.
    if (w >= WARY.levyAt) {
      const take = Math.min(s.coin, WARY.levy + (w - WARY.levyAt) / 12);
      if (take > 0) coinFlow(s, 'levy', -take);
      if (s.year % 4 === 0) ctx.emit('persecution', { event: 'levy', coin: Math.round(take) }, { realm: rname });
    }
    // Step 2: our houses are seized.
    if (w >= WARY.seizeAt && rng.chance(WARY.seizeChance)) {
      const mine = s.institutions.filter((i) => i.faithId === f.id && s.regions.find((r) => r.id === i.regionId)?.realmId === realm.id);
      if (mine.length) {
        const i = rng.pick(mine);
        s.institutions.splice(s.institutions.indexOf(i), 1);
        ctx.emit('persecution', { event: 'seized' }, { realm: rname, region: i.regionId });
      }
    }
    // Step 3: an edict against our leaders. The storm then passes.
    if (w >= WARY.edictAt) {
      realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + WARY.edictHeat, 0, 100);
      if (rng.chance(WARY.edictChance)) {
        const here = s.characters.filter((c) => c.faithId === f.id && c.status === 'free' && s.regions.find((r) => r.id === c.regionId)?.realmId === realm.id);
        const target = here.find((c) => c.id === f.leaderId) ?? (here.length ? rng.pick(here) : undefined);
        if (target) {
          arrest(ctx, target, realm, rng.int(1, 3));
          ctx.emit('persecution', { event: 'edict' }, { realm: rname, who: target.id });
        }
        scaleRealm(s, realm, f.id, 1 - WARY.edictBlow, WARY.fervorHit);
        w = clamp(w - WARY.stormRelief, 0, 100);
        realm.wary[f.id] = w;
      }
    }
    if (w0 >= WARY.levyAt && w < WARY.levyAt - 5) ctx.emit('persecution', { event: 'eases' }, { realm: rname });
  }
}

/** Thin out a faith's members in every town of a realm (people recanting or fleeing), and shake their fervor. */
function scaleRealm(s: GameState, realm: Realm, faithId: string, k: number, fervorHit = 0) {
  for (const n of s.nodes) {
    if (s.regions.find((r) => r.id === n.regionId)?.realmId !== realm.id) continue;
    const m = n.members[faithId];
    if (!m) continue;
    n.members[faithId] = m.map((x) => x * k);
    if (fervorHit && n.fervor[faithId] !== undefined) n.fervor[faithId] = clamp(n.fervor[faithId] - fervorHit, 0, 100);
  }
}
