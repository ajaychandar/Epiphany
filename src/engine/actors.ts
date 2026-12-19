// Rival actors (core loop step 7), thin version.
// Heat moves in proportion to how visible the faith is and how tolerant the
// ruler is. The 40/70/90 reactions are temporary scaffolding: their
// strength scales with Heat inside each band. The utility AI in src/ai will
// replace the hard-coded responses.

import { remember } from './characters';
import { loadContent } from './content';
import { regionEffects } from './institutions';
import type { Ctx } from './ctx';
import { contest, statMod } from './dice';
import { publicness } from './growth';
import {
  activeMembers,
  charById,
  clamp,
  nodeById,
  nodeFollowers,
  playerFaith,
  realmOfNode,
  type Character,
  type GameState,
  type Realm,
} from './state';

export const HEAT = { investigate: 40, crackdown: 70, purge: 90, response: 0.25 };

export function realmFollowersPop(s: GameState, realm: Realm, faithId: string): { followers: number; pop: number } {
  let f = 0;
  let p = 0;
  for (const r of s.regions)
    if (r.realmId === realm.id)
      for (const id of r.nodeIds) {
        const n = nodeById(s, id);
        f += nodeFollowers(n, faithId);
        p += n.pop;
      }
  return { followers: f, pop: p };
}

function membersInRealm(s: GameState, realm: Realm, faithId: string): Character[] {
  return activeMembers(s, faithId).filter((c) => realmOfNode(s, nodeById(s, c.nodeId)).id === realm.id);
}

export function heatTarget(s: GameState, realm: Realm, faithId: string): number {
  const faith = s.faiths.find((f) => f.id === faithId)!;
  const { followers, pop } = realmFollowersPop(s, realm, faithId);
  const lowProfile = (realm.lowProfileUntil[faithId] ?? -1) >= s.year;
  const visiblePct = ((100 * followers) / Math.max(1, pop)) * (lowProfile ? 0.5 : 1);
  const threat = 100 * (1 - Math.exp((-visiblePct * publicness(faith)) / 4.5)) * (1.4 - realm.tolerance);
  // Persecuting a large minority is costly (unrest, lost taxes): past ~8% of the realm the
  // ruler's appetite falls, unless the ruler is cruel. Scaffolding for the utility AI.
  const ruler = charById(s, realm.rulerId);
  const cruelty = ruler ? clamp((ruler.dark.ruth - 10) / 10, -0.5, 1) : 0;
  const t = clamp((visiblePct - 8) / 22, 0, 1);
  const cost = t * t * (3 - 2 * t) * clamp(0.7 - cruelty * 0.4, 0.2, 0.9);
  let target = threat * (1 - cost);
  // The church presses the ruler in proportion to its leader's cunning and the threat.
  const church = s.faiths.find((f) => f.id === realm.churchId);
  const priest = charById(s, church?.leaderId);
  if (priest && priest.status === 'free') target += (priest.stats.cun / 20) * 15 * clamp(visiblePct, 0, 1);
  // Rulers see institutions as a threat.
  for (const r of s.regions) if (r.realmId === realm.id) target += regionEffects(s, loadContent(), r.id, faithId).heat;
  return clamp(target, 0, 100);
}

export function actorsStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  // Heat toward AI movements (they face the same rulers; reactions stay off-screen for now).
  for (const f of s.faiths)
    if (f.kind === 'movement' && !f.isPlayer)
      for (const realm of s.realms) {
        const b = realm.heat[f.id] ?? 0;
        realm.heat[f.id] = clamp(b + (heatTarget(s, realm, f.id) - b) * HEAT.response, 0, 100);
      }
  for (const realm of s.realms) {
    const before = realm.heat[faith.id] ?? 0;
    const target = heatTarget(s, realm, faith.id);
    const heat = clamp(before + (target - before) * HEAT.response, 0, 100);
    realm.heat[faith.id] = heat;
    for (const t of [HEAT.investigate, HEAT.crackdown, HEAT.purge])
      if (before < t && heat >= t) ctx.emit('heat', { level: t, heat: Math.round(heat) }, { realm: realm.id });

    const ruler = charById(s, realm.rulerId);
    const rulerCun = ruler && ruler.status !== 'dead' ? ruler.stats.cun : 10;
    const cruelty = ruler ? (ruler.dark.ruth - 10) / 20 : 0;
    const members = membersInRealm(s, realm, faith.id);
    if (members.length === 0 && heat < HEAT.investigate) continue;

    // Investigate: identify members. Cunning against Cunning.
    if (heat >= HEAT.investigate) {
      const intensity = (heat - 30) / 70;
      for (const c of members) {
        if (c.tags.includes('identified')) continue;
        const exposed = c.rank * 0.15 + (c.role === 'preacher' || c.role === 'founder' ? 0.3 : 0);
        if (!rng.chance(intensity * (0.2 + exposed))) continue;
        if (contest(rng, statMod(rulerCun), statMod(c.stats.cun)).margin >= 0) {
          c.tags.push('identified');
          ctx.emit('investigate', {}, { who: c.id, realm: realm.id });
        }
      }
    }
    // Crackdown: arrests.
    if (heat >= HEAT.crackdown) {
      for (const c of members) {
        if (c.status !== 'free') continue;
        const known = c.tags.includes('identified') || c.tags.includes('wanted');
        let p = ((heat - 60) / 80) * (known ? 1 : 0.15) * (1 + cruelty);
        if (c.memory.some((m) => m.kind === 'protected' && s.year - m.year < 3)) p *= 0.5;
        if (!rng.chance(p)) continue;
        arrest(ctx, c, realm, rng.int(2, 5));
      }
    }
    // Purge: executions and flight.
    if (heat >= HEAT.purge) {
      const severity = (heat - 85) / 15;
      for (const r of s.regions)
        if (r.realmId === realm.id)
          for (const id of r.nodeIds) {
            const n = nodeById(s, id);
            const m = n.members[faith.id];
            if (m) n.members[faith.id] = m.map((x) => x * (1 - 0.06 * severity));
          }
      for (const c of s.characters) {
        if (c.faithId !== faith.id || c.status !== 'imprisoned') continue;
        if (realmOfNode(s, nodeById(s, c.nodeId)).id !== realm.id) continue;
        if (rng.chance(0.25 * severity * (1 + cruelty))) martyr(ctx, c);
      }
    }
  }
  churchBribes(ctx);
}

export function arrest(ctx: Ctx, c: Character, realm: Realm, years: number) {
  const { s } = ctx;
  c.status = 'imprisoned';
  c.imprisonedUntil = s.year + years;
  remember(c, { year: s.year, kind: 'persecuted', weight: 6 });
  ctx.turn.arrested.push(c.id);
  ctx.emit('arrest', { years }, { who: c.id, realm: realm.id });
}

export function martyr(ctx: Ctx, c: Character) {
  const { s } = ctx;
  c.status = 'dead';
  c.deathYear = s.year;
  const faith = playerFaith(s);
  // Martyrdom raises fervor where they lived and among those who knew them.
  const node = nodeById(s, c.nodeId);
  for (const r of s.regions)
    if (r.id === node.regionId)
      for (const id of r.nodeIds) {
        const n = nodeById(s, id);
        if (n.fervor[faith.id]) n.fervor[faith.id] = clamp(n.fervor[faith.id] + 12, 0, 100);
      }
  for (const o of activeMembers(s, faith.id)) {
    remember(o, { year: s.year, kind: 'grief', about: c.id, weight: o.kin.includes(c.id) ? 15 : 4 });
    o.loyalty.belief += o.stats.dev >= 12 ? 4 : 0;
  }
  ctx.emit('martyr', { age: c.age }, { who: c.id });
}

/** The church leader quietly courts the most corruptible member they know of. */
function churchBribes(ctx: Ctx) {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  for (const realm of s.realms) {
    const heat = realm.heat[faith.id] ?? 0;
    if (heat < 30) continue;
    const church = s.faiths.find((f) => f.id === realm.churchId);
    const priest = charById(s, church?.leaderId);
    if (!priest || priest.status !== 'free') continue;
    const targets = membersInRealm(s, realm, faith.id).filter((c) => c.id !== faith.leaderId && (c.rank >= 1 || c.tags.includes('identified')));
    // Priests read people: weight by greed, ambition and weak belief.
    const t = rng.weighted(targets, (c) =>
      Math.max(0.1, c.dark.mach / 10 + (c.motives.includes('wealth') || c.motives.includes('status') ? 1 : 0) - c.stats.dev / 20),
    );
    if (!t || !rng.chance(0.3 + (heat - 30) / 140)) continue;
    const size = 8 + statMod(priest.stats.cun) * 2 + (heat - 30) / 5;
    t.loyalty.offers += size;
    ctx.emit('bribe', { size: Math.round(size) }, { who: t.id, by: priest.id });
  }
}

