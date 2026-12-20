// Loads content/*.json and validates it on load. Content is data: designers
// edit the JSON; this module fails fast with a readable message if a file is malformed.

import realmsJson from '../../content/realms.json';
import personasJson from '../../content/personas.json';
import campaignJson from '../../content/campaign1.json';
import occupationsJson from '../../content/occupations.json';
import institutionsJson from '../../content/institutions.json';
import practicesJson from '../../content/practices.json';
import doctrineJson from '../../content/doctrine.json';
import visionsJson from '../../content/visions.json';
import culturesJson from '../../content/cultures.json';
import vaelNames from '../../content/names/vael.json';
import corsinNames from '../../content/names/corsin.json';
import strandNames from '../../content/names/strand.json';
import highlandNames from '../../content/names/highland.json';
import saltNames from '../../content/names/salt.json';
import eventsOpening from '../../content/events/opening.json';
import eventsCrisis from '../../content/events/crisis.json';
import eventsPeople from '../../content/events/people.json';
import eventsPower from '../../content/events/power.json';
import eventsFaith from '../../content/events/faith.json';
import eventsScenario from '../../content/events/scenario.json';
import groupsJson from '../../content/groups.json';
import eventsFormations from '../../content/events/formations.json';
import formationsJson from '../../content/formations.json';
import { validateEvents, type EventDef } from './eventDefs';
import { validateFormations, type FormationDef } from './formationDefs';
import {
  AXES,
  CLASSES,
  DARK,
  MOTIVES,
  PERSONAS,
  ROLES,
  STATS,
  type Axis,
  type ClassName,
  type DarkTraits,
  type Doctrine,
  INSTITUTION_TYPES,
  STANCES,
  type InstitutionType,
  type Stance,
  type Motive,
  type NodeKind,
  type Persona,
  type Role,
  type Stats,
} from './state';

// ---------------------------------------------------------------- types
export interface NodeSpec {
  name?: string;
  kind: NodeKind;
  class: ClassName;
}
export interface RegionSpec {
  id: string;
  name: string;
  terrain: string;
  pop: number;
  classMix: number[];
  personaMix: number[];
  needs: { hunger: number; insecurity: number; meaning: number; status: number };
  nodes?: NodeSpec[];
  nodeCount?: number;
  trade: string[];
}
export interface ChurchSpec {
  id: string;
  name: string;
  memberName: string;
  colour: string;
  doctrine: Doctrine;
  leader?: string;
}
export interface RealmSpec {
  id: string;
  name: string;
  /** Realm name under a name culture; {place} is a generated place name. */
  nameTemplate: string;
  namingStyle: string;
  tolerance: number;
  stub: boolean;
  /** Yearly chance this realm's church sends missionaries to a neighbour. */
  missions?: number;
  ruler: string | { title: string; cls: ClassName };
  church: ChurchSpec;
  regions: RegionSpec[];
}
export interface PersonaSpec {
  label: string;
  weights: Partial<Record<Axis, number>>;
  needs: Partial<Record<'hunger' | 'insecurity' | 'meaning' | 'status' | 'belonging', number>>;
  threshold: number;
  riskSens: number;
  costSens: number;
  fervor: number;
  establishment: number;
}
export interface NameStyle {
  id: string;
  /** Syllable styles (invented names). */
  onsets: string[];
  middles: string[];
  codas: string[];
  personPatterns: string[];
  placePatterns: string[];
  placeSuffixes: string[];
  faithPatterns: string[];
  /** List styles (real-world name cultures): names are drawn from these lists. */
  givenF?: string[];
  givenM?: string[];
  family?: string[];
  personFormat?: string;
  placeRoots?: string[];
  placeFormats?: string[];
  saints?: string[];
}
export interface CultureSpec {
  label: string;
  /** Keys into Content.names; empty for 'invented' (keep each realm's own style). */
  styleIds: string[];
}
export interface CastSpec {
  id: string;
  name: string;
  title: string;
  age: number;
  region: string;
  node: string;
  cls: ClassName;
  occupation: string;
  /** For name cultures: draw a given name of this gender. */
  gender?: 'f' | 'm';
  persona: Persona;
  stats: Stats;
  dark: DarkTraits;
  motives: Motive[];
  faith: string;
  role: Role | null;
  rank: number;
  kin?: string[];
  tags: string[];
}
export interface CampaignSpec {
  startYear: number;
  coin: number;
  heat: Record<string, number>;
  faith: { id: string; name: string; memberName: string; colour: string; doctrine: Doctrine; practices?: string[]; tenets?: string[] };
  seedFollowers: { region: string; node: string; count: number; fervor: number }[];
  cast: CastSpec[];
  rivals: {
    faith: { id: string; name: string; memberName: string; colour: string; doctrine: Doctrine; practices?: string[] };
    seedFollowers: { region: string; node: string; count: number; fervor: number }[];
    leader: CastSpec;
    traits: { aggression: number; caution: number };
  }[];
  victoryPaths: {
    endurance: { campaign1: number; long: number };
    /** A succession counts only if fervor is at least this afterwards... */
    enduranceFervor: number;
    /** ...and the faith kept this fraction of its followers of five years before. */
    enduranceKeep: number;
    /** Years a ruler must stay won over before adopting the faith. */
    patronageYears: { campaign1: number; long: number };
    /** Years a believing ruler must hold the court for State capture. */
    captureYears: { campaign1: number; long: number };
    dominance: number;
    fidelityShare: number;
    fidelityDrift: number;
    patronageShare: number;
    influenceRealms: number;
  };
  lengths: { campaign1: number; long: number };
  /** Church grudge per realm at the start (Aurenne and her apostate priest). */
  churchGrudge?: Record<string, number>;
  /** Ruler's stance per realm at the start (the Duke's warrant). */
  startStance?: Record<string, Stance>;
}
export interface InstitutionSpec {
  label: string;
  cost: number;
  upkeep: number;
  staffRole: Role;
  heat: number;
  fervor: number;
  retention?: number;
  appeal?: Partial<Record<Persona, number>>;
  authorityPull?: number;
  preach?: number;
  relief?: number;
  influence?: number;
  inheritance?: number;
}
export const CONTROL_DIMS = ['authority', 'belief', 'control', 'influence'] as const;
export type ControlDim = (typeof CONTROL_DIMS)[number];
export interface PracticeSpec {
  label: string;
  desc: string;
  dims: Partial<Record<ControlDim, number>>;
  cost: number;
  upkeep: number;
  minFervor: number;
  fervor?: number;
  heat?: number;
  appeal?: Partial<Record<Persona, number>>;
  preach?: number;
  strain?: number;
  exitCost?: number;
  surveillance?: number;
  kinCut?: number;
  income?: number;
  leaderBond?: number;
  zeal?: number;
  bitterness?: number;
}
export interface Content {
  realms: RealmSpec[];
  personas: Record<Persona, PersonaSpec>;
  campaign: CampaignSpec;
  occupations: Record<ClassName, string[]>;
  names: Record<string, NameStyle>;
  institutions: Record<InstitutionType, InstitutionSpec>;
  practices: Record<string, PracticeSpec>;
  /** Chronicle phrases for each axis drifting up (toward +10) or down. */
  drift: Record<Axis, { up: string; down: string }>;
  visions: VisionSpec;
  cultures: Record<string, CultureSpec>;
  events: Record<string, EventDef>;
  formations: FormationDef[];
  groups: GroupSpec[];
  groupRelations: GroupRelation[];
}
export interface GroupSpec {
  id: string;
  label: string;
  faithLabel: string;
  urban: boolean;
  classes: ClassName[];
  status: number;
}
export interface GroupRelation {
  a: string;
  b: string;
  type: 'allied' | 'rival' | 'dependent';
  w: number;
}

export function validateGroups(raw: unknown): { groups: GroupSpec[]; relations: GroupRelation[] } {
  const o = obj(raw, 'groups.json');
  const groups = arr(o.groups, 'groups', 1).map((g, i) => {
    const p = `groups[${i}]`;
    const x = obj(g, p);
    const classes = arr(x.classes, `${p}.classes`, 1).map((c, j) => oneOf(c, CLASSES, `${p}.classes[${j}]`));
    if (typeof x.urban !== 'boolean') fail(`${p}.urban`, 'expected true or false');
    return { id: str(x.id, `${p}.id`), label: str(x.label, `${p}.label`), faithLabel: str(x.faithLabel, `${p}.faithLabel`), urban: x.urban, classes, status: num(x.status, `${p}.status`, 0, 1) };
  });
  const seen = new Set<string>();
  for (const g of groups) {
    if (new Set(groups.map((x) => x.id)).size !== groups.length) fail('groups', 'duplicate id');
    for (const c of g.classes) {
      const k = `${g.urban}:${c}`;
      if (seen.has(k)) fail(`groups.${g.id}`, `${c} (${g.urban ? 'urban' : 'rural'}) belongs to two groups`);
      seen.add(k);
    }
  }
  for (const urban of [true, false]) for (const c of CLASSES) if (!seen.has(`${urban}:${c}`)) fail('groups', `${c} (${urban ? 'urban' : 'rural'}) belongs to no group`);
  const ids = new Set(groups.map((g) => g.id));
  const pairs = new Set<string>();
  const relations = arr(o.relations, 'relations').map((r, i) => {
    const p = `relations[${i}]`;
    const x = obj(r, p);
    const a = str(x.a, `${p}.a`);
    const b = str(x.b, `${p}.b`);
    if (!ids.has(a) || !ids.has(b)) fail(p, 'unknown group');
    const key = [a, b].sort().join('|');
    if (pairs.has(key)) fail(p, `${a} and ${b} are related twice`);
    pairs.add(key);
    return { a, b, type: oneOf(x.type, ['allied', 'rival', 'dependent'] as const, `${p}.type`), w: num(x.w, `${p}.w`, 0, 1) };
  });
  return { groups, relations };
}
export interface VisionSpec {
  mystical: string[];
  callable: string[];
  tenets: Record<Axis, { up: string[]; down: string[] }>;
}

// ---------------------------------------------------------------- validation helpers
class ContentError extends Error {}

function fail(path: string, msg: string): never {
  throw new ContentError(`Content error at ${path}: ${msg}`);
}
function obj(v: unknown, path: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'expected an object');
  return v as Record<string, unknown>;
}
function str(v: unknown, path: string): string {
  if (typeof v !== 'string' || v.length === 0) fail(path, 'expected a non-empty string');
  return v;
}
function num(v: unknown, path: string, lo = -Infinity, hi = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'expected a number');
  if (v < lo || v > hi) fail(path, `expected ${lo}..${hi}, got ${v}`);
  return v;
}
function arr(v: unknown, path: string, minLen = 0): unknown[] {
  if (!Array.isArray(v)) fail(path, 'expected an array');
  if (v.length < minLen) fail(path, `expected at least ${minLen} items`);
  return v;
}
function oneOf<T extends string>(v: unknown, options: readonly T[], path: string): T {
  if (typeof v !== 'string' || !options.includes(v as T)) fail(path, `expected one of ${options.join(', ')}, got ${String(v)}`);
  return v as T;
}
function vec(v: unknown, len: number, path: string): number[] {
  const a = arr(v, path);
  if (a.length !== len) fail(path, `expected ${len} numbers`);
  const out = a.map((x, i) => num(x, `${path}[${i}]`, 0, 1));
  const sum = out.reduce((s, x) => s + x, 0);
  if (Math.abs(sum - 1) > 0.02) fail(path, `should sum to 1 (got ${sum.toFixed(3)})`);
  return out;
}
function doctrine(v: unknown, path: string): Doctrine {
  const o = obj(v, path);
  for (const ax of AXES) num(o[ax], `${path}.${ax}`, -10, 10);
  for (const k of Object.keys(o)) if (!AXES.includes(k as Axis)) fail(path, `unknown axis ${k}`);
  return o as Doctrine;
}

// ---------------------------------------------------------------- validators
const NODE_KINDS: readonly NodeKind[] = ['village', 'quarter', 'town', 'estate'];

export function validateRealms(raw: unknown): RealmSpec[] {
  const realms = arr(obj(raw, 'realms.json').realms, 'realms.json.realms', 1);
  const regionIds = new Set<string>();
  const out = realms.map((r, i) => {
    const p = `realms[${i}]`;
    const o = obj(r, p);
    str(o.id, `${p}.id`);
    str(o.name, `${p}.name`);
    str(o.namingStyle, `${p}.namingStyle`);
    if (!str(o.nameTemplate, `${p}.nameTemplate`).includes('{place}')) fail(`${p}.nameTemplate`, 'must contain {place}');
    num(o.tolerance, `${p}.tolerance`, 0, 1);
    if (o.missions !== undefined) num(o.missions, `${p}.missions`, 0, 1);
    if (typeof o.ruler !== 'string') {
      const ru = obj(o.ruler, `${p}.ruler`);
      str(ru.title, `${p}.ruler.title`);
      oneOf(ru.cls, CLASSES, `${p}.ruler.cls`);
    }
    const ch = obj(o.church, `${p}.church`);
    str(ch.id, `${p}.church.id`);
    str(ch.name, `${p}.church.name`);
    doctrine(ch.doctrine, `${p}.church.doctrine`);
    arr(o.regions, `${p}.regions`, 1).forEach((g, j) => {
      const q = `${p}.regions[${j}]`;
      const rg = obj(g, q);
      const id = str(rg.id, `${q}.id`);
      if (regionIds.has(id)) fail(q, `duplicate region id ${id}`);
      regionIds.add(id);
      str(rg.name, `${q}.name`);
      num(rg.pop, `${q}.pop`, 100);
      vec(rg.classMix, CLASSES.length, `${q}.classMix`);
      vec(rg.personaMix, PERSONAS.length, `${q}.personaMix`);
      const nd = obj(rg.needs, `${q}.needs`);
      for (const k of ['hunger', 'insecurity', 'meaning', 'status']) num(nd[k], `${q}.needs.${k}`, 0, 1);
      if (rg.nodes !== undefined) {
        arr(rg.nodes, `${q}.nodes`, 1).forEach((n, k) => {
          const no = obj(n, `${q}.nodes[${k}]`);
          oneOf(no.kind, NODE_KINDS, `${q}.nodes[${k}].kind`);
          oneOf(no.class, CLASSES, `${q}.nodes[${k}].class`);
        });
      } else num(rg.nodeCount, `${q}.nodeCount`, 1, 20);
      arr(rg.trade, `${q}.trade`).forEach((t, k) => str(t, `${q}.trade[${k}]`));
    });
    return o as unknown as RealmSpec;
  });
  for (const r of out)
    for (const g of r.regions)
      for (const t of g.trade) if (!regionIds.has(t)) fail(`region ${g.id}.trade`, `unknown region ${t}`);
  return out;
}

export function validatePersonas(raw: unknown): Record<Persona, PersonaSpec> {
  const ps = obj(obj(raw, 'personas.json').personas, 'personas.json.personas');
  for (const p of PERSONAS) {
    const o = obj(ps[p], `personas.${p}`);
    str(o.label, `personas.${p}.label`);
    const w = obj(o.weights, `personas.${p}.weights`);
    for (const [k, v] of Object.entries(w)) {
      oneOf(k, AXES, `personas.${p}.weights`);
      num(v, `personas.${p}.weights.${k}`, -1, 1);
    }
    obj(o.needs, `personas.${p}.needs`);
    num(o.threshold, `personas.${p}.threshold`, 0, 1);
    num(o.riskSens, `personas.${p}.riskSens`, 0, 3);
    num(o.costSens, `personas.${p}.costSens`, -2, 2);
    num(o.fervor, `personas.${p}.fervor`, 0, 100);
    num(o.establishment, `personas.${p}.establishment`, -2, 2);
  }
  return ps as unknown as Record<Persona, PersonaSpec>;
}

export function validateNameStyle(raw: unknown, path: string): NameStyle {
  const o = obj(raw, path);
  str(o.id, `${path}.id`);
  for (const k of ['onsets', 'middles', 'codas', 'personPatterns', 'placePatterns', 'faithPatterns'])
    arr(o[k], `${path}.${k}`, 1).forEach((x, i) => str(x, `${path}.${k}[${i}]`));
  arr(o.placeSuffixes, `${path}.placeSuffixes`);
  return o as unknown as NameStyle;
}

export function validateCampaign(raw: unknown, realms: RealmSpec[]): CampaignSpec {
  const o = obj(raw, 'campaign1.json');
  num(o.startYear, 'campaign.startYear');
  num(o.coin, 'campaign.coin', 0);
  const f = obj(o.faith, 'campaign.faith');
  str(f.id, 'campaign.faith.id');
  str(f.name, 'campaign.faith.name');
  doctrine(f.doctrine, 'campaign.faith.doctrine');
  const regionNodes = new Map<string, Set<string>>();
  for (const r of realms) for (const g of r.regions) regionNodes.set(g.id, new Set((g.nodes ?? []).map((n) => n.name ?? '')));
  const checkPlace = (region: unknown, node: unknown, p: string) => {
    const rg = str(region, `${p}.region`);
    if (!regionNodes.has(rg)) fail(p, `unknown region ${rg}`);
    const nd = str(node, `${p}.node`);
    if (!regionNodes.get(rg)!.has(nd)) fail(p, `region ${rg} has no node named "${nd}"`);
  };
  arr(o.seedFollowers, 'campaign.seedFollowers', 1).forEach((s, i) => {
    const so = obj(s, `seedFollowers[${i}]`);
    checkPlace(so.region, so.node, `seedFollowers[${i}]`);
    num(so.count, `seedFollowers[${i}].count`, 1);
    num(so.fervor, `seedFollowers[${i}].fervor`, 0, 100);
  });
  const ids = new Set<string>();
  const rivals = arr(o.rivals ?? [], 'campaign.rivals');
  rivals.forEach((r, i) => {
    const ro = obj(r, `rivals[${i}]`);
    const rf = obj(ro.faith, `rivals[${i}].faith`);
    str(rf.id, `rivals[${i}].faith.id`);
    doctrine(rf.doctrine, `rivals[${i}].faith.doctrine`);
    arr(ro.seedFollowers, `rivals[${i}].seedFollowers`, 1).forEach((sf, j) => {
      const so = obj(sf, `rivals[${i}].seedFollowers[${j}]`);
      checkPlace(so.region, so.node, `rivals[${i}].seedFollowers[${j}]`);
    });
    obj(ro.traits, `rivals[${i}].traits`);
  });
  const vp = obj(o.victoryPaths, 'campaign.victoryPaths');
  for (const k of ['endurance', 'patronageYears', 'captureYears'] as const) {
    const e = obj(vp[k], `campaign.victoryPaths.${k}`);
    num(e.campaign1, `campaign.victoryPaths.${k}.campaign1`, 1);
    num(e.long, `campaign.victoryPaths.${k}.long`, 1);
  }
  num(vp.enduranceFervor, 'campaign.victoryPaths.enduranceFervor', 0, 100);
  num(vp.enduranceKeep, 'campaign.victoryPaths.enduranceKeep', 0, 1);
  const ln = obj(o.lengths, 'campaign.lengths');
  num(ln.campaign1, 'campaign.lengths.campaign1', 1);
  num(ln.long, 'campaign.lengths.long', 1);
  if (o.startStance !== undefined)
    for (const [k, v] of Object.entries(obj(o.startStance, 'campaign.startStance')))
      if (!(STANCES as readonly unknown[]).includes(v)) fail(`campaign.startStance.${k}`, `must be one of ${STANCES.join(', ')}, got ${JSON.stringify(v)}`);
  if (o.churchGrudge !== undefined)
    for (const [k, v] of Object.entries(obj(o.churchGrudge, 'campaign.churchGrudge'))) num(v, `campaign.churchGrudge.${k}`, 0);
  arr(o.cast, 'campaign.cast', 1).concat(rivals.map((r) => (r as Record<string, unknown>).leader)).forEach((c, i) => {
    const p = `cast[${i}]`;
    const co = obj(c, p);
    const id = str(co.id, `${p}.id`);
    if (ids.has(id)) fail(p, `duplicate id ${id}`);
    ids.add(id);
    str(co.name, `${p}.name`);
    num(co.age, `${p}.age`, 0, 120);
    checkPlace(co.region, co.node, p);
    oneOf(co.cls, CLASSES, `${p}.cls`);
    oneOf(co.persona, PERSONAS, `${p}.persona`);
    const st = obj(co.stats, `${p}.stats`);
    for (const k of STATS) num(st[k], `${p}.stats.${k}`, 1, 20);
    const dk = obj(co.dark, `${p}.dark`);
    for (const k of DARK) num(dk[k], `${p}.dark.${k}`, 1, 20);
    arr(co.motives, `${p}.motives`, 1).forEach((m, j) => oneOf(m, MOTIVES, `${p}.motives[${j}]`));
    str(co.faith, `${p}.faith`);
    if (co.role !== null) oneOf(co.role, ROLES, `${p}.role`);
    num(co.rank, `${p}.rank`, 0, 3);
    arr(co.tags, `${p}.tags`);
  });
  return o as unknown as CampaignSpec;
}

const PRACTICE_NUMS = ['fervor', 'heat', 'preach', 'strain', 'exitCost', 'surveillance', 'kinCut', 'income', 'leaderBond', 'zeal', 'bitterness'] as const;
export function validatePractices(raw: unknown): Record<string, PracticeSpec> {
  const all = obj(obj(raw, 'practices.json').practices, 'practices.json.practices');
  for (const [id, v] of Object.entries(all)) {
    const p = `practices.${id}`;
    const o = obj(v, p);
    str(o.label, `${p}.label`);
    str(o.desc, `${p}.desc`);
    for (const [k, x] of Object.entries(obj(o.dims, `${p}.dims`))) {
      if (!(CONTROL_DIMS as readonly string[]).includes(k)) fail(`${p}.dims.${k}`, `unknown dimension; use ${CONTROL_DIMS.join(', ')}`);
      num(x, `${p}.dims.${k}`, 0, 25);
    }
    num(o.cost, `${p}.cost`, 0);
    num(o.upkeep, `${p}.upkeep`, 0);
    num(o.minFervor, `${p}.minFervor`, 0, 100);
    for (const k of PRACTICE_NUMS) if (o[k] !== undefined) num(o[k], `${p}.${k}`);
    for (const k of ['exitCost', 'surveillance', 'kinCut'] as const) if (o[k] !== undefined) num(o[k], `${p}.${k}`, 0, 1);
    if (o.appeal !== undefined) for (const [k, x] of Object.entries(obj(o.appeal, `${p}.appeal`))) (oneOf(k, PERSONAS, `${p}.appeal.${k}`), num(x, `${p}.appeal.${k}`, -2, 2));
  }
  return all as unknown as Record<string, PracticeSpec>;
}

export function validateDrift(raw: unknown): Record<Axis, { up: string; down: string }> {
  const axes = obj(obj(raw, 'doctrine.json').axes, 'doctrine.json.axes');
  for (const ax of AXES) {
    const o = obj(axes[ax], `doctrine.axes.${ax}`);
    str(o.up, `doctrine.axes.${ax}.up`);
    str(o.down, `doctrine.axes.${ax}.down`);
  }
  return axes as unknown as Record<Axis, { up: string; down: string }>;
}

export function validateVisions(raw: unknown, practices: Record<string, PracticeSpec>): VisionSpec {
  const o = obj(raw, 'visions.json');
  for (const k of ['mystical', 'callable'] as const)
    for (const [i, id] of arr(o[k], `visions.${k}`, 1).entries()) if (!practices[str(id, `visions.${k}[${i}]`)]) fail(`visions.${k}[${i}]`, `unknown practice ${id}`);
  const t = obj(o.tenets, 'visions.tenets');
  for (const ax of AXES) {
    const a = obj(t[ax], `visions.tenets.${ax}`);
    for (const d of ['up', 'down'] as const) arr(a[d], `visions.tenets.${ax}.${d}`, 1).forEach((x, i) => str(x, `visions.tenets.${ax}.${d}[${i}]`));
  }
  return o as unknown as VisionSpec;
}

/** Load the name cultures, registering each real culture's styles in `names` as culture:index. */
export function validateCultures(raw: unknown, names: Record<string, NameStyle>): Record<string, CultureSpec> {
  const all = obj(obj(raw, 'cultures.json').cultures, 'cultures.json.cultures');
  const out: Record<string, CultureSpec> = {};
  for (const [id, v] of Object.entries(all)) {
    const o = obj(v, `cultures.${id}`);
    const label = str(o.label, `cultures.${id}.label`);
    const styleIds: string[] = [];
    if (o.styles !== undefined)
      arr(o.styles, `cultures.${id}.styles`, 1).forEach((sv, i) => {
        const p = `cultures.${id}.styles[${i}]`;
        const so = obj(sv, p);
        for (const k of ['givenF', 'givenM', 'family', 'placeRoots', 'placeFormats'] as const) arr(so[k], `${p}.${k}`, 1).forEach((x, j) => str(x, `${p}.${k}[${j}]`));
        const fmt = str(so.personFormat, `${p}.personFormat`);
        if (!fmt.includes('{given}')) fail(`${p}.personFormat`, 'must contain {given}');
        const saints = so.saints === undefined ? [] : arr(so.saints, `${p}.saints`).map((x, j) => str(x, `${p}.saints[${j}]`));
        if ((so.placeFormats as string[]).some((f) => f.includes('{saint}')) && !saints.length) fail(`${p}.saints`, 'needed by a {saint} place format');
        const key = `${id}:${i}`;
        names[key] = {
          id: key,
          onsets: [], middles: [], codas: [], personPatterns: [], placePatterns: [], placeSuffixes: [],
          faithPatterns: ['the {word} Fellowship', 'the Way of {word}', 'the {word} Circle'],
          givenF: so.givenF as string[],
          givenM: so.givenM as string[],
          family: so.family as string[],
          personFormat: fmt,
          placeRoots: so.placeRoots as string[],
          placeFormats: so.placeFormats as string[],
          saints,
        };
        styleIds.push(key);
      });
    out[id] = { label, styleIds };
  }
  if (!out.invented) fail('cultures.json', "needs an 'invented' culture");
  return out;
}

let cached: Content | null = null;

export function loadContent(): Content {
  if (cached) return cached;
  const realms = validateRealms(realmsJson);
  const personas = validatePersonas(personasJson);
  const campaign = validateCampaign(campaignJson, realms);
  const names: Record<string, NameStyle> = {};
  for (const [i, n] of [vaelNames, corsinNames, strandNames, highlandNames, saltNames].entries()) {
    const style = validateNameStyle(n, `names[${i}]`);
    names[style.id] = style;
  }
  for (const r of realms) if (!names[r.namingStyle]) fail(`realm ${r.id}`, `unknown naming style ${r.namingStyle}`);
  const occ = obj(occupationsJson, 'occupations.json');
  for (const c of CLASSES) arr(occ[c], `occupations.${c}`, 1);
  const instRaw = obj(obj(institutionsJson, 'institutions.json').institutions, 'institutions.json.institutions');
  for (const t of INSTITUTION_TYPES) {
    const io = obj(instRaw[t], `institutions.${t}`);
    str(io.label, `institutions.${t}.label`);
    num(io.cost, `institutions.${t}.cost`, 0);
    num(io.upkeep, `institutions.${t}.upkeep`, 0);
    oneOf(io.staffRole, ROLES, `institutions.${t}.staffRole`);
    num(io.heat, `institutions.${t}.heat`);
    num(io.fervor, `institutions.${t}.fervor`);
  }
  const practices = validatePractices(practicesJson);
  for (const pid of [...(campaign.faith.practices ?? []), ...campaign.rivals.flatMap((r) => r.faith.practices ?? [])])
    if (!practices[pid]) fail('campaign', `unknown practice ${pid}`);
  if (campaign.faith.tenets !== undefined) arr(campaign.faith.tenets, 'campaign.faith.tenets').forEach((t, i) => str(t, `campaign.faith.tenets[${i}]`));
  const cultures = validateCultures(culturesJson, names);
  const events = validateEvents([eventsOpening, eventsCrisis, eventsPeople, eventsPower, eventsFaith, eventsScenario, eventsFormations], practices);
  const formations = validateFormations(formationsJson, practices);
  for (const fm of formations) {
    if (!events[fm.event]) fail(`formations.${fm.id}`, `unknown event ${fm.event}`);
  }
  for (const e of Object.values(events))
    for (const ch of e.choices)
      for (const o of Object.values(ch.outcomes)) {
        const [fid, st] = (o!.effects?.formation ?? ':').split(':');
        if (fid && !formations.find((x) => x.id === fid)?.states[st]) fail(`events.${e.id}`, `unknown formation state ${o!.effects!.formation}`);
      }
  const grp = validateGroups(groupsJson);
  cached = { formations, groups: grp.groups, groupRelations: grp.relations, events, cultures, practices, drift: validateDrift(doctrineJson), visions: validateVisions(visionsJson, practices), institutions: instRaw as unknown as Record<InstitutionType, InstitutionSpec>, realms, personas, campaign, occupations: occ as unknown as Record<ClassName, string[]>, names };
  return cached;
}
