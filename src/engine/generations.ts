// Generations (thin): standout converts become named characters; leaders
// die and are succeeded; dead rulers and church heads are replaced.

import { loyaltyOf, makeCharacter, nameGenFor, remember } from './characters';
import type { Ctx } from './ctx';
import {
  CLASSES,
  PERSONAS,
  activeMembers,
  charById,
  membersOf,
  nodeById,
  playerFaith,
  type Character,
  type ClassName,
  type Persona,
} from './state';

export const MAX_ACTIVE_CHARACTERS = 18;

export function newConvertsStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const faith = playerFaith(s);
  let active = membersOf(s, faith.id).length;
  for (const [nodeId, converts] of Object.entries(ctx.turn.converts)) {
    if (active >= MAX_ACTIVE_CHARACTERS) break;
    if (converts < 5) continue;
    if (!rng.chance(Math.min(0.3, converts / 1500))) continue;
    const node = nodeById(s, nodeId);
    const m = node.members[faith.id];
    const persona = rng.weighted(PERSONAS as unknown as Persona[], (p) => m[PERSONAS.indexOf(p)] * node.personaMix[PERSONAS.indexOf(p)])!;
    const cls = rng.weighted(CLASSES as unknown as ClassName[], (c) => node.classMix[CLASSES.indexOf(c)])!;
    const c = makeCharacter(s, rng, nameGenFor(s, rng), content, {
      regionId: node.regionId,
      nodeId: node.id,
      cls,
      persona,
      faithId: faith.id,
    });
    s.characters.push(c);
    active++;
    ctx.emit('newCharacter', {}, { who: c.id, where: node.id });
  }
}

function successionScore(c: Character): number {
  return c.stats.cha + c.stats.res + loyaltyOf(c) / 10 + c.rank * 3 + Math.min(10, c.yearsClose) / 2;
}

/** Returns false if the faith has no one left to lead it. */
export function successionStep(ctx: Ctx): boolean {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  const leader = charById(s, faith.leaderId);
  if (leader && leader.status !== 'dead' && leader.status !== 'departed') return true;
  const candidates = activeMembers(s, faith.id);
  if (candidates.length === 0) return false;
  const scored = candidates.map((c) => ({ c, score: successionScore(c) + rng.gauss() * 2 })).sort((a, b) => b.score - a.score);
  const heir = scored[0].c;
  faith.leaderId = heir.id;
  heir.rank = 3;
  heir.role = 'founder';
  faith.successions += 1;
  // Passed-over rivals remember.
  for (const { c } of scored.slice(1, 3))
    if (c.motives.includes('power') || c.motives.includes('status') || c.dark.narc >= 13)
      remember(c, { year: s.year, kind: 'slighted', about: heir.id, weight: 10 });
  ctx.emit('succession', { n: faith.successions }, { who: heir.id, ...(leader ? { prev: leader.id } : {}) });
  return true;
}

/** Rulers and church heads who die are replaced by an heir. */
export function replaceDeadPowers(ctx: Ctx) {
  const { s, rng, content } = ctx;
  for (const realm of s.realms) {
    const ruler = charById(s, realm.rulerId);
    if (ruler && ruler.status === 'dead') {
      const heir = makeCharacter(s, rng, nameGenFor(s, rng), content, {
        regionId: ruler.regionId,
        nodeId: ruler.nodeId,
        cls: ruler.cls,
        persona: rng.pick(['pragmatist', 'traditionalist', 'statusSeeker'] as const),
        faithId: ruler.faithId,
        age: rng.int(18, 40),
        idPrefix: 'r',
      });
      heir.title = ruler.title;
      heir.occupation = 'ruler';
      heir.rank = 3;
      heir.tags.push('ruler');
      s.characters.push(heir);
      realm.rulerId = heir.id;
      ctx.emit('succession', { n: 0, ruler: 1 }, { who: heir.id, prev: ruler.id, realm: realm.id });
    }
    const church = s.faiths.find((f) => f.id === realm.churchId)!;
    const head = charById(s, church.leaderId);
    if (head && head.status === 'dead') {
      const heir = makeCharacter(s, rng, nameGenFor(s, rng), content, {
        regionId: head.regionId,
        nodeId: head.nodeId,
        cls: 'elite',
        persona: 'traditionalist',
        faithId: church.id,
        age: rng.int(40, 65),
      });
      heir.title = head.title;
      heir.rank = 3;
      heir.tags.push('church-leader');
      s.characters.push(heir);
      church.leaderId = heir.id;
      ctx.emit('succession', { n: 0, church: 1 }, { who: heir.id, prev: head.id });
    }
  }
}
