// Game state: plain JSON-serialisable data. No classes, no DOM.
// Faith-wide numbers (Followers, Fervor) are *derived* from nodes and
// characters (see selectors at the bottom); they are never stored or set directly.

import type { RngState } from './rng';
import type { FaithSymbol } from './symbols';

export const SAVE_VERSION = 6;

// ---------------------------------------------------------------- doctrine
export const AXES = [
  'cosmology', // -10 no gods .. +10 many gods
  'presence', // -10 distant, silent .. +10 intervening, miraculous
  'afterlife', // -10 none .. +10 judgement and reward
  'ethics', // -10 ascetic .. +10 joyful, worldly
  'authority', // -10 flat .. +10 strict hierarchy
  'revelation', // -10 closed canon .. +10 ongoing prophecy
  'strictness', // -10 few demands .. +10 heavy demands
  'exclusivity', // -10 blends .. +10 one true path
  'wealth', // -10 holy poverty .. +10 prosperity as blessing
  'state', // -10 apart from power .. +10 seek the throne
  'outreach', // -10 closed, hidden .. +10 proselytising
  'secrecy', // -10 open teaching .. +10 mysteries for initiates
] as const;
export type Axis = (typeof AXES)[number];
export type Doctrine = Record<Axis, number>;

// ---------------------------------------------------------------- people
export const PERSONAS = [
  'seeker',
  'struggler',
  'skeptic',
  'traditionalist',
  'statusSeeker',
  'zealot',
  'pragmatist',
] as const;
export type Persona = (typeof PERSONAS)[number];
/** Indexed by PERSONAS order. */
export type PersonaVec = number[];

export const CLASSES = ['destitute', 'poor', 'middling', 'wealthy', 'elite'] as const;
export type ClassName = (typeof CLASSES)[number];
/** Indexed by CLASSES order. */
export type ClassVec = number[];

export const STATS = ['cha', 'int', 'dev', 'cun', 'res', 'emp', 'hea'] as const;
export type StatName = (typeof STATS)[number];
export type Stats = Record<StatName, number>;

export const DARK = ['mach', 'narc', 'ruth'] as const;
export type DarkName = (typeof DARK)[number];
export type DarkTraits = Record<DarkName, number>;
/** 0 unknown, 1 hint, 2 known */
export type Visibility = 0 | 1 | 2;

export const MOTIVES = [
  'belief',
  'belonging',
  'wealth',
  'status',
  'power',
  'revenge',
  'family',
  'order',
  'revenue',
] as const;
export type Motive = (typeof MOTIVES)[number];

export const ROLES = [
  'founder',
  'preacher',
  'recruiter',
  'missionary',
  'organiser',
  'theologian',
  'healer',
  'envoy',
  'spymaster',
  'patron',
  'crier',
] as const;
export type Role = (typeof ROLES)[number];

export interface LoyaltyParts {
  belief: number;
  gratitude: number;
  incentives: number;
  bonds: number;
  grievances: number;
  offers: number;
}

export interface Memory {
  year: number;
  kind: 'grudge' | 'debt' | 'betrayed' | 'slighted' | 'rewarded' | 'protected' | 'grief' | 'persecuted';
  /** Character id the memory is about, if any. */
  about?: string;
  weight: number;
  note?: string;
}

export type CharStatus = 'free' | 'imprisoned' | 'dead' | 'departed';

export interface Character {
  id: string;
  name: string;
  /** Short descriptor, e.g. "dock widow". */
  title: string;
  age: number;
  status: CharStatus;
  deathYear?: number;
  regionId: string;
  nodeId: string;
  cls: ClassName;
  occupation: string;
  persona: Persona;
  stats: Stats;
  dark: DarkTraits;
  vis: Record<DarkName, Visibility>;
  motives: Motive[];
  faithId: string;
  role: Role | null;
  /** 0 member, 1 circle, 2 inner circle, 3 leader. */
  rank: number;
  loyalty: LoyaltyParts;
  kin: string[];
  memory: Memory[];
  /** Years worked closely with the faith's leader (reveals hidden traits). */
  yearsClose: number;
  joinedYear: number;
  imprisonedUntil?: number;
  tags: string[];
  /** Hidden: this character is a planted agent of the given faith. */
  agentOf?: string;
  /** Evidence gathered against this character by the player's investigations, 0..100. */
  evidence?: number;
  /** A missionary's posting: the region they are bound for (or at), and the year they arrived. */
  mission?: { regionId: string; since: number; arrived?: number; /** An envoy sent to a court rather than a missionary posted to win people. */ envoy?: boolean };
  /** Married to this character. */
  spouseId?: string;
  /** Born to these two members of the faith. */
  parents?: string[];
}

// ---------------------------------------------------------------- world
export interface Realm {
  id: string;
  name: string;
  rulerId: string | null;
  churchId: string;
  namingStyle: string;
  /** Ruler's baseline tolerance 0..1 (from traits); scales Heat response. */
  tolerance: number;
  /** Heat toward each movement faith, 0..100. */
  heat: Record<string, number>;
  /** How much the court fears each movement, 0..100, regardless of Heat (see persecution.ts). */
  wary?: Record<string, number>;
  /** Year until which each movement keeps a low profile here (halves visibility, no preaching). */
  lowProfileUntil: Record<string, number>;
  /** Ruler's favour toward each movement, 0..100 (Patronage). */
  favour: Record<string, number>;
  /** How far each movement's tenets have entered law and custom, 0..100 (Influence). */
  influence: Record<string, number>;
  /** The ruler's and church's standing policy toward each movement (utility AI memory). */
  relations: Record<string, Relations>;
  /** Year until which the church is out-giving the movements with charity. */
  churchCharityUntil: number;
  /** Regions where a foreign church has missionaries at work, and until what year. */
  foreignMissions?: Record<string, number>;
  /** Where we proclaim the ruler divine: which ruler, and since when. */
  divine?: Record<string, { rulerId: string; since: number }>;
  stub: boolean;
}

// ---------------------------------------------------------------- ruler and church AI
export const STANCES = ['tolerate', 'tax', 'watch', 'crackdown', 'purge', 'sponsor'] as const;
export type Stance = (typeof STANCES)[number];
export const CHURCH_MOVES = ['ignore', 'denounce', 'outGive', 'coOpt', 'demandPersecution'] as const;
export type ChurchMove = (typeof CHURCH_MOVES)[number];

export interface Relations {
  stance: Stance;
  since: number;
  /** Ruler's trust in the movement, -50..60: quiet years and paid taxes build it, trouble erodes it. */
  trust: number;
  /** Year the church's campaign was last noted in the chronicle. */
  churchSaid?: number;
  /** The Heat level the current stance aims at. Heat above it is trouble the movement caused. */
  heatTarget: number;
  /** Church pressure on the ruler, refreshed by demandPersecution, fading otherwise. */
  lobby: number;
  /** Decaying count of martyrs made in this realm: persecution backlash. */
  martyrs: number;
  churchMove: ChurchMove;
  /** Church's grudge against the movement (founder's apostasy, exposed spies, stolen flock). */
  churchGrudge: number;
  denouncedUntil: number;
}

export function newRelations(heat = 0, grudge = 0): Relations {
  return { stance: 'tolerate', since: 0, trust: 0, heatTarget: heat, lobby: 0, martyrs: 0, churchMove: 'ignore', churchGrudge: grudge, denouncedUntil: -1 };
}

/** Relations of a realm's powers toward a movement (created on first use). */
export function rel(realm: Realm, faithId: string): Relations {
  return (realm.relations[faithId] ??= newRelations(realm.heat[faithId] ?? 0));
}

export interface Region {
  id: string;
  realmId: string;
  name: string;
  terrain: string;
  pop: number;
  nodeIds: string[];
  /** Regions linked by trade routes. */
  trade: string[];
}

export type NodeKind = 'village' | 'quarter' | 'town' | 'estate';
export type LinkType = 'kin' | 'neighbour' | 'trade' | 'guild' | 'patronage';

export interface Needs {
  hunger: number; // 0..1
  insecurity: number; // 0..1
  meaning: number; // 0..1
  status: number; // 0..1
}

export interface NetNode {
  id: string;
  regionId: string;
  name: string;
  kind: NodeKind;
  pop: number;
  classMix: ClassVec;
  personaMix: PersonaVec;
  needs: Needs;
  /** Fraction of each persona slice belonging to each movement faith. Remainder follows the realm church. */
  members: Record<string, PersonaVec>;
  /** Commitment of members of each faith in this node, 0..100. */
  fervor: Record<string, number>;
  /** Temporary pressure from preaching this year (decays). */
  preach: Record<string, number>;
  /** Material help delivered this year (decays), 0..1. */
  relief: Record<string, number>;
}

export interface Link {
  a: string;
  b: string;
  type: LinkType;
  w: number;
}

// ---------------------------------------------------------------- faiths
export type FaithKind = 'church' | 'movement';

export interface Faith {
  id: string;
  name: string;
  memberName: string;
  kind: FaithKind;
  isPlayer: boolean;
  doctrine: Doctrine;
  founding: Doctrine;
  colour: string;
  leaderId: string | null;
  foundedYear: number;
  parentId?: string;
  successions: number;
  /** Church only: home realm. */
  realmId?: string;
  /** AI personality for AI-run movements, 0..1. */
  ai?: { aggression: number; caution: number };
  /** A breakaway's hostility toward the player's faith, 0..100: sister church at 30 or less, hostile at 65+. */
  hostility?: number;
  /** Rival movements bound in a pact against the leader: faith id to the year it was sworn. */
  allies?: Record<string, number>;
  /** Set when this faith was folded into another; it never returns. */
  mergedInto?: string;
  /** Printed teachings in hand, carried into towns by preachers, missionaries and recruiters. */
  tracts?: number;
  /** The rival whose followers the tracts are aimed at, and the aim for our own flock. */
  tractTarget?: string;
  tractAim?: string;
  /** How hard the tract campaign leaned on the flock last year, 0..1. */
  tractForce?: number;
  /** The year a rival's last follower was lost, until it re-emerges. */
  collapsedYear?: number;
  /** A breakaway's home region (where it split from). */
  homeRegionId?: string;
  /** A breakaway that has drifted into a religion of its own and taken its own name. */
  independent?: boolean;
  /** Player faith: grievance each region holds against the leadership (corrected, silenced, unheard). */
  grievance?: Record<string, number>;
  /** Player faith: front organisations by region (year founded) and what each poses as. */
  fronts?: Record<string, number>;
  frontKinds?: Record<string, string>;
  /** Movements only: adopted practices (ids in content/practices.json). */
  practices: string[];
  /** Hidden cost of control, 0..100: exhaustion, fear and doubt nobody voices. */
  strain: number;
  /** Public reputation as a dangerous group, 0..100; fed by ex-members' testimony. */
  notoriety: number;
  /** Ex-members still around to talk about it. */
  apostates: number;
  /** Year grievances were last heard openly (lifts the mask on loyalty). */
  listenedYear?: number;
  /** Player faith: the heir the leader has anointed, if any. */
  heirId?: string;
  /** Year of the last renewal retreat (they lose force if repeated too often). */
  renewedYear?: number;
  /** Year of the last collection (a second one soon after yields little). */
  collectedYear?: number;
  /** Player faith: regions where a festival (fellowship and matchmaking) is under way, until the year. */
  festivals?: Record<string, number>;
  /** Player faith: price level of each ceremony (see rites.ts). */
  fees?: Partial<Record<'marriage' | 'naming' | 'funeral' | 'blessing', 'free' | 'offering' | 'fixed' | 'premium'>>;
  /** Player faith: household decrees in force. */
  decrees?: Partial<Record<'earlyMarriage' | 'arranged' | 'dedication' | 'faithOnly', boolean>>;
  /** Player faith: grades of initiation opened (0..4). */
  degrees?: number;
  /** Player faith: per axis, how far drift has been chronicled (1: noticeable, 2: far). */
  driftNoted?: Partial<Record<Axis, number>>;
  /** Player faith: drift band chronicled so far (1: 15%, 2: 30%). */
  driftBand?: number;
  /** Named beliefs: founding tenets and endorsed visions. */
  tenets: Tenet[];
  /** Successions the faith came through whole (Endurance). */
  endured?: number;
  /** Player faith: consecutive years each realm's ruler has been won over (Patronage). */
  patronYears?: Record<string, number>;
  /** Player faith: grip on each realm's court, 0..100 (State capture). */
  capture?: Record<string, number>;
  /** Player faith: years a believer has ruled each realm with the court held (State capture). */
  heldYears?: Record<string, number>;
  /** Player faith: each region's local practice, as an offset from the doctrine. */
  local?: Record<string, Partial<Doctrine>>;
  /** Player faith: tension between each regional variant and the centre, 0..120. */
  variantTension?: Record<string, number>;
  /** Player faith: regions whose variant has been recognised. */
  recognised?: string[];
  /** Player faith: chronicled variant level per region (1 formed, 2 warning). */
  variantNoted?: Record<string, number>;
  /** A vision awaiting the leadership's answer (player faith). */
  vision?: Vision;
  /** The faith's mark: a shape holding an inner mark (see symbols.ts). */
  symbol?: FaithSymbol;
  /** A breakaway the leadership must decide to stay against or follow (see split.ts). */
  split?: { newId: string; year: number; cause: string };
  /** An authored event awaiting the leadership's answer (player faith). */
  event?: PendingEvent;
  /** Player faith: how each social group feels about us (see groups.ts). */
  groups?: GroupsState;
  /** Player faith: formations that have emerged, and how the leadership answered. */
  formations?: Record<string, { state: string; year: number; leaderId?: string }>;
  /** Player faith: pressure building toward each formation. */
  pressure?: Record<string, number>;
  /** Player faith: the extremist wing, a visible hardline faction. */
  wing?: { strength: number; leaderId?: string; dealtYear?: number; /** Hidden: how close the court is to connecting the wing's work to us. */ exposure?: number };
}

export interface GroupsState {
  /** Openness (+) or hostility (-) toward the faith, -40..40. Moves toward a target each year. */
  mood: Record<string, number>;
  /** Groups that have converted in numbers (first crossing is reported). */
  converted: Record<string, boolean>;
  /** Group the faith is identified with, if one dominates the membership. */
  coded?: string;
  /** Upliftment promised to a group (year) and how much of it has been delivered, 0..100. */
  offered: Record<string, number>;
  delivered: Record<string, number>;
  /** Year each group last counter-mobilised. */
  counter: Record<string, number>;
  /** Leader conversions: the notable who brought a block, and the nodes that followed. */
  blocks: { charId: string; nodeIds: string[]; year: number; gone?: boolean }[];
}

export interface PendingEvent {
  id: string;
  year: number;
  /** Focus of the event: who, region, realm, rival. */
  refs: Record<string, string>;
}

export interface ActiveGoal {
  eventId: string;
  goalId: string;
  set: number;
  until: number;
  refs: Record<string, string>;
  /** Our share of the focus region when the goal was set. */
  base?: number;
}

export interface EventsState {
  /** Year each event last fired. */
  seen: Record<string, number>;
  /** Follow-ups waiting to fire. */
  queue: { id: string; year: number; refs: Record<string, string> }[];
  goals: ActiveGoal[];
  /** The scripted opening arc has been queued. */
  opened?: boolean;
}

export interface Tenet {
  text: string;
  year: number;
  /** Kept by those who wish, not required of all. */
  optional?: boolean;
  seerId?: string;
}

export type VisionResponse = 'endorse' | 'optional' | 'suppress';

export interface Vision {
  seerId: string;
  year: number;
  kind: 'tenet' | 'practice';
  /** Tenet visions: the axis and direction it moves doctrine, and its words. */
  axis?: Axis;
  dir?: 1 | -1;
  tenet?: string;
  /** Practice visions: the practice called for. */
  practice?: string;
}

// ---------------------------------------------------------------- institutions
export const INSTITUTION_TYPES = ['meetingHouse', 'temple', 'seminary', 'granary', 'school'] as const;
export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

export interface Institution {
  id: string;
  type: InstitutionType;
  regionId: string;
  faithId: string;
  staffId: string | null;
  /** 0..100. Falls when upkeep goes unpaid, staff are missing or Heat is high; lost at 0. */
  stability: number;
  builtYear: number;
}

export const VICTORY_PATHS = ['dominance', 'patronage', 'endurance', 'influence', 'fidelity', 'capture'] as const;
export type VictoryPath = (typeof VICTORY_PATHS)[number];
export type CampaignLength = 'campaign1' | 'long';

export interface Settings {
  victory: VictoryPath;
  length: CampaignLength;
  maxYears: number;
  enduranceTarget: number;
  /** Years a ruler must stay won over for Patronage. */
  patronageYears: number;
  /** Years a believing ruler and a firm grip on the court must last for State capture. */
  captureYears?: number;
  /** Name culture the world was generated in. */
  culture?: string;
  /** The victory path has been switched once (it may be done only once). */
  switched?: boolean;
}

// ---------------------------------------------------------------- log
export type SimEventKind =
  | 'founding'
  | 'drift'
  | 'capture'
  | 'front'
  | 'variant'
  | 'vision'
  | 'action'
  | 'growth'
  | 'newRegion'
  | 'heat'
  | 'policy'
  | 'church'
  | 'investigate'
  | 'crackdown'
  | 'purge'
  | 'arrest'
  | 'release'
  | 'martyr'
  | 'death'
  | 'betrayal'
  | 'reveal'
  | 'hint'
  | 'newCharacter'
  | 'succession'
  | 'loyaltyWarning'
  | 'bribe'
  | 'gameOver'
  | 'rival'
  | 'poach'
  | 'schism'
  | 'contested'
  | 'interregnum'
  | 'institution'
  | 'clue'
  | 'exposed'
  | 'accused'
  | 'favour'
  | 'influence'
  | 'practice'
  | 'testimony'
  | 'exodus'
  | 'zeal'
  | 'strain'
  | 'treasury'
  | 'event'
  | 'goal'
  | 'group'
  | 'wing'
  | 'mission'
  | 'divine'
  | 'split'
  | 'smear'
  | 'strike'
  | 'household'
  | 'rites'
  | 'alliance'
  | 'persecution'
  | 'formation'

export interface SimEvent {
  year: number;
  kind: SimEventKind;
  /** Slot values for text templates. Character/region ids go in refs. */
  data: Record<string, string | number>;
  /** Entity references, e.g. { who: 'c3', where: 'merrow' }. */
  refs?: Record<string, string>;
  /** Rendered chronicle text (filled by the text layer when the event is shown). */
  text?: string;
}

export interface YearStats {
  year: number;
  followers: number;
  fervor: number;
  coin: number;
  maxHeat: number;
  heat: Record<string, number>;
  regionsPresent: number;
  /** Coin in and out this year, by category. */
  accounts?: Record<string, number>;
}

export type Outcome =
  | { kind: 'crushed'; reason: string }
  | { kind: 'dissolved'; reason: string }
  | { kind: 'fractured'; reason: string }
  | { kind: 'dominance'; reason: string }
  | { kind: 'endurance'; reason: string }
  | { kind: 'patronage'; reason: string }
  | { kind: 'influence'; reason: string }
  | { kind: 'fidelity'; reason: string }
  | { kind: 'capture'; reason: string }
  | { kind: 'timeout'; reason: string };

export interface Family {
  a: string;
  b: string;
  since: number;
  /** Birth years of children not yet grown. */
  kids: number[];
  /** Birth years of children who have come of age. */
  grown?: number[];
}

export interface GameState {
  version: number;
  seed: string;
  year: number;
  startYear: number;
  rng: RngState;
  /** Separate stream for text variety so wording never changes the simulation. */
  textRng: RngState;
  realms: Realm[];
  regions: Region[];
  nodes: NetNode[];
  links: Link[];
  faiths: Faith[];
  playerFaithId: string;
  characters: Character[];
  institutions: Institution[];
  /** Married couples and their children (see households.ts). */
  families?: Family[];
  settings: Settings;
  coin: number;
  /** This year's coin flows by category (reset each year, copied into history). */
  accounts: Record<string, number>;
  log: SimEvent[];
  history: YearStats[];
  counters: {
    lowFervorYears: number;
    betrayals: number;
    nextId: number;
    /** Consecutive years the faith has had no leader (failed succession). */
    interregnum: number;
    testimonies: number;
    exoduses: number;
  };
  outcome: Outcome | null;
  /** Authored event deck state (absent in old saves). */
  events?: EventsState;
}

// ---------------------------------------------------------------- selectors

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function personaIndex(p: Persona): number {
  return PERSONAS.indexOf(p);
}

export function faithById(s: GameState, id: string): Faith {
  const f = s.faiths.find((x) => x.id === id);
  if (!f) throw new Error(`No faith ${id}`);
  return f;
}

export function playerFaith(s: GameState): Faith {
  return faithById(s, s.playerFaithId);
}

export function charById(s: GameState, id: string | null | undefined): Character | undefined {
  if (!id) return undefined;
  return s.characters.find((c) => c.id === id);
}

export function regionById(s: GameState, id: string): Region {
  const r = s.regions.find((x) => x.id === id);
  if (!r) throw new Error(`No region ${id}`);
  return r;
}

export function realmById(s: GameState, id: string): Realm {
  const r = s.realms.find((x) => x.id === id);
  if (!r) throw new Error(`No realm ${id}`);
  return r;
}

export function nodeById(s: GameState, id: string): NetNode {
  const n = s.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`No node ${id}`);
  return n;
}

export function realmOfNode(s: GameState, n: NetNode): Realm {
  return realmById(s, regionById(s, n.regionId).realmId);
}

/** Share (0..1) of a node's whole population in a movement faith. */
export function nodeShare(n: NetNode, faithId: string): number {
  const m = n.members[faithId];
  if (!m) return 0;
  let s = 0;
  for (let i = 0; i < m.length; i++) s += m[i] * n.personaMix[i];
  return s;
}

export function nodeFollowers(n: NetNode, faithId: string): number {
  return nodeShare(n, faithId) * n.pop;
}

export function followers(s: GameState, faithId: string): number {
  let t = 0;
  for (const n of s.nodes) t += nodeFollowers(n, faithId);
  return t;
}

/** Follower-weighted mean of node fervor. */
export function fervor(s: GameState, faithId: string): number {
  let w = 0;
  let t = 0;
  for (const n of s.nodes) {
    const f = nodeFollowers(n, faithId);
    w += f;
    t += f * (n.fervor[faithId] ?? 0);
  }
  return w > 0 ? t / w : 0;
}

export function regionFollowers(s: GameState, regionId: string, faithId: string): number {
  let t = 0;
  for (const id of regionById(s, regionId).nodeIds) t += nodeFollowers(nodeById(s, id), faithId);
  return t;
}

export function heatOf(s: GameState, realmId: string, faithId = s.playerFaithId): number {
  return realmById(s, realmId).heat[faithId] ?? 0;
}

export function membersOf(s: GameState, faithId: string): Character[] {
  return s.characters.filter((c) => c.faithId === faithId && c.status !== 'dead' && c.status !== 'departed');
}

export function activeMembers(s: GameState, faithId: string): Character[] {
  return s.characters.filter((c) => c.faithId === faithId && c.status === 'free');
}

export function newId(s: GameState, prefix: string): string {
  return `${prefix}${s.counters.nextId++}`;
}

/** Euclidean drift between two doctrines, as a percentage of the max possible distance. */
export function drift(a: Doctrine, b: Doctrine): number {
  let d = 0;
  for (const ax of AXES) d += (a[ax] - b[ax]) ** 2;
  return (Math.sqrt(d) / Math.sqrt(AXES.length * 400)) * 100;
}

export type CoinCategory =
  | 'tithes' | 'organisers' | 'patrons' | 'giving' | 'sponsor'
  | 'stipends' | 'care' | 'upkeep' | 'building' | 'practices' | 'alms' | 'rewards' | 'levy' | 'theft' | 'court' | 'retreats' | 'council' | 'visits' | 'fronts' | 'events' | 'uplift' | 'offerings' | 'collection' | 'rites' | 'degrees';

/** Every change to the treasury goes through here, so the year's accounts add up. Never takes coin below 0. */
export function coinFlow(s: GameState, cat: CoinCategory, amount: number): number {
  const a = amount < 0 ? -Math.min(s.coin, -amount) : amount;
  s.coin = Math.round((s.coin + a) * 10) / 10;
  s.accounts[cat] = Math.round(((s.accounts[cat] ?? 0) + a) * 10) / 10;
  return a;
}
