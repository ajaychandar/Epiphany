// Characters: generation, loyalty, betrayal, aging and death, trait reveal.
// Nobody is scripted as traitor or saint; behaviour comes from traits meeting
// circumstances, and what happens is remembered.

import { noteSuccession } from './victory';
import type { CastSpec, Content } from './content';
import type { Ctx } from './ctx';
import { contest, statMod } from './dice';
import { NameGen } from './names';
import { appealOfDoctrine } from './personas';
import { breakaway } from './schism';
import { localDoctrine } from './variants';
import type { Rng } from './rng';
import {
  DARK,
  MOTIVES,
  STATS,
  activeMembers,
  charById,
  clamp,
  followers,
  heatOf,
  nodeById,
  playerFaith,
  realmOfNode,
  regionById,
  type Character,
  type ClassName,
  type DarkName,
  type GameState,
  type LoyaltyParts,
  type Memory,
  type Motive,
  type NetNode,
  type Persona,
  type StatName,
  type Stats,
  coinFlow,
  drift,
} from './state';

// ---------------------------------------------------------------- generation

const PERSONA_STAT_TILT: Record<Persona, Partial<Stats>> = {
  seeker: { dev: 2, int: 1 },
  struggler: { res: 2, emp: 1, int: -1 },
  skeptic: { int: 3, dev: -3, cun: 1 },
  traditionalist: { dev: 2, res: 1, cha: -1 },
  statusSeeker: { cha: 2, cun: 2, dev: -2 },
  zealot: { dev: 4, res: 2, emp: -2 },
  pragmatist: { cun: 2, dev: -2, int: 1 },
};
const CLASS_STAT_TILT: Record<ClassName, Partial<Stats>> = {
  destitute: { hea: -2, res: 1, int: -1 },
  poor: { hea: -1, res: 1 },
  middling: {},
  wealthy: { int: 1, cha: 1, hea: 1 },
  elite: { int: 2, cha: 1, cun: 1, hea: 1 },
};
const PERSONA_DARK_TILT: Record<Persona, Partial<Record<DarkName, number>>> = {
  seeker: {},
  struggler: { mach: -1 },
  skeptic: { mach: 1 },
  traditionalist: { ruth: 1 },
  statusSeeker: { mach: 3, narc: 3 },
  zealot: { ruth: 3, narc: 1 },
  pragmatist: { mach: 2 },
};
const MOTIVE_WEIGHTS: Record<Persona, Partial<Record<Motive, number>>> = {
  seeker: { belief: 3, belonging: 2, status: 1 },
  struggler: { family: 3, belonging: 3, wealth: 1 },
  skeptic: { status: 2, belief: 1, power: 1, wealth: 1 },
  traditionalist: { family: 3, belief: 2, order: 2 },
  statusSeeker: { status: 3, wealth: 2, power: 2 },
  zealot: { belief: 4, power: 1, revenge: 1 },
  pragmatist: { wealth: 2, family: 2, power: 1, status: 1 },
};

export interface MakeOpts {
  regionId: string;
  nodeId: string;
  cls: ClassName;
  persona: Persona;
  faithId: string;
  age?: number;
  idPrefix?: string;
}

export function makeCharacter(s: GameState, rng: Rng, names: NameGen, content: Content, o: MakeOpts): Character {
  const region = regionById(s, o.regionId);
  const realm = s.realms.find((r) => r.id === region.realmId)!;
  const style = content.names[realm.namingStyle];
  const stats = {} as Stats;
  for (const k of STATS) {
    const v = 10 + rng.gauss() * 3 + (PERSONA_STAT_TILT[o.persona][k] ?? 0) + (CLASS_STAT_TILT[o.cls][k] ?? 0);
    stats[k] = clamp(Math.round(v), 3, 19);
  }
  const dark = {} as Character['dark'];
  for (const k of DARK) dark[k] = clamp(Math.round(8 + rng.gauss() * 3.5 + (PERSONA_DARK_TILT[o.persona][k] ?? 0)), 1, 19);
  const motives: Motive[] = [];
  const mw = MOTIVE_WEIGHTS[o.persona];
  while (motives.length < 3) {
    const m = rng.weighted(MOTIVES as unknown as Motive[], (x) => (motives.includes(x) ? 0 : (mw[x] ?? 0.3)))!;
    motives.push(m);
  }
  const occ = rng.pick(content.occupations[o.cls]);
  const c: Character = {
    id: `${o.idPrefix ?? 'c'}${s.counters.nextId++}`,
    name: names.person(style),
    title: occ,
    age: o.age ?? rng.int(18, 50),
    status: 'free',
    regionId: o.regionId,
    nodeId: o.nodeId,
    cls: o.cls,
    occupation: occ,
    persona: o.persona,
    stats,
    dark,
    vis: { mach: 0, narc: 0, ruth: 0 },
    motives,
    faithId: o.faithId,
    role: null,
    rank: 0,
    loyalty: { belief: 0, gratitude: 5, incentives: 0, bonds: 5, grievances: 0, offers: 0 },
    kin: [],
    memory: [],
    yearsClose: 0,
    joinedYear: s.year,
    tags: [],
  };
  return c;
}

export function castCharacter(spec: CastSpec, node: NetNode, faithId: string, year: number): Character {
  return {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    age: spec.age,
    status: 'free',
    regionId: spec.region,
    nodeId: node.id,
    cls: spec.cls,
    occupation: spec.occupation,
    persona: spec.persona,
    stats: { ...spec.stats },
    dark: { ...spec.dark },
    vis: { mach: 0, narc: 0, ruth: 0 },
    motives: [...spec.motives],
    faithId,
    role: spec.role,
    rank: spec.rank,
    loyalty: { belief: 0, gratitude: spec.rank >= 1 ? 15 : 8, incentives: 0, bonds: 5, grievances: 0, offers: 0 },
    kin: [...(spec.kin ?? [])],
    memory: [],
    yearsClose: spec.rank >= 1 ? 1 : 0,
    joinedYear: year,
    tags: [...spec.tags],
  };
}

/** A NameGen that knows every name already in use. */
export function nameGenFor(s: GameState, rng: Rng): NameGen {
  const g = new NameGen(rng);
  for (const c of s.characters) g.reserve(c.name);
  return g;
}

// ---------------------------------------------------------------- loyalty

/** How far a character's drive for power and standing exceeds the rank they hold. */
export function ambitionGap(c: Character): number {
  const drive =
    (c.motives.includes('power') ? 10 : 0) +
    (c.motives.includes('status') ? 5 : 0) +
    (c.dark.narc - 10) * 1.0 +
    (c.dark.mach - 10) * 0.5;
  return Math.max(0, drive - c.rank * 10);
}

export function loyaltyOf(c: Character): number {
  const l = c.loyalty;
  return clamp(l.belief + l.gratitude + l.incentives + l.bonds - l.grievances - ambitionGap(c) - l.offers, -100, 100);
}

export function remember(c: Character, m: Memory) {
  c.memory.push(m);
  if (c.memory.length > 30) c.memory.splice(0, c.memory.length - 30);
}

/** Grievance a devout member (Devotion 13+) feels once drift from the founding passes 12%. */
export function puristGrievance(dev: number, driftPct: number): number {
  if (dev < 13 || driftPct <= 12) return 0;
  return (driftPct - 12) * ((dev - 11) / 10);
}

const NEGATIVE: Memory['kind'][] = ['grudge', 'slighted', 'betrayed', 'persecuted'];

/** Recompute the slow-moving loyalty parts from traits, doctrine, kin and memory. */
export function updateLoyalty(ctx: Ctx, c: Character) {
  const { s, content } = ctx;
  const faith = playerFaith(s);
  const l = c.loyalty;
  const node = nodeById(s, c.nodeId);
  const heat = heatOf(s, realmOfNode(s, node).id);
  // Belief: devotion plus how well today's doctrine suits this person (couples to drift).
  const align = appealOfDoctrine(content.personas[c.persona], localDoctrine(faith, c.regionId));
  let beliefTarget = (c.stats.dev - 8) * 3 + align * 15;
  if (heat > 25 && heat < 85 && c.stats.dev >= 12) beliefTarget += 5; // persecution hardens the devout
  if (c.persona === 'statusSeeker' || c.persona === 'pragmatist')
    beliefTarget += clamp(Math.log10(Math.max(1, followers(s, faith.id)) / 300) * 5, -8, 10); // backs a winner
  l.belief += (beliefTarget - l.belief) * 0.25;
  l.gratitude *= 0.9;
  l.incentives *= 0.75; // "rice believers": incentives must be kept up
  l.offers *= 0.5;
  // Memory fades slowly; grievances are what remains.
  for (const m of c.memory) if (NEGATIVE.includes(m.kind) || m.kind === 'grief') m.weight *= 0.88;
  c.memory = c.memory.filter((m) => Math.abs(m.weight) >= 0.5 || m.kind === 'betrayed');
  l.grievances = c.memory.filter((m) => NEGATIVE.includes(m.kind)).reduce((a, m) => a + m.weight, 0);
  // Purists: the devout resent a teaching that has wandered from the founding.
  l.grievances += puristGrievance(c.stats.dev, drift(faith.doctrine, faith.founding));
  // A silenced prophet does not forget: the wound stays open until a vision of theirs is honoured.
  if (c.tags.includes('suppressed')) l.grievances += 6;
  // Bonds: community, kin in the faith, years beside the leader, minus grudges against the leader.
  const kinIn = c.kin.map((id) => charById(s, id)).filter((k) => k && k.faithId === c.faithId && k.status !== 'dead' && k.status !== 'departed').length;
  const grudgeLeader = c.memory.filter((m) => m.about === faith.leaderId && NEGATIVE.includes(m.kind)).reduce((a, m) => a + m.weight, 0);
  l.bonds = 5 + kinIn * 6 + Math.min(15, c.yearsClose * 1.5) - grudgeLeader * 0.5;
}

// ---------------------------------------------------------------- yearly step

const HINT_TEXT: Record<DarkName, string> = { mach: 'calculating', narc: 'vain', ruth: 'hard' };
export function traitHint(c: Character, k: DarkName): string {
  if (c.vis[k] === 2) return String(c.dark[k]);
  if (c.vis[k] === 1) return c.dark[k] >= 12 ? `seems ${HINT_TEXT[k]}` : `seems ${k === 'mach' ? 'straightforward' : k === 'narc' ? 'modest' : 'gentle'}`;
  return '?';
}

function reveal(ctx: Ctx, c: Character, k: DarkName, level: 1 | 2) {
  if (c.vis[k] >= level) return;
  c.vis[k] = level;
  if (level === 1 && c.dark[k] >= 12) ctx.emit('hint', { trait: HINT_TEXT[k] }, { who: c.id });
  if (level === 2 && c.dark[k] >= 13) ctx.emit('reveal', { trait: HINT_TEXT[k], value: c.dark[k] }, { who: c.id });
}

export function charactersStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  const leader = charById(s, faith.leaderId);
  for (const c of s.characters) {
    if (c.status === 'dead' || c.status === 'departed') continue;
    c.age += 1;
    // Release from prison.
    if (c.status === 'imprisoned' && c.imprisonedUntil !== undefined && s.year >= c.imprisonedUntil) {
      c.status = 'free';
      c.imprisonedUntil = undefined;
      if (c.faithId === faith.id) ctx.emit('release', {}, { who: c.id });
    }
    // Health and death.
    if (c.age > 40 && rng.chance((c.age - 40) / 60)) c.stats.hea = Math.max(1, c.stats.hea - 1);
    const pDeath = 0.0004 * Math.exp(0.08 * c.age) * (1.6 - c.stats.hea / 20) + (c.status === 'imprisoned' ? 0.03 : 0);
    if (rng.chance(pDeath)) {
      die(ctx, c, c.status === 'imprisoned' ? 'prison fever' : 'illness');
      continue;
    }
    if (c.faithId !== faith.id) continue;
    // Trait reveal through close work.
    if (c.status === 'free' && c.rank >= 1 && leader && c.id !== leader.id) {
      c.yearsClose += 1;
      for (const k of DARK) {
        if (c.yearsClose >= 5) reveal(ctx, c, k, 2);
        else if (c.yearsClose >= 2 && rng.chance(0.4 + ctx.turn.control.surveillance)) reveal(ctx, c, k, 1);
        else if (ctx.turn.control.surveillance >= 0.3 && rng.chance(ctx.turn.control.surveillance / 3)) reveal(ctx, c, k, 1); // confessions
      }
    }
    if (c.id === faith.leaderId) continue;
    updateLoyalty(ctx, c);
    maybeBetray(ctx, c);
  }
}

export function die(ctx: Ctx, c: Character, cause: string) {
  const { s } = ctx;
  c.status = 'dead';
  c.deathYear = s.year;
  const faith = playerFaith(s);
  if (c.faithId === faith.id || c.tags.includes('ruler') || c.tags.includes('antagonist'))
    ctx.emit('death', { cause, age: c.age }, { who: c.id });
  for (const kid of c.kin) {
    const k = charById(s, kid);
    if (k && k.status !== 'dead') remember(k, { year: s.year, kind: 'grief', about: c.id, weight: 10 });
  }
}

// ---------------------------------------------------------------- betrayal

export type BetrayalKind = 'inform' | 'embezzle' | 'defect' | 'heresy' | 'coup';

function hasOpening(ctx: Ctx, c: Character): string | null {
  const { s } = ctx;
  const heat = heatOf(s, realmOfNode(s, nodeById(s, c.nodeId)).id);
  if (c.status === 'imprisoned') return 'prison';
  if (c.loyalty.offers > 5) return 'offer';
  if (ctx.turn.leaderless) return 'vacuum';
  if (heat >= 40) return 'crackdown';
  return null;
}

function maybeBetray(ctx: Ctx, c: Character) {
  const { s, rng } = ctx;
  const loyalty = loyaltyOf(c);
  if (loyalty >= 0) {
    // A self-sealing group: under control, doubts are not voiced where the leader can hear.
    if (loyalty < 8 && c.rank >= 1 && rng.chance(0.15 * (1 - ctx.turn.control.total / 100))) ctx.emit('loyaltyWarning', {}, { who: c.id });
    return;
  }
  const opening = hasOpening(ctx, c);
  if (!opening) return;
  // Confession and watchfulness deter betrayal; the discontent stays, underground.
  const p = clamp((-loyalty / 40) * (0.25 + (c.dark.mach + c.dark.ruth - 14) / 40), 0.02, 0.7) * (1 - ctx.turn.control.surveillance);
  if (!rng.chance(p)) return;
  const heat = heatOf(s, realmOfNode(s, nodeById(s, c.nodeId)).id);
  const m = (x: Motive) => c.motives.includes(x);
  const w: Record<BetrayalKind, number> = {
    inform: (0.5 + heat / 40) * (1 + (c.dark.mach - 10) / 10) * (c.stats.dev < 12 ? 1.5 : 0.5) * (opening === 'prison' ? 3 : 1),
    embezzle: (c.stats.cun / 10) * (m('wealth') ? 2 : 0.5) * (s.coin > 10 ? 1 : 0) * (opening === 'prison' ? 0 : 1),
    defect: ((20 - c.stats.dev) / 10) * (c.loyalty.offers > 2 ? 2.5 : 0.6),
    // A suppressed seer is the classic heresiarch.
    heresy: (c.stats.dev / 10) * (c.stats.cha / 10) * (c.dark.narc / 10) * (c.rank >= 1 ? 1 : 0.3) * (c.tags.includes('suppressed') ? 3 : 1) * (opening === 'prison' ? 0 : 1),
    coup:
      (m('power') ? 2 : 0.15) * (c.dark.ruth / 10) * (c.stats.cha / 10) * (c.rank >= 2 ? 1.5 : 0.4) * (opening === 'prison' ? 0 : 1),
  };
  const kinds = Object.keys(w) as BetrayalKind[];
  const kind = rng.weighted(kinds, (k) => w[k]);
  if (!kind) return;
  betray(ctx, c, kind, opening);
}

function leaveFaith(ctx: Ctx, c: Character, takeShare: number) {
  // A departing character pulls some of their own node's members with them.
  const { s } = ctx;
  const faith = playerFaith(s);
  const node = nodeById(s, c.nodeId);
  const m = node.members[faith.id];
  if (m) for (let i = 0; i < m.length; i++) m[i] *= 1 - takeShare;
  c.status = 'departed';
  c.role = null;
  ctx.turn.departed.push(c.id);
  for (const o of activeMembers(s, faith.id)) {
    if (o.kin.includes(c.id)) remember(o, { year: s.year, kind: 'grief', about: c.id, weight: 8 });
    else remember(o, { year: s.year, kind: 'betrayed', about: c.id, weight: 2 });
  }
}

export function betray(ctx: Ctx, c: Character, kind: BetrayalKind, opening: string) {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  const node = nodeById(s, c.nodeId);
  const realm = realmOfNode(s, node);
  s.counters.betrayals++;
  const base = { kind, opening } as Record<string, string | number>;
  switch (kind) {
    case 'inform': {
      reveal(ctx, c, 'mach', 2);
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 12, 0, 100);
      // Names a fellow member to the authorities.
      const victims = activeMembers(s, faith.id).filter((o) => o.id !== c.id && realmOfNode(s, nodeById(s, o.nodeId)).id === realm.id);
      const victim = rng.weighted(victims, (o) => 1 + o.rank * 2);
      if (victim) {
        victim.tags.includes('identified') || victim.tags.push('identified');
        remember(victim, { year: s.year, kind: 'grudge', about: c.id, weight: 15 });
      }
      c.faithId = realm.churchId;
      leaveFaith(ctx, c, 0.05);
      ctx.emit('betrayal', base, { who: c.id, ...(victim ? { victim: victim.id } : {}), realm: realm.id });
      break;
    }
    case 'embezzle': {
      const amount = -coinFlow(s, 'theft', -Math.round(c.stats.cun * 1.5 + rng.int(0, 10)));
      // Discovery depends on whether anyone with an eye for accounts is watching.
      const watchers = activeMembers(s, faith.id).filter((o) => o.role === 'organiser' || o.role === 'spymaster');
      const best = watchers.reduce((m, o) => Math.max(m, o.stats.cun), 6);
      const caught = contest(rng, statMod(best), statMod(c.stats.cun)).margin >= 0;
      base.amount = amount;
      base.caught = caught ? 1 : 0;
      if (caught) {
        reveal(ctx, c, 'mach', 2);
        leaveFaith(ctx, c, 0.02);
        ctx.emit('betrayal', base, { who: c.id });
      } else {
        remember(c, { year: s.year, kind: 'debt', weight: 3, note: 'got away with it' });
        c.loyalty.incentives += 10; // the money itself
        ctx.emit('betrayal', { ...base, kind: 'embezzleHidden' }, {});
      }
      break;
    }
    case 'defect': {
      reveal(ctx, c, 'mach', 1);
      // Courted by a rival movement? Go there, and take followers with you.
      const courtedBy = c.tags.find((t) => t.startsWith('courted:'))?.slice(8);
      const rival = courtedBy ? s.faiths.find((f) => f.id === courtedBy && f.kind === 'movement') : undefined;
      const share = clamp(0.04 + statMod(c.stats.cha) * 0.02 + c.rank * 0.03, 0.01, 0.2);
      if (rival) {
        const m = node.members[faith.id];
        const r = node.members[rival.id];
        if (m && r) for (let i = 0; i < m.length; i++) (r[i] = clamp(r[i] + m[i] * share, 0, 1));
        c.faithId = rival.id;
      } else c.faithId = realm.churchId;
      leaveFaith(ctx, c, share);
      c.status = 'free';
      ctx.emit('betrayal', base, { who: c.id, church: rival?.id ?? realm.churchId });
      break;
    }
    case 'heresy': {
      reveal(ctx, c, 'narc', 2);
      // The heresiarch walks out and founds a breakaway movement.
      const share = clamp(0.08 + statMod(c.stats.cha) * 0.03 + c.rank * 0.04, 0.03, 0.35);
      base.share = Math.round(share * 100);
      ctx.emit('betrayal', base, { who: c.id, where: node.id });
      for (const o of activeMembers(s, faith.id))
        if (o.id !== c.id) remember(o, { year: s.year, kind: o.kin.includes(c.id) ? 'grief' : 'betrayed', about: c.id, weight: 2 });
      breakaway(ctx, c, faith, share, 'heresy');
      break;
    }
    case 'coup': {
      reveal(ctx, c, 'ruth', 2);
      reveal(ctx, c, 'narc', 2);
      const leader = charById(s, faith.leaderId);
      if (!leader || leader.status !== 'free') {
        faith.leaderId = c.id;
        c.rank = 3;
        ctx.turn.succession = true;
        base.result = 'seized';
        ctx.emit('betrayal', base, { who: c.id });
        break;
      }
      const res = contest(rng, statMod(c.stats.cha) + statMod(c.stats.cun) + c.rank, statMod(leader.stats.cha) + statMod(leader.stats.res) + 3);
      if (res.margin >= 0) {
        faith.leaderId = c.id;
        c.rank = 3;
        leader.rank = 1;
        leader.role = null;
        remember(leader, { year: s.year, kind: 'grudge', about: c.id, weight: 30 });
        faith.successions += 1;
        noteSuccession(s, faith, false); // a coup is never a clean handover
        ctx.turn.succession = true;
        base.result = 'won';
        ctx.emit('betrayal', base, { who: c.id, victim: leader.id });
      } else {
        leaveFaith(ctx, c, 0.05);
        base.result = 'failed';
        ctx.emit('betrayal', base, { who: c.id, victim: leader.id });
      }
      break;
    }
  }
}

export function statLabel(k: StatName): string {
  return { cha: 'Charisma', int: 'Intellect', dev: 'Devotion', cun: 'Cunning', res: 'Resolve', emp: 'Empathy', hea: 'Health' }[k];
}

export function loyaltyBreakdown(c: Character): LoyaltyParts & { ambition: number; total: number } {
  return { ...c.loyalty, ambition: ambitionGap(c), total: loyaltyOf(c) };
}
