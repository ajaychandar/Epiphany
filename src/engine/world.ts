// World generation: realms, regions, network nodes, churches and the
// Campaign 1 cast. Uses a dedicated world RNG stream so the same seed
// always reproduces the same map and names.

import { seedNotables } from './groups';
import { symbolFor, type FaithSymbol } from './symbols';
import { loadContent, type Content, type RegionSpec } from './content';
import { makeCharacter, castCharacter } from './characters';
import { NameGen } from './names';
import { buildLinks } from './network';
import { Rng } from './rng';
import {
  CLASSES,
  PERSONAS,
  SAVE_VERSION,
  clamp,
  type ClassName,
  type Faith,
  type GameState,
  type NetNode,
  type NodeKind,
  type Realm,
  type Region,
  type CampaignLength,
  type VictoryPath,
  newRelations,
} from './state';

const KIND_SIZE: Record<NodeKind, number> = { town: 1.6, quarter: 1.0, village: 0.8, estate: 0.45 };

/** Class emphasis: a node tagged "poor" is mostly poor, etc. */
function classTilt(cls: ClassName): number[] {
  const i = CLASSES.indexOf(cls);
  return CLASSES.map((_, j) => [2.2, 1.4, 0.7, 0.35, 0.2][Math.abs(i - j)]);
}

/** Persona tilt by class: the poor struggle, the rich seek status and are pragmatic. */
const CLASS_PERSONA_TILT: number[][] = [
  // seeker struggler skeptic trad status zealot pragmatist
  [0.9, 1.8, 0.6, 0.9, 0.4, 1.3, 0.8], // destitute
  [1.0, 1.3, 0.8, 1.1, 0.7, 1.1, 0.9], // poor
  [1.1, 0.8, 1.2, 1.0, 1.0, 0.9, 1.1], // middling
  [1.0, 0.4, 1.3, 0.9, 1.6, 0.7, 1.3], // wealthy
  [0.8, 0.2, 1.2, 1.1, 1.9, 0.6, 1.4], // elite
];

function normalise(v: number[]): number[] {
  const s = v.reduce((a, b) => a + b, 0);
  return v.map((x) => x / s);
}

function round(v: number[], d = 4): number[] {
  const f = 10 ** d;
  return v.map((x) => Math.round(x * f) / f);
}

function makeNodes(rng: Rng, names: NameGen, content: Content, realmStyle: string, spec: RegionSpec): NetNode[] {
  const style = content.names[realmStyle];
  const specs =
    spec.nodes ??
    Array.from({ length: spec.nodeCount ?? 4 }, (_, i) => {
      const urban = spec.terrain === 'port' || spec.terrain === 'capital';
      const kind: NodeKind = i === 0 ? 'town' : urban ? 'quarter' : 'village';
      const cls = rng.weighted(CLASSES as unknown as ClassName[], (c) => spec.classMix[CLASSES.indexOf(c)])!;
      return { name: undefined as string | undefined, kind, class: i === 0 ? ('middling' as ClassName) : cls };
    });
  const sizes = specs.map((n) => KIND_SIZE[n.kind] * rng.range(0.7, 1.3));
  const total = sizes.reduce((a, b) => a + b, 0);
  return specs.map((n, i) => {
    const classMix = round(normalise(spec.classMix.map((c, j) => c * classTilt(n.class)[j])));
    const tilt = classMix.reduce(
      (acc, share, ci) => acc.map((a, pi) => a + share * CLASS_PERSONA_TILT[ci][pi]),
      PERSONAS.map(() => 0),
    );
    // Heterogeneity: each node's persona mix is the region's, tilted by class and jittered.
    const personaMix = round(normalise(spec.personaMix.map((p, j) => p * tilt[j] * rng.range(0.7, 1.4))));
    const poorness = classMix[0] + classMix[1];
    const name = n.name ?? names.place(style);
    if (n.name) names.reserve(n.name);
    return {
      id: `${spec.id}:${i}`,
      regionId: spec.id,
      name,
      kind: n.kind,
      pop: Math.round((spec.pop * sizes[i]) / total),
      classMix,
      personaMix,
      needs: {
        hunger: +clamp(spec.needs.hunger * (0.55 + poorness * 0.7) + rng.gauss() * 0.05, 0, 1).toFixed(3),
        insecurity: +clamp(spec.needs.insecurity + rng.gauss() * 0.06, 0, 1).toFixed(3),
        meaning: +clamp(spec.needs.meaning + rng.gauss() * 0.06, 0, 1).toFixed(3),
        status: +clamp(spec.needs.status * (0.6 + (classMix[2] + classMix[3]) * 1.2), 0, 1).toFixed(3),
      },
      members: {},
      fervor: {},
      preach: {},
      relief: {},
    };
  });
}

export interface NewGameOptions {
  seed: string;
  /** Override the player faith's name and doctrine (from the founding screen). */
  faithName?: string;
  memberName?: string;
  colour?: string;
  doctrine?: Faith['doctrine'];
  victory?: VictoryPath;
  length?: CampaignLength;
  /** Practices the faith starts with (default: the campaign's). */
  practices?: string[];
  /** Name culture (content/cultures.json); default 'invented'. */
  culture?: string;
  /** The faith's symbol (default: drawn from the seed). */
  symbol?: FaithSymbol;
}

export function createGame(opts: NewGameOptions): GameState {
  const content = loadContent();
  const camp = content.campaign;
  const worldRng = Rng.derive(opts.seed, 'world');
  const names = new NameGen(worldRng);
  const s: GameState = {
    version: SAVE_VERSION,
    seed: opts.seed,
    year: camp.startYear,
    startYear: camp.startYear,
    rng: Rng.derive(opts.seed, 'game').state,
    textRng: Rng.derive(opts.seed, 'text').state,
    realms: [],
    regions: [],
    nodes: [],
    links: [],
    faiths: [],
    playerFaithId: camp.faith.id,
    characters: [],
    institutions: [],
    settings: {
      victory: opts.victory ?? 'endurance',
      length: opts.length ?? 'campaign1',
      maxYears: camp.lengths[opts.length ?? 'campaign1'],
      culture: opts.culture ?? 'invented',
      enduranceTarget: camp.victoryPaths.endurance[opts.length ?? 'campaign1'],
      patronageYears: camp.victoryPaths.patronageYears[opts.length ?? 'campaign1'],
      captureYears: camp.victoryPaths.captureYears[opts.length ?? 'campaign1'],
    },
    coin: camp.coin,
    accounts: {},
    log: [],
    history: [],
    counters: { lowFervorYears: 0, betrayals: 0, nextId: 1, interregnum: 0, testimonies: 0, exoduses: 0 },
    outcome: null,
  };
  for (const c of camp.cast) names.reserve(c.name);
  for (const r of camp.rivals) names.reserve(r.leader.name);

  const specs = new Map<string, RegionSpec>();
  for (const rs of content.realms) {
    const realm: Realm = {
      id: rs.id,
      name: rs.name,
      rulerId: null,
      churchId: rs.church.id,
      namingStyle: rs.namingStyle,
      tolerance: rs.tolerance,
      heat: {},
      lowProfileUntil: {},
      favour: {},
      influence: {},
      relations: {},
      churchCharityUntil: -1,
      stub: rs.stub,
    };
    s.realms.push(realm);
    s.faiths.push({
      id: rs.church.id,
      name: rs.church.name,
      memberName: rs.church.memberName,
      kind: 'church',
      isPlayer: false,
      doctrine: { ...rs.church.doctrine },
      founding: { ...rs.church.doctrine },
      colour: rs.church.colour,
      leaderId: rs.church.leader ?? null,
      foundedYear: -300,
      successions: 0,
      realmId: rs.id,
      practices: [],
      tenets: [],
      strain: 0,
      notoriety: 0,
      apostates: 0,
    });
    for (const g of rs.regions) {
      specs.set(g.id, g);
      const nodes = makeNodes(worldRng, names, content, rs.namingStyle, g);
      const region: Region = {
        id: g.id,
        realmId: rs.id,
        name: g.name,
        terrain: g.terrain,
        pop: g.pop,
        nodeIds: nodes.map((n) => n.id),
        trade: [...g.trade],
      };
      s.regions.push(region);
      s.nodes.push(...nodes);
    }
  }
  // Make trade routes symmetric.
  for (const r of s.regions) for (const t of r.trade) {
    const o = s.regions.find((x) => x.id === t)!;
    if (!o.trade.includes(r.id)) o.trade.push(r.id);
  }
  s.links = buildLinks(worldRng, s.regions, s.nodes, specs);

  // Player faith.
  const doctrine = opts.doctrine ?? camp.faith.doctrine;
  s.faiths.push({
    id: camp.faith.id,
    name: opts.faithName ?? camp.faith.name,
    memberName: opts.memberName ?? camp.faith.memberName,
    kind: 'movement',
    isPlayer: true,
    doctrine: { ...doctrine },
    founding: { ...doctrine },
    colour: opts.colour ?? camp.faith.colour,
    leaderId: null,
    foundedYear: camp.startYear,
    successions: 0,
    practices: [...(opts.practices ?? camp.faith.practices ?? [])],
    tenets: (camp.faith.tenets ?? []).map((text) => ({ text, year: 0 })),
    strain: 0,
    notoriety: 0,
    apostates: 0,
  });

  // Rival movements.
  for (const r of camp.rivals)
    s.faiths.push({
      id: r.faith.id,
      name: r.faith.name,
      memberName: r.faith.memberName,
      kind: 'movement',
      isPlayer: false,
      doctrine: { ...r.faith.doctrine },
      founding: { ...r.faith.doctrine },
      colour: r.faith.colour,
      leaderId: r.leader.id,
      foundedYear: camp.startYear - 2,
      successions: 0,
      ai: { ...r.traits },
      practices: [...(r.faith.practices ?? [])],
      tenets: [],
      strain: 0,
      notoriety: 0,
      apostates: 0,
    });

  // Cast.
  for (const c of [...camp.cast, ...camp.rivals.map((r) => r.leader)]) {
    const region = s.regions.find((r) => r.id === c.region)!;
    const node = region.nodeIds.map((id) => s.nodes.find((n) => n.id === id)!).find((n) => n.name === c.node)!;
    const faithId = c.faith === 'player' ? camp.faith.id : c.faith;
    s.characters.push(castCharacter(c, node, faithId, camp.startYear));
    if (c.tags.includes('founder')) s.faiths.find((f) => f.id === faithId)!.leaderId = c.id;
    if (c.tags.includes('ruler')) s.realms.find((r) => r.id === region.realmId)!.rulerId = c.id;
  }
  // Generated rulers for stub realms.
  for (const rs of content.realms) {
    if (typeof rs.ruler === 'string') continue;
    const realm = s.realms.find((r) => r.id === rs.id)!;
    const region = s.regions.find((r) => r.realmId === rs.id)!;
    const node = s.nodes.find((n) => n.id === region.nodeIds[0])!;
    const ruler = makeCharacter(s, worldRng, names, content, {
      regionId: region.id,
      nodeId: node.id,
      cls: rs.ruler.cls,
      persona: worldRng.pick(['pragmatist', 'traditionalist', 'statusSeeker'] as const),
      faithId: rs.church.id,
      age: worldRng.int(30, 65),
      idPrefix: 'r',
    });
    ruler.title = `${rs.ruler.title} of ${rs.name.replace(/^the /, '')}`;
    ruler.occupation = 'ruler';
    ruler.rank = 3;
    ruler.tags.push('ruler');
    s.characters.push(ruler);
    realm.rulerId = ruler.id;
  }

  // Chiefs, headmen and stewards the faith can win over (their own random stream).
  seedNotables(s, content);
  for (const f of s.faiths) f.symbol = f.isPlayer && opts.symbol ? { ...opts.symbol } : symbolFor(opts.seed, f.id);

  // Seed followers and heat.
  const pf = s.faiths.find((f) => f.isPlayer)!;
  const seeds = [{ id: pf.id, list: camp.seedFollowers }, ...camp.rivals.map((r) => ({ id: r.faith.id, list: r.seedFollowers }))];
  for (const { id, list } of seeds) {
    for (const n of s.nodes) {
      n.members[id] = PERSONAS.map(() => 0);
      n.fervor[id] = 0;
    }
    for (const sf of list) {
      const region = s.regions.find((r) => r.id === sf.region)!;
      const node = region.nodeIds.map((nid) => s.nodes.find((n) => n.id === nid)!).find((n) => n.name === sf.node)!;
      seedMembers(node, id, sf.count, content);
      node.fervor[id] = sf.fervor;
    }
    for (const r of s.realms) {
      r.heat[id] ??= 0;
      r.favour[id] = 0;
      r.influence[id] = 0;
    }
  }
  for (const [realmId, h] of Object.entries(camp.heat)) s.realms.find((r) => r.id === realmId)!.heat[pf.id] = h;
  for (const r of s.realms)
    for (const { id } of seeds) {
      r.relations[id] = newRelations(r.heat[id] ?? 0, id === pf.id ? (camp.churchGrudge?.[r.id] ?? 0) : 0);
      const st = camp.startStance?.[r.id];
      if (id === pf.id && st) r.relations[id].stance = st;
    }
  if (opts.culture && opts.culture !== 'invented') renameWorld(s, content, opts.culture, Rng.derive(opts.seed, 'culture'));
  return s;
}

/** Place `count` early adopters in a node, favouring personas with low thresholds. */
export function seedMembers(node: NetNode, faithId: string, count: number, content: Content) {
  const weights = PERSONAS.map((p, i) => node.personaMix[i] / (content.personas[p].threshold + 0.02));
  const wsum = weights.reduce((a, b) => a + b, 0);
  const m = node.members[faithId] ?? PERSONAS.map(() => 0);
  PERSONAS.forEach((_, i) => {
    const people = (count * weights[i]) / wsum;
    const slice = node.pop * node.personaMix[i];
    if (slice > 0) m[i] = clamp(m[i] + people / slice, 0, 1);
  });
  node.members[faithId] = m;
}

/**
 * Rename every realm, region, place and person in a name culture. Realms take
 * the culture's styles in turn; later characters follow their realm's style.
 * Titles that mention an old name are rewritten. Descriptive places ("the Docks")
 * keep their names.
 */
export function renameWorld(s: GameState, content: Content, culture: string, rng: Rng) {
  const spec = content.cultures[culture];
  if (!spec || !spec.styleIds.length) return;
  const names = new NameGen(rng);
  const swaps: [string, string][] = [];
  s.realms.forEach((realm, i) => {
    const styleId = spec.styleIds[i % spec.styleIds.length];
    const style = content.names[styleId];
    realm.namingStyle = styleId;
    const rs = content.realms.find((r) => r.id === realm.id)!;
    // A realm takes a one-word place name (the Duchy of Rampur), where the style has one.
    const joined = (style.placeFormats ?? []).filter((f) => /^\{root\}[^\s{]+$/.test(f));
    const place = joined.length ? names.place({ ...style, placeFormats: joined }) : names.place(style);
    const [pre, post] = rs.nameTemplate.split('{place}');
    const oldPlace = realm.name.startsWith(pre) && realm.name.endsWith(post) ? realm.name.slice(pre.length, realm.name.length - post.length) : '';
    if (oldPlace) swaps.push([oldPlace, place]);
    realm.name = rs.nameTemplate.replace('{place}', place);
    const ruler = s.characters.find((c) => c.id === realm.rulerId);
    if (ruler && rs.ruler && typeof rs.ruler === 'object') ruler.title = `${rs.ruler.title} of ${place}`;
  });
  const styleOfRegion = (regionId: string) => content.names[s.realms.find((r) => r.id === s.regions.find((g) => g.id === regionId)!.realmId)!.namingStyle];
  for (const region of s.regions) {
    const fresh = names.place(styleOfRegion(region.id));
    swaps.push([region.name, fresh]);
    const first = region.name.split(' ')[0];
    if (first !== region.name && first.length > 3) swaps.push([first, fresh]);
    region.name = fresh;
  }
  for (const n of s.nodes)
    if (!/^the /i.test(n.name)) {
      const fresh = names.place(styleOfRegion(n.regionId));
      swaps.push([n.name, fresh]);
      n.name = fresh;
    }
  const genders = new Map(content.campaign.cast.map((k) => [k.id, k.gender]));
  for (const c of s.characters) {
    const fresh = names.person(styleOfRegion(c.regionId), genders.get(c.id));
    swaps.push([c.name, fresh]);
    c.name = fresh;
  }
  // Longest first, so "Hollin Reach" is replaced before "Hollin".
  swaps.sort((a, b) => b[0].length - a[0].length);
  const rewrite = (t: string) => swaps.reduce((acc, [o, nw]) => acc.split(o).join(nw), t);
  for (const c of s.characters) c.title = rewrite(c.title);
}
