// Households: belonging, marriage and children (design doc: births and marriages).
//
// Three layers.
//  1. Belonging is a need like hunger: towns full of young people with no
//     partner or kin (the quarters of cities, above all) yearn for a circle
//     that will have them. A faith meets it through its fellowship: shared
//     meals, confession circles, a meeting house, a festival. Churches offer
//     parish life; a faith that tells people to leave the world behind offers
//     less. It feeds appeal like any other need.
//  2. Named members marry, mostly within the faith, sometimes out. A spouse of
//     another faith pulls at the member's belief unless they convert. Couples
//     have children, who come of age as members of the faith or are lost to
//     the church, by how devout their parents were.
//  3. Generations turn over: each year a slice of every flock is replaced by
//     newborns who keep the faith with a chance that rises with fervor and
//     schooling; the rest drift to the established church.
// Randomness here uses its own derived streams so existing worlds stay as tuned.

import { tractForce } from './tracts';
import { loyaltyOf, makeCharacter, nameGenFor, remember } from './characters';
import type { Ctx } from './ctx';
import { decreeOn } from './rites';
import { Rng } from './rng';
import {
  activeMembers,
  charById,
  clamp,
  coinFlow,
  playerFaith,
  type Character,
  type Family,
  type Faith,
  type GameState,
  type NetNode,
  type Region,
} from './state';

export const HOUSE = {
  marryMin: 18,
  marryMax: 48,
  marryChance: 0.07,
  /** Of the marriages, how many are to someone within the faith (when one is to hand). */
  within: 0.65,
  convertBase: 0.3,
  /** Yearly pull on a member whose spouse follows another faith. */
  mixedPull: 0.5,
  birthChance: 0.2,
  maxKids: 4,
  womanLimit: 41,
  comingOfAge: 16,
  /** Share of each flock replaced by newborns each year. */
  turnover: 0.012,
  /** Chance a newborn keeps the faith: base + fervor/scale + schooling. */
  keepBase: 0.45,
  keepFervor: 130,
  keepSchool: 0.08,
  festivalCost: 12,
  festivalYears: 3,
  festivalBoost: 0.3,
};

const hash = (str: string) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/** How acutely people in a node feel the want of a circle, 0..1. Cities and the young and unmoored feel it most. */
export function belongingOf(node: NetNode): number {
  const base = node.kind === 'quarter' ? 0.55 : node.kind === 'town' ? 0.45 : node.kind === 'estate' ? 0.3 : 0.2;
  return clamp(base + hash(node.id) * 0.3 + (node.needs.hunger + node.needs.insecurity) * 0.1, 0, 1);
}

/** What a faith offers a town toward belonging, 0..1. */
export function fellowship(s: GameState, faith: Faith, regionId: string): number {
  if (faith.kind === 'church') return 0.35;
  const p = new Set(faith.practices);
  let v = 0.1;
  if (p.has('sharedMeals')) v += 0.22;
  if (p.has('confession')) v += 0.15;
  if (p.has('vigil')) v += 0.1;
  if (p.has('initiation')) v += 0.08;
  if (p.has('severTies')) v -= 0.25;
  if (p.has('meditation')) v -= 0.03;
  for (const i of s.institutions) if (i.faithId === faith.id && i.regionId === regionId && i.stability > 0) v += i.type === 'meetingHouse' ? 0.22 : i.type === 'temple' ? 0.1 : i.type === 'school' ? 0.06 : 0.03;
  v += Math.max(0, faith.doctrine.ethics) * 0.012 + Math.max(0, -faith.doctrine.exclusivity) * 0.005;
  if ((faith.festivals?.[regionId] ?? -1) >= s.year) v += HOUSE.festivalBoost;
  return clamp(v, 0, 1);
}

// ---------------------------------------------------------------- the festival action

export function festivalError(s: GameState, f: Faith, regionId: string): string | null {
  const r = s.regions.find((x) => x.id === regionId);
  if (!r) return 'No such place.';
  if (!s.nodes.some((n) => n.regionId === regionId && (n.members[f.id] ?? []).some((x) => x > 0))) return 'We have no one there to gather.';
  if ((f.festivals?.[regionId] ?? -1) >= s.year) return 'A festival is already under way there.';
  if (s.coin < HOUSE.festivalCost) return `A feast and its matchmaking cost ${HOUSE.festivalCost} coin.`;
  return null;
}

/** A gathering and feast where families and the unattached meet: belonging is met for a few years, and members pair off. */
export function festival(ctx: Ctx, regionId: string) {
  const { s } = ctx;
  const f = playerFaith(s);
  coinFlow(s, 'court', -HOUSE.festivalCost);
  (f.festivals ??= {})[regionId] = s.year + HOUSE.festivalYears;
  const r = s.regions.find((x) => x.id === regionId)!;
  for (const n of s.nodes) if (n.regionId === regionId && n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] + 3, 0, 100);
  // Matchmaking: members of the region are likelier to find a match this year.
  const rng = Rng.derive(s.seed, `festival:${s.year}:${regionId}`);
  let wed = 0;
  const single = activeMembers(s, f.id).filter((c) => c.regionId === regionId && eligible(s, c));
  for (let i = single.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [single[i], single[j]] = [single[j], single[i]];
  }
  for (let i = 0; i + 1 < single.length && wed < 2; i += 2) {
    marry(ctx, single[i], single[i + 1]);
    wed++;
  }
  ctx.emit('household', { event: 'festival', wed }, { region: r.id });
}

// ---------------------------------------------------------------- marriage and children

export const families = (s: GameState): Family[] => (s.families ??= []);

function eligible(s: GameState, c: Character): boolean {
  const early = c.faithId === s.playerFaithId && decreeOn(playerFaith(s), 'earlyMarriage');
  return c.status === 'free' && !c.spouseId && c.age >= (early ? 15 : HOUSE.marryMin) && c.age <= HOUSE.marryMax && !c.tags.includes('ruler') && !c.tags.includes('church-leader') && !c.agentOf;
}

export function marry(ctx: Ctx, a: Character, b: Character) {
  const { s } = ctx;
  a.spouseId = b.id;
  b.spouseId = a.id;
  if (!a.kin.includes(b.id)) a.kin.push(b.id);
  if (!b.kin.includes(a.id)) b.kin.push(a.id);
  families(s).push({ a: a.id, b: b.id, since: s.year, kids: [] });
  const f = playerFaith(s);
  for (const c of [a, b]) if (c.faithId === f.id) c.loyalty.bonds += 4;
  if (a.faithId === f.id || b.faithId === f.id || a.id === f.leaderId || b.id === f.leaderId)
    ctx.emit('household', { event: a.faithId === b.faithId ? 'wed' : 'wedOut' }, { who: a.id, by: b.id, region: a.regionId });
}

function marriages(ctx: Ctx, rng: Rng) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const ours = activeMembers(s, f.id).filter((c) => eligible(s, c));
  for (const c of ours) {
    if (c.spouseId || !rng.chance(HOUSE.marryChance * (1 + (f.tractAim === 'marriage' ? tractForce(f) * 0.6 : 0)) * (c.age < 30 ? 1.3 : 0.8) * (decreeOn(f, 'earlyMarriage') ? 1.6 : 1) * (decreeOn(f, 'arranged') ? 1.2 : 1))) continue;
    const mates = ours.filter((o) => o.id !== c.id && !o.spouseId && o.regionId === c.regionId && !c.kin.includes(o.id) && Math.abs(o.age - c.age) <= 14);
    if (mates.length && rng.chance(decreeOn(f, 'arranged') || decreeOn(f, 'faithOnly') ? 0.97 : HOUSE.within)) {
      marry(ctx, c, rng.pick(mates));
      continue;
    }
    if (decreeOn(f, 'faithOnly') && !mates.length && rng.chance(0.6)) continue; // no partner to be had within the faith, and none allowed outside
    // Outside the faith: someone of the town, of the church's flock.
    const realm = s.realms.find((r) => r.id === s.regions.find((x) => x.id === c.regionId)!.realmId)!;
    const spouse = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: c.regionId, nodeId: c.nodeId, cls: c.cls, persona: rng.pick(['pragmatist', 'traditionalist', 'seeker', 'struggler'] as const), faithId: realm.churchId, age: clamp(c.age + rng.int(-6, 6), 18, 46) });
    s.characters.push(spouse);
    const win = decreeOn(f, 'faithOnly') ? 0.9 : clamp(HOUSE.convertBase + c.loyalty.belief / 40 + (c.rank >= 2 ? 0.1 : 0), 0.05, 0.85);
    const converts = rng.chance(win);
    if (!converts && decreeOn(f, 'faithOnly')) {
      s.characters.pop(); // the match is called off: they would not convert
      continue;
    }
    if (converts) {
      spouse.faithId = f.id;
      spouse.joinedYear = s.year;
      c.loyalty.belief += 1;
    } else c.loyalty.belief -= 2;
    marry(ctx, c, spouse);
  }
}

function couples(ctx: Ctx, rng: Rng) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  for (const fam of families(s)) {
    const a = charById(s, fam.a);
    const b = charById(s, fam.b);
    if (!a || !b) continue;
    const dead = (c: Character) => c.status === 'dead' || c.status === 'departed';
    if (dead(a) || dead(b)) {
      for (const [x, y] of [[a, b], [b, a]] as const) if (!dead(x) && x.spouseId === y.id) {
        x.spouseId = undefined;
        remember(x, { year: s.year, kind: 'grief', about: y.id, weight: 6 });
      }
      continue;
    }
    // A spouse of another faith tugs at a member's belief; a shared faith holds them.
    for (const [x, y] of [[a, b], [b, a]] as const)
      if (x.faithId === f.id && y.faithId !== f.id) x.loyalty.belief -= HOUSE.mixedPull * 0.1;
    // Decrees weigh on the young.
    for (const x of [a, b]) if (x.faithId === f.id) {
      if (x.age < 22 && decreeOn(f, 'earlyMarriage')) x.loyalty.belief -= 0.15;
      if (x.age < 30 && decreeOn(f, 'arranged')) x.loyalty.belief += 0.1 - (x.persona === 'skeptic' ? 0.4 : 0);
    }
    // Children.
    const young = Math.min(a.age, b.age);
    if (fam.kids.length < HOUSE.maxKids && young <= HOUSE.womanLimit && (a.status === 'free' || b.status === 'free') && rng.chance(HOUSE.birthChance * (1 + (f.tractAim === 'children' ? tractForce(f) * 0.5 : 0)) * (1 - fam.kids.length * 0.2) * (decreeOn(f, 'earlyMarriage') ? 1.25 : 1))) {
      fam.kids.push(s.year);
      if (a.faithId === f.id || b.faithId === f.id) ctx.emit('household', { event: a.id === f.leaderId || b.id === f.leaderId ? 'birthLeader' : 'birth' }, { who: a.id, by: b.id, region: a.regionId });
    }
    // Coming of age.
    for (const born of [...fam.kids]) {
      if (s.year - born < HOUSE.comingOfAge) continue;
      fam.kids.splice(fam.kids.indexOf(born), 1);
      (fam.grown ??= []).push(born);
      const parents = [a, b];
      const believers = parents.filter((p) => p.faithId === f.id);
      if (!believers.length) continue;
      const belief = believers.reduce((t, p) => t + loyaltyOf(p), 0) / believers.length;
      const node = s.nodes.find((n) => n.id === a.nodeId);
      const fv = node?.fervor[f.id] ?? 40;
      const school = s.institutions.some((i) => i.faithId === f.id && i.regionId === a.regionId && i.type === 'school' && i.stability > 0) ? HOUSE.keepSchool : 0;
      const keep = clamp(HOUSE.keepBase + belief / 60 + fv / 250 + school + (decreeOn(f, 'dedication') ? 0.07 : 0) + (f.tractAim === 'children' ? tractForce(f) * 0.06 : 0), 0.1, 0.95);
      const realm = s.realms.find((r) => r.id === s.regions.find((x) => x.id === a.regionId)!.realmId)!;
      const stays = rng.chance(keep);
      const child = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: a.regionId, nodeId: a.nodeId, cls: a.cls, persona: a.persona, faithId: stays ? f.id : realm.churchId, age: HOUSE.comingOfAge });
      child.kin = [a.id, b.id];
      child.joinedYear = s.year;
      child.parents = [a.id, b.id];
      s.characters.push(child);
      for (const p of parents) p.kin.push(child.id);
      if (stays) child.loyalty.bonds += 3;
      ctx.emit('household', { event: stays ? 'grown' : 'grownAway' }, { who: child.id, by: a.id, region: a.regionId });
    }
  }
}

/** Each year a slice of every flock is replaced by newborns; fervor and schooling decide how many keep the faith. */
function generations(s: GameState, f: Faith) {
  for (const n of s.nodes) {
    const m = n.members[f.id];
    if (!m) continue;
    const fv = n.fervor[f.id] ?? 0;
    const school = s.institutions.some((i) => i.faithId === f.id && i.regionId === n.regionId && i.type === 'school' && i.stability > 0) ? HOUSE.keepSchool : 0;
    const keep = clamp(HOUSE.keepBase + fv / HOUSE.keepFervor + school + (f.isPlayer && decreeOn(f, 'dedication') ? 0.07 : 0), 0.3, 0.97);
    const lose = HOUSE.turnover * (1 - keep);
    for (let i = 0; i < m.length; i++) m[i] *= 1 - lose;
  }
}

export function householdsStep(ctx: Ctx) {
  const { s } = ctx;
  const rng = Rng.derive(s.seed, `households:${s.year}`);
  marriages(ctx, rng);
  couples(ctx, rng);
  for (const x of s.faiths) if (x.kind === 'movement') generations(s, x);
}

// ---------------------------------------------------------------- for the ledger

export function spouseNote(s: GameState, c: Character): string | null {
  const sp = charById(s, c.spouseId);
  if (!sp) return null;
  const pf = playerFaith(s);
  const fam = families(s).find((x) => x.a === c.id || x.b === c.id);
  const kids = (fam?.kids.length ?? 0) + (fam?.grown?.length ?? 0);
  return `married to ${sp.name}${sp.faithId === pf.id ? '' : ' (not of the faith)'}${kids ? `, ${kids} child${kids === 1 ? '' : 'ren'}` : ''}`;
}

export function belongingRows(s: GameState, f: Faith, region: Region) {
  const nodes = s.nodes.filter((n) => n.regionId === region.id);
  const pop = nodes.reduce((a, n) => a + n.pop, 0) || 1;
  const need = nodes.reduce((a, n) => a + belongingOf(n) * n.pop, 0) / pop;
  return { need, offer: fellowship(s, f, region.id) };
}
