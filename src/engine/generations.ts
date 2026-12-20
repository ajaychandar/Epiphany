// Generations (thin): standout converts become named characters; leaders
// die and are succeeded; dead rulers and church heads are replaced.

import { noteSuccession } from './victory';
import { loyaltyOf, makeCharacter, nameGenFor, remember } from './characters';
import { check, contest, statMod } from './dice';
import { breakaway } from './schism';
import { capturedHeirFaith } from './capture';
import type { Ctx } from './ctx';
import { charismaticDependence, cohesion } from './control';
import {
  CLASSES,
  PERSONAS,
  activeMembers,
  charById,
  clamp,
  membersOf,
  nodeById,
  playerFaith,
  type Character,
  type ClassName,
  type Persona,
  type Realm,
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

/** Claim to lead: charisma, resolve, loyalty to the faith, standing and years at the centre. */
export function claimOf(c: Character): number {
  return c.stats.cha + c.stats.res + loyaltyOf(c) / 5 + c.rank * 2 + Math.min(10, c.yearsClose) / 2;
}

const ambitious = (c: Character) => c.motives.includes('power') || c.motives.includes('status') || c.dark.narc >= 13;

/**
 * Succession when the leader is dead or gone. Candidates compete on charisma,
 * resolve and loyalty. The heir must win acceptance (a d20 check against how
 * crowded the field is); a close rival may contest; failure leaves the faith
 * leaderless for a year, bleeding members. Returns false if no one is left.
 */
export function successionStep(ctx: Ctx): boolean {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  const leader = charById(s, faith.leaderId);
  if (leader && leader.status !== 'dead' && leader.status !== 'departed') {
    s.counters.interregnum = 0;
    return true;
  }
  ctx.turn.succession = true;
  const candidates = activeMembers(s, faith.id);
  // An anointed heir carries some of the founder's charisma across the gap.
  const anointed = candidates.find((c) => c.id === faith.heirId);
  // Charismatic authority: the more the faith ran on one person, the harder anyone can replace them.
  const dependence = charismaticDependence(s, ctx.content, faith);
  // A disciplined movement falls in line behind the one the leader named: the chain of command holds (cohesion, below).
  const softened = anointed ? 1 - clamp(0.3 + anointed.stats.cha / 40, 0, 0.8) : 1;
  if (leader?.status === 'dead' && leader.deathYear === s.year) faith.strain = clamp(faith.strain + dependence * 15 * softened, 0, 100);
  if (candidates.length === 0) {
    // Imprisoned members may yet return; the faith survives leaderless for a while.
    if (membersOf(s, faith.id).length === 0) return false;
    faith.leaderId = null;
    return ++s.counters.interregnum < 3;
  }
  const field = candidates.map((c) => ({ c, claim: claimOf(c) + rng.gauss() * 2 + (c === anointed ? 8 : 0) })).sort((a, b) => b.claim - a.claim);
  const heir = field[0];
  const rivals = field.slice(1).filter((x) => x.claim >= heir.claim - 5);
  // Acceptance: the heir's standing against a divided field and a demoralised flock.
  // A disciplined movement splits into fewer factions: its rank and file do not contest.
  const coh = cohesion(s, ctx.content, faith);
  const acceptance = check(rng, statMod(heir.c.stats.cha) + statMod(heir.c.stats.res) + heir.c.rank + Math.round(loyaltyOf(heir.c) / 20), 10 + Math.round((rivals.length * 2) / coh) + s.counters.interregnum + Math.round(dependence * 3 * softened) - (heir.c === anointed ? 3 + Math.round((coh - 1) * 4) : 0));
  const prev = leader?.id ?? faith.leaderId ?? undefined;
  if (acceptance.band === 'failure') {
    faith.leaderId = null;
    s.counters.interregnum++;
    // Without a leader, the faithful drift away and fervor sags.
    for (const n of s.nodes) {
      const m = n.members[faith.id];
      if (!m) continue;
      n.members[faith.id] = m.map((x) => x * 0.9);
      if (n.fervor[faith.id]) n.fervor[faith.id] = Math.max(0, n.fervor[faith.id] - 8);
    }
    ctx.emit('interregnum', { years: s.counters.interregnum, candidates: field.length }, { who: heir.c.id, ...(prev ? { prev } : {}) });
    return s.counters.interregnum < 4 || candidates.length > 0;
  }
  let winner = heir;
  // A close, ambitious rival contests a shaky succession.
  const challenger = rivals.find((x) => ambitious(x.c));
  if (challenger && acceptance.band === 'partial') {
    const fight = contest(rng, statMod(challenger.c.stats.cha) + statMod(challenger.c.stats.cun) + Math.round(loyaltyOf(challenger.c) / 25), statMod(heir.c.stats.cha) + statMod(heir.c.stats.res) + Math.round(loyaltyOf(heir.c) / 25));
    const [w, l] = fight.margin >= 0 ? [challenger, heir] : [heir, challenger];
    winner = w;
    ctx.emit('contested', { result: fight.margin >= 0 ? 'challenger' : 'heir' }, { who: w.c.id, victim: l.c.id });
    // The loser walks out with their following if proud enough, or nurses the grudge.
    if (ambitious(l.c) && (l.c.dark.narc >= 12 || l.c.stats.cha >= 13) && rng.chance(0.5)) {
      winner.c.rank = 3; // so the schism leaves from a settled leadership
      faith.leaderId = winner.c.id;
      breakaway(ctx, l.c, faith, clamp(0.1 + statMod(l.c.stats.cha) * 0.04 + l.c.rank * 0.04, 0.05, 0.4), 'succession');
    } else remember(l.c, { year: s.year, kind: 'grudge', about: winner.c.id, weight: 20 });
  }
  const h = winner.c;
  faith.leaderId = h.id;
  h.rank = 3;
  h.role = 'founder';
  faith.successions += 1;
  const whole = noteSuccession(s, faith, s.counters.interregnum === 0 && winner === heir && (acceptance.band === 'success' || acceptance.band === 'triumph'));
  s.counters.interregnum = 0;
  for (const { c } of field.slice(1, 4)) if (c !== h && ambitious(c) && c.faithId === faith.id) remember(c, { year: s.year, kind: 'slighted', about: h.id, weight: 8 });
  // A clean handover to the anointed heir is not a shock to the flock.
  if (h === anointed && (acceptance.band === 'success' || acceptance.band === 'triumph')) ctx.turn.succession = false;
  faith.heirId = undefined;
  ctx.emit('succession', { n: faith.successions, band: acceptance.band, ...(h === anointed ? { anointed: 1 } : {}), ...(faith.isPlayer ? { whole: whole ? 1 : 0 } : {}) }, { who: h.id, ...(prev ? { prev } : {}) });
  return true;
}

/** Put a new ruler on a realm's throne after `prev`, of the given faith. A new court must be won anew. */
export function crown(ctx: Ctx, realm: Realm, prev: Character, faithId: string, who?: Character): Character {
  const { s, rng, content } = ctx;
  const heir =
    who ??
    makeCharacter(s, rng, nameGenFor(s, rng), content, {
      regionId: prev.regionId,
      nodeId: prev.nodeId,
      cls: prev.cls,
      persona: rng.pick(['pragmatist', 'traditionalist', 'statusSeeker'] as const),
      faithId,
      age: rng.int(18, 40),
      idPrefix: 'r',
    });
  heir.title = prev.title;
  heir.occupation = 'ruler';
  if (!who) {
    heir.rank = 3;
    s.characters.push(heir);
  }
  if (!heir.tags.includes('ruler')) heir.tags.push('ruler');
  prev.tags = prev.tags.filter((t) => t !== 'ruler');
  realm.rulerId = heir.id;
  for (const fid of Object.keys(realm.favour)) realm.favour[fid] *= 0.5;
  for (const f of s.faiths) if (f.patronYears) f.patronYears[realm.id] = 0;
  return heir;
}

/** Rulers and church heads who die are replaced by an heir. */
export function replaceDeadPowers(ctx: Ctx) {
  const { s, rng, content } = ctx;
  for (const realm of s.realms) {
    const ruler = charById(s, realm.rulerId);
    if (ruler && ruler.status === 'dead') {
      // A faith that holds the court can see one of its own crowned.
      const heirFaith = capturedHeirFaith(ctx, realm) ?? (ruler.faithId === playerFaith(s).id ? realm.churchId : ruler.faithId);
      const heir = crown(ctx, realm, ruler, heirFaith);
      ctx.emit('succession', { n: 0, ruler: 1 }, { who: heir.id, prev: ruler.id, realm: realm.id });
      if (heir.faithId === playerFaith(s).id) ctx.emit('capture', { event: 'heir' }, { who: heir.id, realm: realm.id });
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
