// Rival powers (core loop step 7). Churches and rulers decide with the utility
// AI in src/ai/utility.ts; this module carries out what the ruler's stance
// means: taxes, investigations, arrests, purges and patronage. Heat follows the
// stance (40 investigate, 70 crackdown, 90 purge are now its usual levels,
// not triggers).

import { remember } from './characters';
import { churchAiStep, rulerAiStep } from '../ai/utility';
import type { Ctx } from './ctx';
import { controlProfile } from './control';
import { contest, statMod } from './dice';
import {
  activeMembers,
  charById,
  clamp,
  nodeById,
  nodeFollowers,
  playerFaith,
  realmOfNode,
  rel,
  type Character,
  type GameState,
  type Realm,
  coinFlow,
} from './state';

export const HEAT = { investigate: 40, crackdown: 70, purge: 90 };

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

/** Rival powers (core loop step 7): churches move, rulers choose a stance, and the stance acts. */
export function actorsStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  churchAiStep(ctx);
  rulerAiStep(ctx);
  for (const realm of s.realms) {
    const r = rel(realm, faith.id);
    const ruler = charById(s, realm.rulerId);
    const rulerCun = ruler && ruler.status !== 'dead' ? ruler.stats.cun : 10;
    const cruelty = ruler ? clamp((ruler.dark.ruth - 10) / 20, -0.3, 0.5) : 0;
    const members = membersInRealm(s, realm, faith.id);
    const { followers, pop } = realmFollowersPop(s, realm, faith.id);
    const share = followers / Math.max(1, pop);

    switch (r.stance) {
      case 'tax': {
        const levy = -coinFlow(s, 'levy', -Math.round(2 + share * 400 + s.coin * 0.04)); // a rich faith is taxed harder
        if (levy > 0 && rng.chance(0.25)) ctx.emit('policy', { stance: 'taxPaid', amount: levy }, { realm: realm.id });
        break;
      }
      case 'sponsor': {
        realm.favour[faith.id] = clamp((realm.favour[faith.id] ?? 0) + 6, 0, 100);
        coinFlow(s, 'sponsor', 4);
        r.churchGrudge += 5; // the church resents a rival at court
        break;
      }
      default:
        break;
    }
    const intensity = r.stance === 'watch' ? 0.5 : r.stance === 'crackdown' ? 0.8 : r.stance === 'purge' ? 1 : 0;
    if (!intensity || members.length === 0) continue;
    // Investigate: identify members. Cunning against Cunning.
    for (const c of members) {
      if (c.tags.includes('identified')) continue;
      const exposed = c.rank * 0.15 + (c.role === 'preacher' || c.role === 'founder' ? 0.3 : 0);
      if (!rng.chance(intensity * (0.2 + exposed))) continue;
      if (contest(rng, statMod(rulerCun), statMod(c.stats.cun)).margin >= 0) {
        c.tags.push('identified');
        ctx.emit('investigate', {}, { who: c.id, realm: realm.id });
      }
    }
    // Crackdown and purge: arrests.
    if (r.stance === 'crackdown' || r.stance === 'purge') {
      for (const c of members) {
        if (c.status !== 'free') continue;
        const known = c.tags.includes('identified') || c.tags.includes('wanted');
        let p = (r.stance === 'purge' ? 0.55 : 0.3) * (known ? 1 : r.stance === 'purge' ? 0.25 : 0.12) * (1 + cruelty);
        if (c.memory.some((m) => m.kind === 'protected' && s.year - m.year < 3)) p *= 0.5;
        // Disciplined cells: members do not talk, and the watchful leadership moves people in time.
        p *= 1 - controlProfile(s, ctx.content, playerFaith(s)).surveillance * 0.6;
        if (rng.chance(p)) arrest(ctx, c, realm, rng.int(2, 5));
      }
    }
    // Purge: executions and flight.
    if (r.stance === 'purge') {
      for (const g of s.regions)
        if (g.realmId === realm.id)
          for (const id of g.nodeIds) {
            const n = nodeById(s, id);
            for (const f of s.faiths) if (f.kind === 'movement' && n.members[f.id] && rel(realm, f.id).stance === 'purge') {
              // Members with nowhere else to go hold on through a purge.
              const keep = 1 - 0.06 * (1 - controlProfile(s, ctx.content, f).exitCost * 0.7);
              n.members[f.id] = n.members[f.id].map((x) => x * keep);
            }
          }
      for (const c of s.characters) {
        if (c.faithId !== faith.id || c.status !== 'imprisoned') continue;
        if (realmOfNode(s, nodeById(s, c.nodeId)).id !== realm.id) continue;
        if (rng.chance(0.3 * (1 + cruelty))) {
          martyr(ctx, c);
          r.martyrs += 1;
        }
      }
    }
  }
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

