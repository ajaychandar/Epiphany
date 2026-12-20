// Authored events as data (design doc: Events and dice resolution). Each record
// has trigger conditions, a weight that rises as the state matches them better,
// slotted text, choices with a difficulty, a stat and an outcome per result
// band, and follow-ups that chain into later events. Writers add events by
// adding records to content/events/*.json; this file validates them on load.

import type { Band } from './dice';
import { AXES, DARK, ROLES, STATS, STANCES, VICTORY_PATHS, type Axis, type DarkName, type Role, type Stance, type StatName, type VictoryPath } from './state';

export type Focus = 'region' | 'realm' | 'member' | 'rival' | 'none';

/** Trigger conditions. Faith-wide unless noted; region/realm/member/rival ones also pick the focus. */
export interface Conditions {
  minYear?: number;
  /** Only in this campaign length. */
  length?: 'campaign1' | 'long';
  path?: VictoryPath[];
  minFollowers?: number;
  maxFollowers?: number;
  minFervor?: number;
  maxFervor?: number;
  minStrain?: number;
  minNotoriety?: number;
  minCoin?: number;
  maxCoin?: number;
  /** Highest Heat in any realm. */
  minMaxHeat?: number;
  axis?: Partial<Record<Axis, [number, number]>>;
  practice?: string;
  noPractice?: string;
  minInstitutions?: number;
  /** Region focus. */
  homeRegion?: boolean;
  minHunger?: number;
  minInsecurity?: number;
  /** Region focus: how lonely its people are (see households.ts). */
  minBelonging?: number;
  minShare?: number;
  maxShare?: number;
  minGrievance?: number;
  hasFront?: boolean;
  /** Realm focus (the realm the region is in, if both). */
  minHeat?: number;
  maxHeat?: number;
  minFavour?: number;
  maxFavour?: number;
  stance?: Stance[];
  /** Member focus. */
  role?: Role[];
  dark?: Partial<Record<DarkName, number>>;
  minRank?: number;
  maxLoyalty?: number;
  minDevotion?: number;
  heir?: boolean;
  /** Rival focus: a movement other than ours. */
  hostile?: boolean;
  sister?: boolean;
  /** Leader state. */
  minLeaderAge?: number;
  noHeir?: boolean;
}

export interface Effects {
  coin?: number;
  /** Heat in the focus realm, or every realm we are in when there is none. */
  heat?: number;
  fervor?: number;
  localFervor?: number;
  strain?: number;
  notoriety?: number;
  favour?: number;
  trust?: number;
  /** Proportional change to our members in the focus region (0.1 = a tenth more). */
  growth?: number;
  relief?: number;
  hunger?: number;
  grievance?: number;
  /** Focus member's gratitude. */
  loyalty?: number;
  /** Every named member's gratitude. */
  allLoyalty?: number;
  doctrine?: Partial<Record<Axis, number>>;
  hostility?: number;
  /** The focus member leaves the faith / is arrested for this many years / dies a martyr. */
  depart?: boolean;
  arrest?: number;
  martyr?: boolean;
  /** Reveal one hidden dark trait of the focus member. */
  reveal?: boolean;
  /** The focus member becomes the anointed heir. */
  anoint?: boolean;
  adoptPractice?: string;
  apostates?: number;
  /** Extremist wing strength, added to (0..100). */
  wing?: number;
  /** The extremist wing breaks away as a hostile faith. */
  expelWing?: boolean;
  /** Settle a formation in a state, as "formationId:state". */
  formation?: string;
}

export interface FollowUp {
  event: string;
  /** Years later. */
  in: number;
}

export interface Outcome {
  text: string;
  effects?: Effects;
  followUp?: FollowUp;
  goal?: string;
}

export interface Choice {
  label: string;
  hint?: string;
  cost?: number;
  /** Autoplayer lean by control style (added to the answer's worth). */
  bias?: Partial<Record<'open' | 'moderate' | 'high', number>>;
  /** Without a check the choice resolves to its 'success' outcome. */
  check?: { stat: StatName; who: 'leader' | 'focus' | Role; dc: number };
  outcomes: Partial<Record<Band, Outcome>>;
}

export interface GoalDef {
  text: string;
  years: number;
  /** hold: the condition must stay true every year; reach: it must become true before the deadline. */
  kind: 'hold' | 'reach';
  until: Conditions & { leaderFree?: boolean; shareOfStart?: number };
  reward: Outcome;
  failure: Outcome;
}

export interface EventDef {
  id: string;
  family: string;
  title: string;
  text: string;
  weight: number;
  focus: Focus;
  when: Conditions;
  /** Years before it can recur; 0 = once only. */
  cooldown: number;
  /** Drawn only as a follow-up. */
  followUpOnly?: boolean;
  choices: Choice[];
  /** Choice taken when the event goes unanswered. */
  ignore: number;
  goals?: Record<string, GoalDef>;
}

const BANDS: Band[] = ['triumph', 'success', 'partial', 'failure'];
const FOCI: Focus[] = ['region', 'realm', 'member', 'rival', 'none'];

class EventContentError extends Error {}
function fail(path: string, msg: string): never {
  throw new EventContentError(`Content error at ${path}: ${msg}`);
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function obj(v: unknown, path: string) {
  if (!isObj(v)) fail(path, 'expected an object');
  return v;
}
function str(v: unknown, path: string) {
  if (typeof v !== 'string' || !v) fail(path, 'expected a non-empty string');
  return v;
}
function num(v: unknown, path: string) {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'expected a number');
  return v;
}

const NUM_CONDS = [
  'minYear', 'minFollowers', 'maxFollowers', 'minFervor', 'maxFervor', 'minStrain', 'minNotoriety', 'minCoin', 'maxCoin', 'minMaxHeat',
  'minInstitutions', 'minHunger', 'minInsecurity', 'minBelonging', 'minShare', 'maxShare', 'minGrievance', 'minHeat', 'maxHeat', 'minFavour', 'maxFavour',
  'minRank', 'maxLoyalty', 'minDevotion', 'minLeaderAge', 'shareOfStart',
];
const BOOL_CONDS = ['homeRegion', 'hasFront', 'heir', 'hostile', 'sister', 'noHeir', 'leaderFree'];
const NUM_EFFECTS = [
  'coin', 'heat', 'fervor', 'localFervor', 'strain', 'notoriety', 'favour', 'trust', 'growth', 'relief', 'hunger', 'grievance',
  'loyalty', 'allLoyalty', 'hostility', 'arrest', 'apostates', 'wing',
];
const BOOL_EFFECTS = ['depart', 'martyr', 'reveal', 'anoint', 'expelWing'];

function conditions(v: unknown, path: string, practices: Record<string, unknown>): Conditions {
  const c = obj(v, path);
  for (const [k, x] of Object.entries(c)) {
    const p = `${path}.${k}`;
    if (NUM_CONDS.includes(k)) num(x, p);
    else if (BOOL_CONDS.includes(k)) {
      if (typeof x !== 'boolean') fail(p, 'expected true or false');
    } else if (k === 'length') {
      if (x !== 'campaign1' && x !== 'long') fail(p, 'expected campaign1 or long');
    } else if (k === 'path') {
      for (const y of x as unknown[]) if (!VICTORY_PATHS.includes(y as VictoryPath)) fail(p, `unknown path ${y}`);
    } else if (k === 'stance') {
      for (const y of x as unknown[]) if (!STANCES.includes(y as Stance)) fail(p, `unknown stance ${y}`);
    } else if (k === 'role') {
      for (const y of x as unknown[]) if (!ROLES.includes(y as Role)) fail(p, `unknown role ${y}`);
    } else if (k === 'axis') {
      for (const [ax, r] of Object.entries(obj(x, p))) {
        if (!AXES.includes(ax as Axis)) fail(p, `unknown axis ${ax}`);
        if (!Array.isArray(r) || r.length !== 2) fail(`${p}.${ax}`, 'expected [min, max]');
      }
    } else if (k === 'dark') {
      for (const [t, n] of Object.entries(obj(x, p))) {
        if (!DARK.includes(t as DarkName)) fail(p, `unknown trait ${t}`);
        num(n, `${p}.${t}`);
      }
    } else if (k === 'practice' || k === 'noPractice') {
      if (!practices[str(x, p)]) fail(p, `unknown practice ${x}`);
    } else fail(p, 'unknown condition');
  }
  return c as Conditions;
}

export function validateEffects(v: unknown, path: string, practices: Record<string, unknown>): Effects {
  const e = obj(v, path);
  for (const [k, x] of Object.entries(e)) {
    const p = `${path}.${k}`;
    if (NUM_EFFECTS.includes(k)) num(x, p);
    else if (BOOL_EFFECTS.includes(k)) {
      if (typeof x !== 'boolean') fail(p, 'expected true or false');
    } else if (k === 'doctrine') {
      for (const [ax, n] of Object.entries(obj(x, p))) {
        if (!AXES.includes(ax as Axis)) fail(p, `unknown axis ${ax}`);
        num(n, `${p}.${ax}`);
      }
    } else if (k === 'formation') {
      if (!/^\w+:\w+$/.test(str(x, p))) fail(p, 'expected formationId:state');
    } else if (k === 'adoptPractice') {
      if (!practices[str(x, p)]) fail(p, `unknown practice ${x}`);
    } else fail(p, 'unknown effect');
  }
  return e as Effects;
}

function outcome(v: unknown, path: string, practices: Record<string, unknown>): Outcome {
  const o = obj(v, path);
  str(o.text, `${path}.text`);
  if (o.effects !== undefined) validateEffects(o.effects, `${path}.effects`, practices);
  if (o.followUp !== undefined) {
    const f = obj(o.followUp, `${path}.followUp`);
    str(f.event, `${path}.followUp.event`);
    num(f.in, `${path}.followUp.in`);
  }
  if (o.goal !== undefined) str(o.goal, `${path}.goal`);
  return o as unknown as Outcome;
}

/** Validate every event file; also checks follow-ups and goals point at real records. */
export function validateEvents(files: unknown[], practices: Record<string, unknown>): Record<string, EventDef> {
  const out: Record<string, EventDef> = {};
  files.forEach((file, fi) => {
    const list = obj(file, `events[${fi}]`).events;
    if (!Array.isArray(list)) fail(`events[${fi}].events`, 'expected a list');
    list.forEach((raw, i) => {
      const e = obj(raw, `events[${fi}][${i}]`);
      const id = str(e.id, `events[${fi}][${i}].id`);
      const path = `events.${id}`;
      if (out[id]) fail(path, 'duplicate id');
      str(e.family, `${path}.family`);
      str(e.title, `${path}.title`);
      str(e.text, `${path}.text`);
      num(e.weight, `${path}.weight`);
      num(e.cooldown, `${path}.cooldown`);
      if (!FOCI.includes(e.focus as Focus)) fail(`${path}.focus`, `expected one of ${FOCI.join(', ')}`);
      conditions(e.when ?? {}, `${path}.when`, practices);
      e.when ??= {};
      const choices = e.choices;
      if (!Array.isArray(choices) || choices.length < 2 || choices.length > 4) fail(`${path}.choices`, 'expected 2 to 4 choices');
      choices.forEach((c, ci) => {
        const cp = `${path}.choices[${ci}]`;
        const ch = obj(c, cp);
        str(ch.label, `${cp}.label`);
        if (ch.cost !== undefined) num(ch.cost, `${cp}.cost`);
        if (ch.bias !== undefined) for (const [bk, bv] of Object.entries(obj(ch.bias, `${cp}.bias`))) { if (!['open', 'moderate', 'high'].includes(bk)) fail(`${cp}.bias`, `unknown style ${bk}`); num(bv, `${cp}.bias.${bk}`); }
        if (ch.check !== undefined) {
          const k = obj(ch.check, `${cp}.check`);
          if (!STATS.includes(k.stat as StatName)) fail(`${cp}.check.stat`, `unknown stat ${k.stat}`);
          if (k.who !== 'leader' && k.who !== 'focus' && !ROLES.includes(k.who as Role)) fail(`${cp}.check.who`, 'expected leader, focus or a role');
          num(k.dc, `${cp}.check.dc`);
        }
        const outs = obj(ch.outcomes, `${cp}.outcomes`);
        for (const [b, o] of Object.entries(outs)) {
          if (!BANDS.includes(b as Band)) fail(`${cp}.outcomes`, `unknown band ${b}`);
          outcome(o, `${cp}.outcomes.${b}`, practices);
        }
        if (!outs.success) fail(`${cp}.outcomes`, 'a success outcome is required');
      });
      const ig = num(e.ignore, `${path}.ignore`);
      if (ig < 0 || ig >= choices.length || !Number.isInteger(ig)) fail(`${path}.ignore`, 'must index a choice');
      if (e.goals !== undefined)
        for (const [gid, g] of Object.entries(obj(e.goals, `${path}.goals`))) {
          const gp = `${path}.goals.${gid}`;
          const go = obj(g, gp);
          str(go.text, `${gp}.text`);
          num(go.years, `${gp}.years`);
          if (go.kind !== 'hold' && go.kind !== 'reach') fail(`${gp}.kind`, 'expected hold or reach');
          conditions(go.until, `${gp}.until`, practices);
          outcome(go.reward, `${gp}.reward`, practices);
          outcome(go.failure, `${gp}.failure`, practices);
        }
      out[id] = e as unknown as EventDef;
    });
  });
  for (const e of Object.values(out))
    e.choices.forEach((c, ci) => {
      for (const [b, o] of Object.entries(c.outcomes)) {
        if (o!.followUp && !out[o!.followUp.event]) fail(`events.${e.id}.choices[${ci}].${b}`, `unknown follow-up ${o!.followUp.event}`);
        if (o!.goal && !e.goals?.[o!.goal]) fail(`events.${e.id}.choices[${ci}].${b}`, `unknown goal ${o!.goal}`);
      }
    });
  return out;
}
