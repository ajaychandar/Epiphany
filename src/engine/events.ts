import { belongingOf } from './households';
// The event deck (design doc: Events and dice resolution). Events report the
// simulation and nudge it; they never override it. Each year, unless an event
// is already waiting, the deck may deal one: every record whose trigger
// conditions hold is weighted by how well the state matches, and a focus
// (a region, realm, member or rival) is chosen from those that qualify. The
// leadership answers with one of its choices (free, like a vision); a choice
// may cost coin and roll d20 + a stat modifier against its difficulty, and the
// result band picks the outcome. Outcomes can queue follow-ups and set
// scenario goals ("feed the home region through the famine") that pay off or
// fail years later. An event left unanswered for two years takes its default.
//
// Only the player's faith draws events; AI movements act through their own AI.

import { arrest, martyr, realmFollowersPop } from './actors';
import { loyaltyOf, remember } from './characters';
import type { Ctx } from './ctx';
import { MAX_PRACTICES } from './control';
import { check, statMod, type Band } from './dice';
import type { Choice, Conditions, Effects, EventDef, GoalDef, Outcome } from './eventDefs';
import { hasFront } from './fronts';
import { addWing, expelWing, settleFormation } from './formations';
import { KIN, addGrievance } from './kin';
import {
  DARK,
  activeMembers,
  charById,
  clamp,
  coinFlow,
  fervor,
  followers,
  nodeById,
  playerFaith,
  rel,
  regionFollowers,
  type Character,
  type EventsState,
  type Faith,
  type GameState,
  type PendingEvent,
  type Realm,
  type Region,
} from './state';

export const EVENTS = {
  /** Chance each year that the deck deals an event (when none is waiting). */
  chance: 0.6,
  /** Years before an unanswered event takes its default. */
  patience: 2,
  /** Modifier when no one fit to make the roll is at hand. */
  nobody: -3,
};

/** The scripted opening: event id and years after the start. */
export const OPENING: [string, number][] = [['openingWinter', 2], ['openingRival', 5], ['openingSummons', 8]];

export function eventsState(s: GameState): EventsState {
  return (s.events ??= { seen: {}, queue: [], goals: [] });
}

// ---------------------------------------------------------------- reading the state

export function regionPop(s: GameState, r: Region): number {
  let p = 0;
  for (const id of r.nodeIds) p += nodeById(s, id).pop;
  return p;
}

export function regionShare(s: GameState, r: Region, faithId: string): number {
  const pop = regionPop(s, r);
  return pop > 0 ? regionFollowers(s, r.id, faithId) / pop : 0;
}

function regionBelonging(s: GameState, r: Region): number {
  let w = 0;
  let t = 0;
  for (const id of r.nodeIds) {
    const n = nodeById(s, id);
    w += n.pop;
    t += n.pop * belongingOf(n);
  }
  return w > 0 ? t / w : 0;
}

function regionNeed(s: GameState, r: Region, need: 'hunger' | 'insecurity'): number {
  let w = 0;
  let t = 0;
  for (const id of r.nodeIds) {
    const n = nodeById(s, id);
    w += n.pop;
    t += n.pop * n.needs[need];
  }
  return w > 0 ? t / w : 0;
}

/** Our founding region: where the faith began (set the first time the deck is consulted). */
export function homeRegion(s: GameState, f: Faith): Region {
  if (!f.homeRegionId) {
    let best = s.regions[0];
    for (const r of s.regions) if (regionFollowers(s, r.id, f.id) > regionFollowers(s, best.id, f.id)) best = r;
    f.homeRegionId = best.id;
  }
  return s.regions.find((r) => r.id === f.homeRegionId)!;
}

/** Each satisfied threshold adds how far past it the state is (0..1); used to weight the draw. */
class Match {
  ok = true;
  score = 0;
  min(v: number, lo: number | undefined) {
    if (lo === undefined) return;
    if (v < lo) this.ok = false;
    else this.score += clamp((v - lo) / (Math.abs(lo) + 10), 0, 1);
  }
  max(v: number, hi: number | undefined) {
    if (hi === undefined) return;
    if (v > hi) this.ok = false;
    else this.score += clamp((hi - v) / (Math.abs(hi) + 10), 0, 1) * 0.5;
  }
  is(cond: boolean | undefined, actual: boolean) {
    if (cond !== undefined && cond !== actual) this.ok = false;
  }
}

function faithMatch(ctx: Ctx, f: Faith, w: Conditions, m: Match) {
  const { s } = ctx;
  if (w.length && s.settings.length !== w.length) m.ok = false;
  if (w.path && !w.path.includes(s.settings.victory)) m.ok = false;
  m.min(s.year - s.startYear, w.minYear);
  const fol = followers(s, f.id);
  m.min(fol, w.minFollowers);
  m.max(fol, w.maxFollowers);
  const fv = fervor(s, f.id);
  m.min(fv, w.minFervor);
  m.max(fv, w.maxFervor);
  m.min(f.strain, w.minStrain);
  m.min(f.notoriety, w.minNotoriety);
  m.min(s.coin, w.minCoin);
  m.max(s.coin, w.maxCoin);
  if (w.minMaxHeat !== undefined) m.min(Math.max(0, ...s.realms.map((r) => r.heat[f.id] ?? 0)), w.minMaxHeat);
  if (w.axis) for (const [ax, [lo, hi]] of Object.entries(w.axis)) if (f.doctrine[ax as keyof Faith['doctrine']] < lo || f.doctrine[ax as keyof Faith['doctrine']] > hi) m.ok = false;
  if (w.practice && !f.practices.includes(w.practice)) m.ok = false;
  if (w.noPractice && f.practices.includes(w.noPractice)) m.ok = false;
  m.min(s.institutions.filter((i) => i.faithId === f.id).length, w.minInstitutions);
  const leader = charById(s, f.leaderId);
  if (w.minLeaderAge !== undefined) m.min(leader?.age ?? 0, w.minLeaderAge);
  if (w.noHeir) {
    const heir = charById(s, f.heirId);
    if (heir && heir.status === 'free' && heir.faithId === f.id) m.ok = false;
  }
}

function regionMatch(s: GameState, f: Faith, r: Region, w: Conditions, m: Match) {
  if (w.homeRegion && r.id !== homeRegion(s, f).id) m.ok = false;
  if (w.minHunger !== undefined) m.min(regionNeed(s, r, 'hunger'), w.minHunger);
  if (w.minInsecurity !== undefined) m.min(regionNeed(s, r, 'insecurity'), w.minInsecurity);
  if (w.minBelonging !== undefined) m.min(regionBelonging(s, r), w.minBelonging);
  if (w.minShare !== undefined || w.maxShare !== undefined) {
    const sh = regionShare(s, r, f.id);
    m.min(sh, w.minShare);
    m.max(sh, w.maxShare);
  }
  m.min(f.grievance?.[r.id] ?? 0, w.minGrievance);
  m.is(w.hasFront, hasFront(f, r.id));
}

function realmMatch(_s: GameState, f: Faith, realm: Realm, w: Conditions, m: Match) {
  m.min(realm.heat[f.id] ?? 0, w.minHeat);
  m.max(realm.heat[f.id] ?? 0, w.maxHeat);
  m.min(realm.favour[f.id] ?? 0, w.minFavour);
  m.max(realm.favour[f.id] ?? 0, w.maxFavour);
  if (w.stance && !w.stance.includes(rel(realm, f.id).stance)) m.ok = false;
}

function memberMatch(f: Faith, c: Character, w: Conditions, m: Match) {
  if (w.role && (!c.role || !w.role.includes(c.role))) m.ok = false;
  if (w.dark) for (const [t, lo] of Object.entries(w.dark)) m.min(c.dark[t as keyof Character['dark']], lo);
  m.min(c.rank, w.minRank);
  if (w.maxLoyalty !== undefined) m.max(loyaltyOf(c), w.maxLoyalty);
  m.min(c.stats.dev, w.minDevotion);
  m.is(w.heir, f.heirId === c.id);
}

const hasRegionConds = (w: Conditions) =>
  [w.homeRegion, w.minHunger, w.minInsecurity, w.minBelonging, w.minShare, w.maxShare, w.minGrievance, w.hasFront].some((x) => x !== undefined);
const hasRealmConds = (w: Conditions) => [w.minHeat, w.maxHeat, w.minFavour, w.maxFavour, w.stance].some((x) => x !== undefined);

interface Candidate {
  refs: Record<string, string>;
  score: number;
}

/** Every focus this event could take now, with how well each matches. */
export function candidates(ctx: Ctx, def: EventDef, f: Faith): Candidate[] {
  const { s } = ctx;
  const w = def.when;
  const base = new Match();
  faithMatch(ctx, f, w, base);
  if (!base.ok) return [];
  const out: Candidate[] = [];
  const present = (r: Region) => regionFollowers(s, r.id, f.id) >= 30;
  const tryPlace = (refs: Record<string, string>, r: Region | undefined, realm: Realm | undefined, extra = 0) => {
    const m = new Match();
    if (r) regionMatch(s, f, r, w, m);
    else if (hasRegionConds(w)) return;
    if (realm) realmMatch(s, f, realm, w, m);
    else if (hasRealmConds(w)) return;
    if (m.ok) out.push({ refs, score: base.score + m.score + extra });
  };
  switch (def.focus) {
    case 'none':
      tryPlace({}, undefined, undefined);
      break;
    case 'region':
      for (const r of s.regions) if (present(r)) tryPlace({ region: r.id, realm: r.realmId }, r, s.realms.find((x) => x.id === r.realmId));
      break;
    case 'realm':
      for (const realm of s.realms)
        if (!realm.stub && realmFollowersPop(s, realm, f.id).followers >= 30) tryPlace({ realm: realm.id }, undefined, realm);
      break;
    case 'member':
      for (const c of activeMembers(s, f.id)) {
        if (c.id === f.leaderId) continue;
        const m = new Match();
        memberMatch(f, c, w, m);
        if (!m.ok) continue;
        const r = s.regions.find((x) => x.id === c.regionId);
        tryPlace({ who: c.id, region: c.regionId, ...(r ? { realm: r.realmId } : {}) }, r, r && s.realms.find((x) => x.id === r.realmId), m.score);
      }
      break;
    case 'rival':
      for (const o of s.faiths) {
        if (o.kind !== 'movement' || o.id === f.id || followers(s, o.id) < 50) continue;
        const h = o.hostility;
        if (w.hostile && (h === undefined || h < KIN.hostileAt)) continue;
        if (w.sister && (h === undefined || h > KIN.sisterAt)) continue;
        const leader = charById(s, o.leaderId);
        tryPlace({ rival: o.id, ...(leader ? { who: leader.id } : {}) }, undefined, undefined, (h ?? 40) / 100);
      }
      break;
  }
  return out;
}

// ---------------------------------------------------------------- effects

function focusRealm(s: GameState, refs: Record<string, string>): Realm | undefined {
  return refs.realm ? s.realms.find((r) => r.id === refs.realm) : undefined;
}

function presentRealms(s: GameState, f: Faith): Realm[] {
  return s.realms.filter((r) => !r.stub && realmFollowersPop(s, r, f.id).followers > 0);
}

function grow(s: GameState, f: Faith, nodeIds: string[], g: number) {
  for (const id of nodeIds) {
    const n = nodeById(s, id);
    const m = n.members[f.id];
    if (!m) continue;
    for (let i = 0; i < m.length; i++) {
      let others = 0;
      for (const [fid, v] of Object.entries(n.members)) if (fid !== f.id) others += v[i];
      m[i] = clamp(m[i] * (1 + g), 0, Math.max(0, 1 - others));
    }
  }
}

export function applyEffects(ctx: Ctx, f: Faith, e: Effects, refs: Record<string, string>) {
  const { s, rng } = ctx;
  const realm = focusRealm(s, refs);
  const region = refs.region ? s.regions.find((r) => r.id === refs.region) : undefined;
  const who = charById(s, refs.who);
  const ours = who && who.faithId === f.id && who.status === 'free' ? who : undefined;
  const rival = refs.rival ? s.faiths.find((x) => x.id === refs.rival) : undefined;
  if (e.coin) coinFlow(s, 'events', e.coin);
  if (e.heat) for (const r of realm ? [realm] : presentRealms(s, f)) r.heat[f.id] = clamp((r.heat[f.id] ?? 0) + e.heat, 0, 100);
  if (e.fervor) for (const n of s.nodes) if (n.fervor[f.id] !== undefined) n.fervor[f.id] = clamp(n.fervor[f.id] + e.fervor, 0, 100);
  if (e.localFervor && region)
    for (const id of region.nodeIds) {
      const n = nodeById(s, id);
      if (n.fervor[f.id] !== undefined) n.fervor[f.id] = clamp(n.fervor[f.id] + e.localFervor, 0, 100);
    }
  if (e.strain) f.strain = clamp(f.strain + e.strain, 0, 100);
  if (e.notoriety) f.notoriety = clamp(f.notoriety + e.notoriety, 0, 100);
  if (e.apostates) f.apostates = Math.max(0, f.apostates + e.apostates);
  if (e.favour && realm) realm.favour[f.id] = clamp((realm.favour[f.id] ?? 0) + e.favour, 0, 100);
  if (e.trust && realm) rel(realm, f.id).trust = clamp(rel(realm, f.id).trust + e.trust, -50, 60);
  if (e.growth) grow(s, f, region ? region.nodeIds : s.nodes.map((n) => n.id), e.growth);
  if (e.relief && region)
    for (const id of region.nodeIds) {
      const n = nodeById(s, id);
      n.relief[f.id] = clamp((n.relief[f.id] ?? 0) + e.relief, 0, 1);
    }
  if (e.hunger && region) for (const id of region.nodeIds) nodeById(s, id).needs.hunger = clamp(nodeById(s, id).needs.hunger + e.hunger, 0, 1);
  if (e.grievance && region) addGrievance(f, region.id, e.grievance);
  if (e.doctrine) for (const [ax, d] of Object.entries(e.doctrine)) f.doctrine[ax as keyof Faith['doctrine']] = clamp(f.doctrine[ax as keyof Faith['doctrine']] + d!, -10, 10);
  if (e.hostility && rival && rival.hostility !== undefined) rival.hostility = clamp(rival.hostility + e.hostility, 0, 100);
  if (e.wing) addWing(ctx, f, e.wing);
  if (e.expelWing) expelWing(ctx, f, 'expelled');
  if (e.formation) settleFormation(ctx, f, e.formation, refs.who);
  if (e.allLoyalty) for (const c of activeMembers(s, f.id)) c.loyalty.gratitude += e.allLoyalty;
  if (e.adoptPractice && f.practices.length < MAX_PRACTICES && !f.practices.includes(e.adoptPractice)) f.practices.push(e.adoptPractice);
  if (!ours) return;
  if (e.loyalty) {
    ours.loyalty.gratitude += e.loyalty;
    if (e.loyalty < 0) remember(ours, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight: -e.loyalty });
    else remember(ours, { year: s.year, kind: 'rewarded', about: f.leaderId ?? undefined, weight: e.loyalty / 2 });
  }
  if (e.reveal) {
    const hidden = DARK.filter((t) => ours.vis[t] < 2);
    if (hidden.length) ours.vis[rng.pick(hidden)] = 2;
  }
  if (e.anoint && ours.id !== f.leaderId) f.heirId = ours.id;
  if (e.arrest) {
    const r = realm ?? s.realms.find((x) => x.id === s.regions.find((g) => g.id === ours.regionId)?.realmId);
    if (r) arrest(ctx, ours, r, e.arrest);
  } else if (e.martyr) martyr(ctx, ours);
  else if (e.depart) {
    ours.status = 'departed';
    ours.role = null;
    ctx.turn.departed.push(ours.id);
    if (f.heirId === ours.id) f.heirId = undefined;
  }
}

// ---------------------------------------------------------------- dealing and answering

/** The member who makes a choice's roll, and their modifier. */
export function roller(s: GameState, f: Faith, refs: Record<string, string>, ch: Choice): { who: Character | undefined; mod: number } {
  if (!ch.check) return { who: undefined, mod: 0 };
  const { stat, who } = ch.check;
  let c: Character | undefined;
  if (who === 'leader') c = charById(s, f.leaderId);
  else if (who === 'focus') c = charById(s, refs.who);
  else {
    const pool = activeMembers(s, f.id).filter((x) => x.role === who);
    c = pool.sort((a, b) => b.stats[stat] - a.stats[stat])[0];
  }
  if (!c || c.status !== 'free') return { who: undefined, mod: EVENTS.nobody };
  return { who: c, mod: statMod(c.stats[stat]) };
}

/** Chance (0..1) a choice's roll reaches at least success. */
export function successChance(s: GameState, f: Faith, refs: Record<string, string>, ch: Choice): number {
  if (!ch.check) return 1;
  const { mod } = roller(s, f, refs, ch);
  return clamp((21 - (ch.check.dc - mod)) / 20, 0.05, 1);
}

function outcomeFor(ch: Choice, band: Band): Outcome {
  const o = ch.outcomes;
  const order: Record<Band, Band[]> = {
    triumph: ['triumph', 'success'],
    success: ['success'],
    partial: ['partial', 'failure', 'success'],
    failure: ['failure', 'partial', 'success'],
  };
  for (const b of order[band]) if (o[b]) return o[b]!;
  return o.success!;
}

export function choiceError(s: GameState, ch: Choice): string | null {
  if (ch.cost && s.coin < ch.cost) return `Needs ${ch.cost} coin.`;
  return null;
}

/** Resolve the pending event with a choice (null = left unanswered too long). */
export function resolveEvent(ctx: Ctx, f: Faith, choice: number | null) {
  const { s, rng, content } = ctx;
  const pending = f.event;
  if (!pending) return;
  f.event = undefined;
  const def = content.events[pending.id];
  if (!def) return;
  let idx = choice ?? def.ignore;
  if (idx < 0 || idx >= def.choices.length || choiceError(s, def.choices[idx])) idx = def.ignore;
  const ch = def.choices[idx];
  if (ch.cost) coinFlow(s, 'events', -ch.cost);
  let band: Band = 'success';
  let roll: number | undefined;
  const { who, mod } = roller(s, f, pending.refs, ch);
  if (ch.check) {
    const r = check(rng, mod, ch.check.dc);
    band = r.band;
    roll = r.total;
  }
  const out = outcomeFor(ch, band);
  ctx.emit(
    'event',
    { id: def.id, text: out.text, title: def.title, choice: ch.label, pick: idx, band: ch.check ? band : 'none', ...(roll !== undefined ? { roll, dc: ch.check!.dc } : {}), ...(choice === null ? { lapsed: 1 } : {}) },
    { ...pending.refs, ...(who ? { by: who.id } : {}) },
  );
  settle(ctx, f, def, out, pending.refs);
}

function settle(ctx: Ctx, f: Faith, def: EventDef, out: Outcome, refs: Record<string, string>) {
  const { s } = ctx;
  if (out.effects) applyEffects(ctx, f, out.effects, refs);
  const st = eventsState(s);
  if (out.followUp) st.queue.push({ id: out.followUp.event, year: s.year + out.followUp.in, refs });
  if (out.goal) {
    const g = def.goals![out.goal];
    const region = refs.region ? s.regions.find((r) => r.id === refs.region) : undefined;
    st.goals.push({ eventId: def.id, goalId: out.goal, set: s.year, until: s.year + g.years, refs, ...(region ? { base: regionShare(s, region, f.id) } : {}) });
    ctx.emit('goal', { event: 'set', text: g.text, years: g.years }, refs);
  }
}

function goalHolds(ctx: Ctx, f: Faith, g: GoalDef, goal: EventsState['goals'][number]): boolean {
  const { s } = ctx;
  const u = g.until;
  const m = new Match();
  faithMatch(ctx, f, u, m);
  const region = goal.refs.region ? s.regions.find((r) => r.id === goal.refs.region) : undefined;
  if (region) regionMatch(s, f, region, u, m);
  const realm = focusRealm(s, goal.refs);
  if (realm) realmMatch(s, f, realm, u, m);
  if (u.leaderFree) {
    const l = charById(s, f.leaderId);
    if (!l || l.status !== 'free') m.ok = false;
  }
  if (u.shareOfStart !== undefined && region && goal.base !== undefined && regionShare(s, region, f.id) < goal.base * u.shareOfStart) m.ok = false;
  return m.ok;
}

/** Yearly: scenario goals pay off or fail. */
export function goalsStep(ctx: Ctx) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  const st = eventsState(s);
  st.goals = st.goals.filter((goal) => {
    const def = content.events[goal.eventId];
    const g = def?.goals?.[goal.goalId];
    if (!g) return false;
    const holds = goalHolds(ctx, f, g, goal);
    let result: 'met' | 'failed' | null = null;
    if (g.kind === 'hold') result = !holds ? 'failed' : s.year >= goal.until ? 'met' : null;
    else result = holds ? 'met' : s.year >= goal.until ? 'failed' : null;
    if (!result) return true;
    const out = result === 'met' ? g.reward : g.failure;
    ctx.emit('goal', { event: result, text: out.text, goal: g.text }, goal.refs);
    if (out.effects) applyEffects(ctx, f, out.effects, goal.refs);
    return false;
  });
}

/** Years left on each active goal, for the interface. */
export function activeGoals(s: GameState, content: Ctx['content']): { text: string; left: number; kind: 'hold' | 'reach'; refs: Record<string, string> }[] {
  return eventsState(s).goals.map((g) => {
    const def = content.events[g.eventId].goals![g.goalId];
    return { text: def.text, left: g.until - s.year, kind: def.kind, refs: g.refs };
  });
}

function stillValid(s: GameState, f: Faith, refs: Record<string, string>): boolean {
  if (refs.who) {
    const c = charById(s, refs.who);
    if (!c || c.status === 'dead' || c.status === 'departed') return false;
    if (!refs.rival && c.faithId !== f.id) return false;
  }
  if (refs.rival && followers(s, refs.rival) < 1) return false;
  return true;
}

/** Step 1 of the year: a lapsed event takes its default; follow-ups fire; the deck may deal a new one. */
export function eventsStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const st = eventsState(s);
  homeRegion(s, f);
  goalsStep(ctx);
  // The opening arc: three scripted trials early on, so the first minutes always have something at stake.
  if (!st.opened) {
    st.opened = true;
    const home = homeRegion(s, f);
    for (const [id, at] of OPENING) st.queue.push({ id, year: s.year + at, refs: { region: home.id } });
  }
  if (f.event && s.year - f.event.year >= EVENTS.patience) resolveEvent(ctx, f, null);
  if (f.event) return;
  // Follow-ups first: what was set in motion comes due.
  const due = st.queue.findIndex((q) => q.year <= s.year);
  if (due >= 0) {
    const q = st.queue.splice(due, 1)[0];
    if (content.events[q.id] && stillValid(s, f, q.refs)) return dealEvent(ctx, f, q.id, q.refs);
  }
  if (!rng.chance(EVENTS.chance)) return;
  const pool: { def: EventDef; cand: Candidate[]; w: number }[] = [];
  for (const def of Object.values(content.events)) {
    if (def.followUpOnly) continue;
    const last = st.seen[def.id];
    if (last !== undefined && (def.cooldown === 0 || s.year - last < def.cooldown)) continue;
    const cand = candidates(ctx, def, f);
    if (!cand.length) continue;
    const best = Math.max(...cand.map((c) => c.score));
    pool.push({ def, cand, w: def.weight * (1 + 0.5 * Math.min(3, best)) });
  }
  const pick = rng.weighted(pool, (p) => p.w);
  if (!pick) return;
  const c = rng.weighted(pick.cand, (x) => 1 + x.score)!;
  dealEvent(ctx, f, pick.def.id, c.refs);
}

export function dealEvent(ctx: Ctx, f: Faith, id: string, refs: Record<string, string>) {
  const { s, content } = ctx;
  const def = content.events[id];
  eventsState(s).seen[id] = s.year;
  f.event = { id, year: s.year, refs } satisfies PendingEvent;
  ctx.emit('event', { id: def.id, text: def.text, title: def.title, dealt: 1 }, refs);
}

/** Player action (free): answer the pending event. */
export function answerEvent(ctx: Ctx, choice: number) {
  resolveEvent(ctx, playerFaith(ctx.s), choice);
}
