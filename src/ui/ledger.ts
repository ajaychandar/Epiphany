import { CEREMONIES, CEREMONY_LABEL, DECREES, DECREE_LABEL, DEGREES, LEVEL_LABEL, decreeOn, feeOf, riteCounts } from '../engine/rites';
import { wariWord, wariness } from '../engine/persecution';
import { ROLE_INFO, ROLE_ORDER, fitWord, roleFit, suggestRole } from '../engine/roles';
import { type Ltv, characterLtv, householdLtv, ltvText, nodeLtv, round } from '../engine/ltv';
import { belongingOf, families, spouseNote } from '../engine/households';
// The Ledger: Faith, People, Realms tabs.

import { connectorScore } from '../engine/network';
import { blockNodes, blockOf, codedAs, groupRows } from '../engine/groups';
import { formationRows } from '../engine/formations';
import { charById as charByIdState } from '../engine/state';
import { activeGoals } from '../engine/events';
import { fillSlots, plain } from '../text/templates';
import { statLabel, traitHint } from '../engine/characters';
import { STATS } from '../engine/state';
import {
  AXES,
  CLASSES,
  PERSONAS,
  type Axis,
  type Faith,
  
  nodeShare,
  realmOfNode,
  drift,
  fervor,
  followers,
  heatOf,
  nodeFollowers,
  playerFaith,
  regionFollowers,
  type Character,
  type GameState,
  type Role,
} from '../engine/state';
import { AXIS_LABEL } from './founding';
import { holdingPower, memberWish, strongestPulls } from '../engine/doctrine';
import { VARIANTS, variantRows } from '../engine/variants';
import { CONTROL_DIMS, loadContent } from '../engine/content';
import { controlProfile, strainBand } from '../engine/control';
import { careCost, collection, courtCost, reach, stipends } from '../engine/economy';
import { appealDelta } from '../engine/personas';
import { exposureBand } from '../engine/strike';
import { hasFront } from '../engine/fronts';
import { seenLoyalty } from '../engine/practices';
import { rulerView } from '../ai/utility';
import { dangers, favourCeiling, victoryProgress } from '../engine/victory';
import { believerRules, envoysAt } from '../engine/capture';
import { KIN, disposition } from '../engine/kin';
import { h, renamer, select, sub, symbolEl } from './dom';

export type LedgerTab = 'faith' | 'people' | 'realms' | 'rivals';

function renderVariants(s: GameState): HTMLElement {
  const f = playerFaith(s);
  const rows = variantRows(s, loadContent(), f);
  return h(
    'div',
    {},
    h('h3', {}, 'Regional practice'),
    rows.length
      ? h(
          'table',
          {},
          h('tr', {}, h('th', {}, 'Where'), h('th', {}, 'Apart'), h('th', {}, 'Tension'), h('th', {}, '')),
          ...rows.map((r) =>
            h(
              'tr',
              {},
              h('td', {}, r.gap >= VARIANTS.variantAt ? r.name : s.regions.find((x) => x.id === r.regionId)!.name),
              h('td', {}, `${r.gap.toFixed(0)}%`),
              h('td', {}, `${Math.round(r.tension)}${r.tension >= VARIANTS.warnAt ? ' (warning signs)' : ''}`),
              h('td', { class: 'sub' }, [r.recognised ? 'recognised' : '', r.shift ? `leans toward ${r.shift}` : '', (f.grievance?.[r.regionId] ?? 0) >= 10 ? `grievance ${Math.round(f.grievance![r.regionId])}` : ''].filter(Boolean).join('; ')),
            ),
          ),
        )
      : h('p', { class: 'note' }, 'Too few followers anywhere to keep the faith their own way.'),
    h('p', { class: 'note' }, `A region far from the leader's seat drifts toward what its members want and the customs of its church. Past ${VARIANTS.variantAt}% apart it is a variant; at tension ${VARIANTS.splitAt}, with a local leader, it may break away. How it leaves depends on how it was treated: a recognised region leaves as a sister church; one corrected, silenced and unheard (grievance) leaves hostile.`),
  );
}

function renderDoctrine(s: GameState): HTMLElement {
  const f = playerFaith(s);
  const C = loadContent();
  const wish = memberWish(s, C, f);
  const hold = holdingPower(s, C, f);
  const pulls = strongestPulls(s, C, f);
  const want = (ax: Axis) => (wish.strength[ax] < 0.03 ? '' : String(Math.round(wish.target[ax])));
  return h(
    'div',
    {},
    h(
      'table',
      { class: 'doctrine' },
      h('tr', {}, h('th', {}, 'Axis'), h('th', {}, 'Now'), h('th', {}, 'Founding'), h('th', {}, 'Members want')),
      ...AXES.map((ax) =>
        h('tr', {}, h('td', {}, AXIS_LABEL[ax][0]), h('td', {}, String(Math.round(f.doctrine[ax]))), h('td', {}, String(f.founding[ax])), h('td', { class: 'sub' }, want(ax))),
      ),
    ),
    h(
      'p',
      { class: 'note' },
      pulls.length ? `The faithful are pulling toward ${pulls.map((p) => C.drift[p.axis][p.dir]).join('; ')}. ` : 'The faithful are content with the teaching as it stands. ',
      `Hold on the creed ${Math.round(hold.total * 100)}%` +
        (hold.parts.filter((p) => p.value >= 0.03).length ? ` (${hold.parts.filter((p) => p.value >= 0.03).map((p) => p.label).join(', ')})` : '') +
        (hold.parts.some((p) => p.value <= -0.03) ? `; ongoing prophecy keeps it fluid` : '') +
        `. Devout members resent drift past 12%.`,
    ),
  );
}

/** Scenario aims set by events: what we promised and how long is left. */
/** Who we are seen as, and how each social group feels about us. */
function renderGroups(s: GameState): HTMLElement {
  const f = playerFaith(s);
  const C = loadContent();
  const rows = groupRows(s, C, f).sort((a, b) => b.members - a.members);
  const seen = codedAs(C, f);
  const word = (m: number) => (m >= 15 ? 'warm' : m >= 5 ? 'open' : m > -5 ? 'neutral' : m > -15 ? 'wary' : 'hostile');
  return h(
    'details',
    { class: 'towns' },
    h('summary', {}, `Groups${seen ? ` — seen as ${seen}` : ''}`),
    sub('Each group is a class in town or country. When one converts, its allies warm and its rivals push back; the group that dominates our meetings colours how everyone sees us.'),
    h(
      'table',
      {},
      h('tr', {}, h('th', {}, 'Group'), h('th', {}, 'Ours'), h('th', {}, 'Share'), h('th', {}, 'Feeling'), h('th', {}, 'Promises')),
      ...rows.map((r) =>
        h('tr', {}, h('td', {}, r.label, r.converted ? ' ✓' : ''), h('td', {}, Math.round(r.members).toLocaleString()), h('td', {}, `${(r.share * 100).toFixed(0)}%`), h('td', {}, word(r.mood)), h('td', {}, r.offered ? `${Math.round(r.delivered)}% kept` : '')),
      ),
    ),
  );
}

/** What is forming among the faithful, what has formed, and the hardline wing. */
function renderFormations(s: GameState): HTMLElement | null {
  const f = playerFaith(s);
  const C = loadContent();
  const rows = formationRows(C, f).filter((r) => r.state || r.pressure >= 0.5);
  const w = f.wing;
  if (!rows.length && !(w && w.strength >= 5)) return null;
  const leader = w?.leaderId ? charByIdState(s, w.leaderId) : undefined;
  const band = (x: number) => (x >= 40 ? 'strong' : x >= 20 ? 'organised' : 'a murmur');
  return h(
    'div',
    {},
    h('h3', {}, 'Forming among us'),
    h(
      'ul',
      {},
      ...rows.map((r) => h('li', {}, h('strong', {}, r.label), r.state ? ` — ${r.state}${r.leaderId ? ` (under ${charByIdState(s, r.leaderId)?.name ?? 'someone'})` : ''}` : ` — pressure ${Math.round(Math.min(1, r.pressure) * 100)}% of what it takes`)),
      w && w.strength >= 5
        ? h('li', {}, h('strong', {}, 'Extremist wing'), ` — ${band(w.strength)} (${Math.round(w.strength)}/100)${leader ? `, led by ${leader.name}` : ''}. ${w.strength >= 40 ? 'It is beginning to strike.' : w.strength >= 25 ? 'It is meeting apart.' : ''}${w.exposure ? ` Talk linking its work to us: ${exposureBand(w.exposure)}.` : ''}`)
        : null,
    ),
  );
}

function renderGoals(s: GameState): HTMLElement | null {
  const goals = activeGoals(s, loadContent());
  if (!goals.length) return null;
  return h(
    'div',
    {},
    h('h3', {}, 'Aims'),
    h('ul', {}, ...goals.map((g) => h('li', {}, plain(fillSlots(s, g.text, g.refs)), h('span', { class: 'sub' }, ` (${g.left} year${g.left === 1 ? '' : 's'} left)`)))),
  );
}

export function renderFaith(s: GameState): HTMLElement {
  const f = playerFaith(s);
  return h(
    'div',
    { class: 'ledger' },
    h('h2', {}, f.name),
    h(
      'dl',
      { class: 'stats' },
      h('dt', {}, 'Followers'),
      h('dd', {}, Math.round(followers(s, f.id)).toLocaleString()),
      h('dt', {}, 'Fervor'),
      h('dd', {}, fervor(s, f.id).toFixed(0)),
      h('dt', {}, 'Coin'),
      h('dd', {}, s.coin.toFixed(0)),
      h('dt', {}, 'Drift from founding'),
      h('dd', {}, `${drift(f.doctrine, f.founding).toFixed(1)}%`),
      h('dt', {}, 'Successions'),
      h('dd', {}, String(f.successions)),
      h('dt', {}, 'Anointed heir'),
      h('dd', {}, s.characters.find((c) => c.id === f.heirId && c.status !== 'dead' && c.status !== 'departed')?.name ?? 'none'),
    ),
    renderGoals(s),
    renderFormations(s),
    renderGroups(s),
    renderDoctrine(s),
    renderVariants(s),
    h('h3', {}, 'Tenets'),
    f.tenets.length
      ? h(
          'ul',
          { class: 'tenets' },
          ...f.tenets.map((t) => {
            const seer = s.characters.find((c) => c.id === t.seerId);
            return h('li', {}, `"${t.text}"`, h('span', { class: 'sub' }, t.year ? ` (year ${t.year}${seer ? `, a vision of ${seer.name}` : ''}${t.optional ? '; optional' : ''})` : ' (founding)'));
          }),
        )
      : h('p', { class: 'note' }, 'None named.'),
    h('h3', {}, `Victory: ${s.settings.victory} (${s.settings.length === 'long' ? 'the long chronicle' : 'Campaign 1'}, year ${s.year - s.startYear} of ${s.settings.maxYears})`),
    h(
      'table',
      {},
      ...victoryProgress(s).map((p) =>
        h('tr', { class: p.path === s.settings.victory ? 'focus' : '' }, h('td', {}, p.label), h('td', {}, `${Math.round(Math.min(1, p.progress) * 100)}%`), h('td', { class: 'sub' }, p.detail)),
      ),
    ),
    h('h3', {}, 'How the chronicle can end badly'),
    h('table', {}, ...dangers(s).map((d) => h('tr', { class: `danger-${d.level}` }, h('td', {}, d.level === 'danger' ? 'DANGER' : d.level === 'watch' ? 'watch' : 'safe'), h('td', {}, d.label), h('td', { class: 'sub' }, d.detail)))),
    h('h3', {}, `Institutions${f.tracts && f.tracts >= 1 ? ` (${Math.round(f.tracts)} tracts in hand)` : ''}`),
    sub('Each needs a free member in its region to run it; appoint one with the free action "Appoint who runs an institution". Seminaries and schools also write tracts, which criers, preachers, missionaries and recruiters carry into towns. Most people cannot read, so a town crier reading them aloud does far more than a handed page.'),
    s.institutions.filter((i) => i.faithId === f.id).length
      ? h(
          'table',
          {},
          ...s.institutions
            .filter((i) => i.faithId === f.id)
            .map((i) => {
              const spec = loadContent().institutions[i.type];
              return h('tr', {}, h('td', {}, spec.label), h('td', {}, s.regions.find((r) => r.id === i.regionId)!.name), h('td', {}, `stability ${Math.round(i.stability)}`), h('td', { class: 'sub' }, `upkeep ${spec.upkeep}; staff: ${s.characters.find((c) => c.id === i.staffId)?.name ?? 'none'}`));
            }),
        )
      : h('p', { class: 'note' }, 'None yet.'),
    renderAccounts(s),
    renderRites(s),
    renderControl(s),
  );
}

const ACCOUNT_LABEL: Record<string, string> = {
  tithes: 'Tithes',
  organisers: 'Organisers',
  patrons: 'Patrons',
  sponsor: "Ruler's sponsorship",
  stipends: 'Stipends',
  care: 'The work of the faith',
  upkeep: 'Institution upkeep',
  building: 'Building',
  practices: 'Practices',
  alms: 'Alms',
  rewards: 'Rewards',
  levy: "Ruler's levy",
  theft: 'Theft and embezzlement',
  court: 'Gifts at court',
  retreats: 'Retreats',
  offerings: 'Freewill offerings',
  collection: 'Collections',
  rites: 'Weddings, namings, funerals',
  degrees: 'Initiation degrees',
};

/** Last year's coin in and out, and what limits collection. */
function renderAccounts(s: GameState): HTMLElement {
  const last = s.history.at(-1)?.accounts ?? {};
  const rows = Object.entries(last).filter(([, v]) => Math.abs(v) >= 0.5).sort((a, b) => b[1] - a[1]);
  const net = Object.values(last).reduce((a, b) => a + b, 0);
  const sign = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}`;
  const pct = Math.round(collection(s) * 100);
  return h(
    'div',
    {},
    h('h3', {}, `Treasury: ${Math.round(s.coin)} coin (${sign(net)} last year)`),
    rows.length
      ? h('table', {}, ...rows.map(([k, v]) => h('tr', {}, h('td', {}, ACCOUNT_LABEL[k] ?? k), h('td', { class: v >= 0 ? '' : 'sub' }, sign(v)))))
      : h('p', { class: 'note' }, 'No accounts yet.'),
    h(
      'p',
      { class: 'note' },
      `Organisers and institutions can collect from about ${Math.round(reach(s)).toLocaleString()} followers; ${pct}% of what members would give reaches the treasury. ` +
        `Each year the faith owes about ${Math.round(stipends(s) + careCost(s))} coin in stipends and care; unpaid, it costs fervor and goodwill.`,
    ),
  );
}

const DIM_LABEL: Record<(typeof CONTROL_DIMS)[number], [string, string]> = {
  authority: ['Charismatic authority', 'how much the faith runs on its leader'],
  belief: ['Transcendent belief', 'how total and urgent the cause is'],
  control: ['Systems of control', 'rules, demands, watchfulness'],
  influence: ['Systems of influence', 'group pressure, language, quotas'],
};

/** Practices and the four dimensions of control (after Janja Lalich's bounded choice). */
function renderControl(s: GameState): HTMLElement {
  const f = playerFaith(s);
  const C = loadContent();
  const prof = controlProfile(s, C, f);
  const bar = (v: number, max: number) => h('span', { class: 'bar' }, h('span', { style: `width:${Math.round((100 * v) / max)}%` }));
  const word = prof.total < 20 ? 'open' : prof.total < 40 ? 'close-knit' : prof.total < 60 ? 'demanding' : prof.total < 80 ? 'controlling' : 'total';
  const band = strainBand(f.strain);
  return h(
    'div',
    {},
    h('h3', {}, 'Practices'),
    f.practices.length
      ? h('table', {}, ...f.practices.map((id) => {
          const p = C.practices[id];
          return h('tr', {}, h('td', {}, h('strong', {}, p.label)), h('td', { class: 'sub' }, p.desc));
        }))
      : h('p', { class: 'note' }, 'None.'),
    h('h3', {}, `Control: ${Math.round(prof.total)} of 100 (${word})`),
    h(
      'table',
      {},
      ...CONTROL_DIMS.map((k) => h('tr', {}, h('td', {}, DIM_LABEL[k][0]), h('td', {}, bar(prof.dims[k], 25), ` ${Math.round(prof.dims[k])}`), h('td', { class: 'sub' }, DIM_LABEL[k][1]))),
    ),
    h(
      'dl',
      { class: 'stats' },
      h('dt', {}, 'Holding power'),
      h('dd', {}, `${Math.round(prof.exitCost * 100)}% of those who would leave stay`),
      h('dt', {}, 'What goes unsaid'),
      h('dd', {}, band === 'little' ? 'little' : band === 'some' ? 'something, perhaps' : band === 'heavy' ? 'a great deal' : 'more than anyone admits'),
      h('dt', {}, 'Reputation'),
      h('dd', {}, f.notoriety < 10 ? 'unremarked' : f.notoriety < 30 ? 'talked about' : f.notoriety < 60 ? 'called a cult' : 'feared'),
      h('dt', {}, 'Ex-members about'),
      h('dd', {}, Math.round(f.apostates).toLocaleString()),
    ),
    prof.total >= 35 ? h('p', { class: 'note' }, 'Under this much control, people show you the loyalty they are expected to show. Hear grievances to see what they really think.') : null,
    h('p', { class: 'note' }, "The four dimensions follow Janja Lalich's account of how high-control groups bound their members' choices (Bounded Choice, 2004)."),
  );
}

export function renderRivals(s: GameState): HTMLElement {
  const f = playerFaith(s);
  const movements = s.faiths.filter((x) => x.kind === 'movement' && !x.isPlayer);
  const churches = s.faiths.filter((x) => x.kind === 'church');
  const row = (x: (typeof s.faiths)[number]) => {
    const leader = s.characters.find((c) => c.id === x.leaderId);
    const fol = Math.round(followers(s, x.id));
    return h(
      'tr',
      { id: `faith-${x.id}` },
      h('td', {}, symbolEl(x, 16), ' ', h('strong', {}, x.name), x.parentId ? h('div', { class: 'sub' }, `broke from ${s.faiths.find((p) => p.id === x.parentId)?.name} in year ${x.foundedYear}`) : null),
      h('td', {}, leader ? `${leader.name}${leader.status === 'dead' ? ' (dead)' : ''}` : '-'),
      h('td', {}, x.kind === 'movement' ? fol.toLocaleString() : 'established'),
      h('td', { class: 'sub' }, x.parentId === f.id ? `${disposition(x) === 'sister' ? 'a sister church' : disposition(x) === 'hostile' ? 'hostile to us' : 'a rival'} (hostility ${Math.round(x.hostility ?? KIN.defaultStart)})${x.independent ? '; now a religion of its own' : ''}; ` : '', x.ai ? `${x.ai.aggression > 0.6 ? 'aggressive' : x.ai.aggression < 0.35 ? 'peaceable' : 'ambitious'}, ${x.ai.caution > 0.6 ? 'cautious' : 'bold'}; drift from us ${drift(x.doctrine, f.doctrine).toFixed(0)}%` : `doctrine ${drift(x.doctrine, f.doctrine).toFixed(0)}% from ours`),
    );
  };
  // Every faith's share of all the people in the world: the established churches take whoever no movement has.
  const total = s.nodes.reduce((a, n) => a + n.pop, 0) || 1;
  const movementShare = (n: (typeof s.nodes)[number]) => s.faiths.filter((y) => y.kind === 'movement').reduce((a, y) => a + nodeShare(n, y.id), 0);
  const world = s.faiths
    .map((x) => {
      const people = s.nodes.reduce((a, n) => a + (x.kind === 'movement' ? nodeShare(n, x.id) * n.pop : realmOfNode(s, n).churchId === x.id ? Math.max(0, 1 - movementShare(n)) * n.pop : 0), 0);
      return { x, share: people / total };
    })
    .filter((r) => r.share > 0.0005 || r.x.isPlayer || (r.x.kind === 'movement' && followers(s, r.x.id) >= 1))
    .sort((p, q) => q.share - p.share);
  const top = Math.max(0.01, world[0]?.share ?? 0.01);
  const standing = h(
    'div',
    {},
    h('h3', {}, 'Share of the world'),
    sub('Each faith as a share of everyone alive. The established churches hold whoever no movement has won.'),
    h(
      'table',
      {},
      ...world.map(({ x, share }) =>
        h(
          'tr',
          { class: x.isPlayer ? 'focus' : '' },
          h('td', {}, symbolEl(x, 16), ' ', x.isPlayer ? h('strong', {}, x.name) : x.name),
          h('td', {}, h('span', { class: 'bar', style: 'width:12em' }, h('span', { style: `width:${Math.round((100 * share) / top)}%;background:${x.colour}` }))),
          h('td', {}, share >= 0.1 ? `${Math.round(share * 100)}%` : share >= 0.001 ? `${(share * 100).toFixed(1)}%` : '<0.1%'),
        ),
      ),
    ),
  );
  return h(
    'div',
    { class: 'ledger' },
    standing,
    h('h3', {}, 'Rival movements'),
    movements.length ? h('table', {}, ...movements.map(row)) : h('p', { class: 'note' }, 'None.'),
    h('h3', {}, 'Churches'),
    h('table', {}, ...churches.map(row)),
    h('h3', {}, 'Lineage'),
    lineageTree(s, f.id),
  );
}

type SortKey = 'name' | 'role' | 'rank' | 'loyalty' | 'age' | 'cha' | 'dev';
let sortKey: SortKey = 'rank';

/** Extra descriptors in the People list: well-connected members, and notables with their orbit. */
/** The three strongest abilities, in full words (hover for all seven). */
function strengths(c: Character): string {
  return [...STATS].sort((a, b) => c.stats[b] - c.stats[a]).slice(0, 3).map((k) => `${statLabel(k)} ${c.stats[k]}`).join(', ');
}

const TRAIT_WORD = { mach: 'Scheming', narc: 'Vanity', ruth: 'Ruthlessness' } as const;
/** Only the hidden traits we have a read on, in plain words. */
function traitsRead(c: Character): string {
  const bits = (['mach', 'narc', 'ruth'] as const).filter((k) => c.vis[k] > 0).map((k) => `${TRAIT_WORD[k]}: ${traitHint(c, k)}`);
  return bits.length ? `; ${bits.join(', ')}` : '';
}

function noteOf(s: GameState, c: Character): string {
  const f = playerFaith(s);
  const bits: string[] = [];
  if (c.faithId === f.id && c.status !== 'dead' && c.status !== 'departed' && connectorScore(s, c) >= 0.45) bits.push('well connected: the word travels far through them');
  if (c.tags.includes('notable') && c.faithId !== f.id) {
    const orbit = Math.round(blockNodes(s, c.nodeId).reduce((a, n) => a + n.pop, 0));
    bits.push(`not ours; ${orbit.toLocaleString()} live in their orbit`);
  }
  if (c.mission && c.faithId === f.id && c.status !== 'dead' && c.status !== 'departed') {
    const to = s.regions.find((r) => r.id === c.mission!.regionId);
    bits.push(c.mission.arrived !== undefined ? `on mission in ${to?.name}` : `bound for ${to?.name}`);
  }
  const wed = spouseNote(s, c);
  if (wed && c.status !== 'dead' && c.status !== 'departed') bits.push(wed);
  if (c.parents?.length) bits.push('raised in the faith');
  const b = blockOf(f, c.id);
  if (b) bits.push(`brought a block of ${b.nodeIds.length} place${b.nodeIds.length === 1 ? '' : 's'}; they would leave with them`);
  return bits.length ? ` · ${bits.join('; ')}` : '';
}

export function renderPeople(s: GameState, focus: string | null, onChange: () => void): HTMLElement {
  const f = playerFaith(s);
  const people = s.characters.filter((c) => c.faithId === f.id || c.tags.includes('ruler') || c.tags.includes('antagonist') || c.tags.includes('church-leader') || (c.tags.includes('notable') && c.status !== 'dead'));
  const ours = (c: Character) => c.faithId === f.id && c.status !== 'dead' && c.status !== 'departed';
  const takenRoles = new Set(people.filter(ours).map((c) => c.role).filter((r): r is Role => !!r));
  const val = (c: Character): number | string =>
    sortKey === 'name' ? c.name : sortKey === 'role' ? c.role ?? '' : sortKey === 'loyalty' ? (ours(c) ? seenLoyalty(s, c) : -999) : sortKey === 'age' ? c.age : sortKey === 'rank' ? (ours(c) ? c.rank * 10 + (c.status === 'free' ? 1 : 0) : -1) : c.stats[sortKey];
  people.sort((a, b) => {
    const x = val(a);
    const y = val(b);
    return typeof x === 'string' ? String(x).localeCompare(String(y)) : (y as number) - (x as number);
  });
  const th = (k: SortKey, label: string) => h('th', { class: sortKey === k ? 'sorted' : '', onclick: () => ((sortKey = k), onChange()) }, label);
  const loyaltyWord = (l: number) => (l >= 40 ? 'devoted' : l >= 15 ? 'loyal' : l >= 0 ? 'wavering' : 'disaffected');

  const rows = people.map((c) => {
    const status = c.status === 'free' ? '' : c.status === 'imprisoned' ? ' (in prison)' : c.status === 'dead' ? ` (died ${c.deathYear})` : ' (left)';
    const isOurs = ours(c);
    return h(
      'tr',
      { class: `${focus === c.id ? 'focus' : ''} ${isOurs ? '' : 'other'}`, id: `char-${c.id}` },
      h(
        'td',
        {},
        h('strong', {}, c.name),
        h('div', { class: 'sub' }, `${c.title}, ${c.age}${status}${noteOf(s, c)}`),
        h('button', {
          class: 'link',
          onclick: () => {
            const n = window.prompt(`Rename ${c.name}`, c.name);
            if (n && n.trim()) {
              c.name = n.trim();
              onChange();
            }
          },
        }, 'rename'),
      ),
      h(
        'td',
        {},
        isOurs && c.id !== f.leaderId && c.status === 'free'
          ? h(
              'div',
              {},
              select([{ value: '', label: 'no role' }, ...ROLE_ORDER.map((r) => ({ value: r, label: `${ROLE_INFO[r].label} (${fitWord(roleFit(c, r))})` }))], c.role ?? '', (v) => {
                c.role = (v || null) as Role | null;
                onChange();
              }),
              c.role ? h('div', { class: 'sub', title: ROLE_INFO[c.role as Exclude<Role, 'founder'>]?.does ?? '' }, ROLE_INFO[c.role as Exclude<Role, 'founder'>]?.does.split(/[.:]/)[0] ?? '') : (() => {
                const best = suggestRole(c, takenRoles);
                return h('div', { class: 'sub' }, `Suggest: ${ROLE_INFO[best].label} (${fitWord(roleFit(c, best))})`);
              })(),
            )
          : c.id === f.leaderId
            ? 'leader'
            : c.tags.includes('ruler')
              ? 'ruler'
              : c.role ?? '',
      ),
      h('td', {}, isOurs ? ['member', 'circle', 'inner', 'leader'][c.rank] : ''),
      h('td', {}, isOurs && c.id !== f.leaderId ? `${loyaltyWord(seenLoyalty(s, c))} (${Math.round(seenLoyalty(s, c))})` : ''),
      h('td', { class: 'statline', title: STATS.map((k) => `${statLabel(k)} ${c.stats[k]}`).join(', ') }, strengths(c)),
      h('td', { class: 'sub worth' }, ...(isOurs ? worthCell(characterLtv(s, c)) : [])),
      h('td', { class: 'sub' }, `${c.motives.join(', ')}${traitsRead(c)}${c.evidence ? `; suspicion ${Math.round(c.evidence)}` : ''}`),
    );
  });
  return h(
    'div',
    { class: 'ledger' },
    h(
      'details',
      { class: 'roleguide' },
      h('summary', {}, 'What do the roles do?'),
      sub('Give members a role from the menu in the Role column. The word in brackets is how well their strengths suit it; unassigned members show a suggestion. Roles that nobody holds do nothing.'),
      h('table', {}, ...ROLE_ORDER.map((r) => h('tr', {}, h('td', {}, h('strong', {}, ROLE_INFO[r].label)), h('td', {}, ROLE_INFO[r].does), h('td', { class: 'sub' }, `${ROLE_INFO[r].stats.length ? 'Needs: ' + ROLE_INFO[r].stats.map((k) => statLabel(k)).join(', ') + '. ' : ''}${ROLE_INFO[r].note}`)))),
    ),
    h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'people' }, h('tr', {}, th('name', 'Name'), th('role', 'Role'), th('rank', 'Rank'), th('loyalty', 'Loyalty'), th('cha', 'Stats'), h('th', { title: 'Lifetime value: what they will bring the faith over the years they have left, counted three ways' }, 'Worth'), h('th', {}, 'Motives & read')), ...rows),
    ),
    householdsTable(s),
  );
}

const STANCE_LABEL: Record<string, string> = {
  tolerate: 'tolerates you',
  tax: 'taxes you',
  watch: 'has you watched',
  crackdown: 'is cracking down',
  purge: 'is purging you',
  sponsor: 'sponsors you',
};
const CHURCH_LABEL: Record<string, string> = {
  ignore: 'ignores you',
  denounce: 'denounces you from the pulpit',
  outGive: 'is out-giving you with charity',
  coOpt: 'is buying off your people',
  demandPersecution: 'demands your persecution',
};

function stanceLine(s: GameState, realmId: string, faithId: string): HTMLElement | null {
  const realm = s.realms.find((r) => r.id === realmId)!;
  const r = realm.relations?.[faithId];
  if (!r) return null;
  const trust = r.trust >= 25 ? 'trusted' : r.trust >= 5 ? 'tolerably trusted' : r.trust > -15 ? 'unknown quantity' : r.trust > -35 ? 'distrusted' : 'deeply distrusted';
  const since = s.year - r.since;
  const faith = s.faiths.find((f) => f.id === faithId)!;
  const view = rulerView(s, loadContent(), realm, faith);
  const WORRY: Record<string, string> = {
    size: 'how many you have become',
    incidents: 'your preaching and the trouble around it',
    institutions: 'your buildings',
    antiThrone: 'a doctrine that keeps apart from the throne',
    cultish: 'talk that you are a cult',
  };
  const worries = Object.entries(view.parts)
    .filter(([k, v]) => k in WORRY && v >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([k]) => WORRY[k]);
  return h(
    'p',
    { class: 'sub' },
    `The ruler ${STANCE_LABEL[r.stance] ?? r.stance}${since > 0 ? ` (${since} yr${since === 1 ? '' : 's'})` : ''} · you are ${trust} · the church ${CHURCH_LABEL[r.churchMove] ?? r.churchMove}` +
      (worries.length ? ` · what worries the court: ${worries.join('; ')}` : ''),
  );
}

/** What the player can do about an uneasy ruler, from what actually worries the court. */
function adviceLine(s: GameState, realmId: string, f: Faith): HTMLElement | null {
  const realm = s.realms.find((r) => r.id === realmId)!;
  const r = realm.relations?.[f.id];
  if (!r || r.stance === 'sponsor' || (r.stance === 'tolerate' && heatOf(s, realmId) < 40)) return null;
  const view = rulerView(s, loadContent(), realm, f);
  const tips: string[] = [];
  const p = view.parts;
  if (p.incidents >= 4 || p.size >= 15) tips.push('Lie low here: Heat falls, you are half as visible for a year, and quiet years build trust (but no preaching here meanwhile)');
  if (!envoysAt(s, f, realm).length && (realm.favour[f.id] ?? 0) < 60) tips.push('No envoy at this court: favour will not grow on its own. Give someone the envoy role, then send them with "Send an envoy to a ruler\'s court"');
  if (r.trust < 5 || (realm.favour[f.id] ?? 0) < 30) tips.push(`Court the ruler: gifts (${courtCost(s, realmId)} coin) raise favour and trust and cool Heat`);
  if (p.cultish >= 4) tips.push('Talk of a cult: hear grievances openly, drop your harshest practice, or let a quiet year or two pass (notoriety fades)');
  if (p.institutions >= 4) tips.push('Your buildings alarm the court: build elsewhere for now');
  if (p.antiThrone >= 4) tips.push('Your doctrine keeps apart from the throne; a creed friendlier to the state calms rulers');
  if (view.lobby >= 0.5) tips.push('The church is pressing the ruler: alms here out-give it, and lying low starves it of grievances');
  if (r.stance === 'crackdown' || r.stance === 'purge') tips.push('Move your leaders and best people out of this realm (send them on the road) until it passes');
  if (!tips.length) return null;
  return h('details', { class: 'advice' }, h('summary', {}, 'What you can do about this court'), h('ul', {}, ...tips.map((t) => h('li', {}, t))));
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Town by town: who lives there, what they believe, what they need, and who among our people is there. */
function townDetails(s: GameState, regionId: string, f: Faith): HTMLElement {
  const C = loadContent();
  const region = s.regions.find((r) => r.id === regionId)!;
  const rows = region.nodeIds.map((id) => {
    const n = s.nodes.find((x) => x.id === id)!;
    const classes = CLASSES.map((c, i) => [c, n.classMix[i]] as const).filter(([, v]) => v >= 0.05).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${c} ${pct(v)}`).join(', ');
    const personas = PERSONAS.map((p, i) => [C.personas[p].label.toLowerCase(), n.personaMix[i]] as const).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, v]) => `${p}s ${pct(v)}`).join(', ');
    const faiths = s.faiths
      .map((x) => [x, x.kind === 'church' && x.id === realmOfNode(s, n).churchId ? Math.max(0, 1 - s.faiths.filter((y) => y.kind === 'movement').reduce((a, y) => a + nodeShare(n, y.id), 0)) : x.kind === 'movement' ? nodeShare(n, x.id) : 0] as const)
      .filter(([, v]) => v >= 0.005)
      .sort((a, b) => b[1] - a[1])
      .map(([x, v]) => `${x.id === f.id ? f.memberName : x.name} ${pct(v)}`)
      .join(', ');
    const delta = appealDelta(s, C, n, f);
    const drawn = PERSONAS.map((p, i) => [C.personas[p].label.toLowerCase(), delta[i], n.personaMix[i]] as const).filter(([, d, m]) => d > 0.3 && m >= 0.05).sort((a, b) => b[1] - a[1]).map(([p]) => `${p}s`);
    const wary = PERSONAS.map((p, i) => [C.personas[p].label.toLowerCase(), delta[i], n.personaMix[i]] as const).filter(([, d, m]) => d < -0.6 && m >= 0.1).map(([p]) => `${p}s`);
    const people = s.characters.filter((c) => c.nodeId === n.id && c.status !== 'dead' && c.status !== 'departed');
    const needs = [n.needs.hunger >= 0.5 ? 'hungry' : n.needs.hunger >= 0.3 ? 'short of food' : '', n.needs.insecurity >= 0.5 ? 'afraid' : '', n.needs.meaning >= 0.6 ? 'searching for meaning' : '', belongingOf(n) >= 0.6 ? 'lonely: many without a circle' : ''].filter(Boolean).join(', ');
    return h(
      'div',
      { class: 'town' },
      h('div', {}, h('strong', {}, n.name), ' ', renamer(n, 'this town', () => (document.dispatchEvent(new Event('epiphany:redraw')))), ` · ${n.kind} · ${n.pop.toLocaleString()} people${needs ? ` · ${needs}` : ''}`),
      h('div', { class: 'sub' }, `Classes: ${classes}`),
      h('div', { class: 'sub' }, `Mostly: ${personas}`),
      h('div', { class: 'sub' }, `Faiths: ${faiths}`),
      h('div', { class: 'sub' }, `Worth over the years ahead: ${ltvText(nodeLtv(s, n))}`),
      h('div', { class: 'sub' }, `Drawn to us: ${drawn.join(', ') || 'no one much'}${wary.length ? ` · wary: ${wary.join(', ')}` : ''}`),
      people.length
        ? h('div', { class: 'sub' }, 'Known here: ', ...people.map((c, i) => h('span', {}, i ? ', ' : '', h('strong', {}, c.name), ` (${c.title || c.occupation}${c.faithId === f.id ? ', ours' : c.faithId ? `, ${s.faiths.find((x) => x.id === c.faithId)?.name ?? ''}` : ''}${c.status === 'imprisoned' ? ', in prison' : ''})`)))
        : null,
    );
  });
  return h('details', { class: 'towns' }, h('summary', {}, `Towns and people of ${region.name}${hasFront(f, regionId) ? ` (our front: ${f.frontKinds?.[regionId] ?? 'a front'})` : ''}`), ...rows);
}

export function renderRealms(s: GameState, focus: string | null, onChange: () => void = () => {}): HTMLElement {
  const f = playerFaith(s);
  return h(
    'div',
    { class: 'ledger' },
    ...s.realms.map((realm) => {
      const church = s.faiths.find((x) => x.id === realm.churchId)!;
      const ruler = s.characters.find((c) => c.id === realm.rulerId);
      const heat = heatOf(s, realm.id);
      const band = heat >= 90 ? 'purge' : heat >= 70 ? 'crackdown' : heat >= 40 ? 'investigating' : 'quiet';
      return h(
        'section',
        { class: `realm ${focus === `realm:${realm.id}` ? 'focus' : ''}`, id: `realm-${realm.id}` },
        h('h3', {}, realm.name, ' ', renamer(realm, 'this realm', onChange)),
        h('p', { class: 'sub' }, `${ruler ? ruler.name : 'No ruler'} · ${church.name} · Heat ${Math.round(heat)} (${band}) · ruler's favour ${Math.round(realm.favour[f.id] ?? 0)}${favourCeiling(s, realm) < 95 ? ` (a devout ruler: no more than ${favourCeiling(s, realm)})` : ''}${(f.patronYears?.[realm.id] ?? 0) > 0 ? `, won over for ${f.patronYears![realm.id]} of ${s.settings.patronageYears} years` : ''} · the court is ${wariWord(wariness(realm, f.id))} (${Math.round(wariness(realm, f.id))}) · influence ${Math.round(realm.influence[f.id] ?? 0)} · grip on the court ${Math.round(f.capture?.[realm.id] ?? 0)}${envoysAt(s, f, realm).length ? ` (${envoysAt(s, f, realm).length} envoy${envoysAt(s, f, realm).length === 1 ? '' : 's'})` : ''}${believerRules(s, f, realm) ? `; a believer on the throne, held ${f.heldYears?.[realm.id] ?? 0} of ${s.settings.captureYears ?? 3} years` : ''}`),
        stanceLine(s, realm.id, f.id),
        adviceLine(s, realm.id, f),
        h(
          'table',
          {},
          h('tr', {}, h('th', {}, 'Region'), h('th', {}, 'People'), h('th', {}, f.memberName), h('th', {}, 'Share'), h('th', {}, 'Rivals')),
          ...s.regions
            .filter((r) => r.realmId === realm.id)
            .map((r) => {
              const fol = regionFollowers(s, r.id, f.id);
              const pop = r.nodeIds.reduce((a, id) => a + s.nodes.find((n) => n.id === id)!.pop, 0);
              const where = r.nodeIds
                .map((id) => s.nodes.find((n) => n.id === id)!)
                .filter((n) => nodeFollowers(n, f.id) >= 1)
                .map((n) => `${n.name} ${Math.round(nodeFollowers(n, f.id))}`)
                .join(', ');
              return h(
                'tr',
                { class: focus === `region:${r.id}` ? 'focus' : '', id: `region-${r.id}` },
                h('td', {}, h('strong', {}, r.name), ' ', renamer(r, 'this region', onChange), where ? h('div', { class: 'sub' }, where) : null, townDetails(s, r.id, f)),
                h('td', {}, pop.toLocaleString()),
                h('td', {}, Math.round(fol).toLocaleString()),
                h('td', {}, `${((100 * fol) / pop).toFixed(1)}%`),
                h(
                  'td',
                  { class: 'sub' },
                  s.faiths
                    .filter((x) => x.kind === 'movement' && !x.isPlayer && regionFollowers(s, r.id, x.id) >= 1)
                    .map((x) => `${x.name} ${Math.round(regionFollowers(s, r.id, x.id))}`)
                    .join(', '),
                  ...s.institutions.filter((i) => i.regionId === r.id && i.faithId === f.id).map((i) => h('div', {}, `${loadContent().institutions[i.type].label} (${Math.round(i.stability)})`)),
                ),
              );
            }),
        ),
      );
    }),
  );
}

/** The faith's family tree, each house with its symbol, so you can see what a breakaway kept and what it changed. */
function lineageTree(s: GameState, rootId: string, depth = 0): HTMLElement {
  const x = s.faiths.find((y) => y.id === rootId);
  if (!x) return h('div', {});
  const kids = s.faiths.filter((y) => y.parentId === rootId);
  return h(
    'div',
    { class: 'lineage', style: `margin-left:${depth ? 1.2 : 0}em` },
    h('div', {}, symbolEl(x, 16), ' ', x.isPlayer ? h('strong', {}, x.name) : x.name, h('span', { class: 'sub' }, ` (founded year ${x.foundedYear})`)),
    ...kids.map((k) => lineageTree(s, k.id, depth + 1)),
  );
}

/** Prices of ceremonies, household decrees and degrees of initiation, and what they bring in. */
function renderRites(s: GameState): HTMLElement {
  const f = playerFaith(s);
  const last = s.history.at(-1)?.accounts ?? {};
  const counts = riteCounts(s, f);
  const on = DECREES.filter((d) => decreeOn(f, d));
  return h(
    'div',
    { class: 'rites' },
    h('h3', {}, 'Rites, fees and degrees'),
    sub('Weddings, namings, funerals and blessings are paid for as the leadership sets. Decrees shape households. Degrees of initiation are paid for by those who climb them. Set them with the actions on the Chronicle tab.'),
    h(
      'table',
      {},
      ...CEREMONIES.map((c) => h('tr', {}, h('td', {}, CEREMONY_LABEL[c][0]), h('td', {}, LEVEL_LABEL[feeOf(f, c)]), h('td', { class: 'sub' }, `about ${Math.round(counts[c])} a year`))),
      h('tr', {}, h('td', {}, 'Degrees of initiation'), h('td', {}, `${f.degrees ?? 0} of ${DEGREES.max} open`), h('td', { class: 'sub' }, f.practices.includes('initiation') ? '' : 'needs the Initiation grades practice')),
    ),
    h('p', { class: 'note' }, on.length ? `Decrees in force: ${on.map((d) => DECREE_LABEL[d][0].toLowerCase()).join('; ')}.` : 'No household decrees in force.'),
    h('p', { class: 'note' }, `Last year: ${Math.round((last.rites ?? 0) * 10) / 10} coin from rites and ${Math.round((last.degrees ?? 0) * 10) / 10} from degrees.`),
  );
}

const worthCell = (v: Ltv): HTMLElement[] => [
  h('div', { title: 'Coin they will bring: giving, rites, any income of a role' }, `coin ${round(v.economic).toLocaleString()}`),
  h('div', { title: 'Devotion they will carry and the example they set, counted in devotion-years' }, `devotion ${round(v.spiritual).toLocaleString()}`),
  h('div', { title: 'People they will win over through their ties and their role' }, `won ${round(v.expansionary).toLocaleString()}`),
];

/** Married couples among the faithful, with what each household is worth. */
function householdsTable(s: GameState): HTMLElement | null {
  const f = playerFaith(s);
  const rows = families(s)
    .map((fam) => ({ fam, a: charByIdState(s, fam.a), b: charByIdState(s, fam.b) }))
    .filter(({ a, b }) => (a && a.faithId === f.id && a.status !== 'dead' && a.status !== 'departed') || (b && b.faithId === f.id && b.status !== 'dead' && b.status !== 'departed'))
    .map((r) => ({ ...r, v: householdLtv(s, r.fam) }))
    .sort((p, q) => q.v.economic + q.v.spiritual + q.v.expansionary - (p.v.economic + p.v.spiritual + p.v.expansionary));
  if (!rows.length) return h('div', {}, h('h3', {}, 'Households'), h('p', { class: 'note' }, 'No married couples among the faithful yet.'));
  return h(
    'div',
    {},
    h('h3', {}, 'Households'),
    sub('Lifetime value is what a person or household will bring the faith over the years they have left: coin (their giving, the rites they pay for, any role), devotion (the conviction and example they carry) and people won over (their ties and their role). A household counts its children, and the children still to come.'),
    h(
      'table',
      {},
      ...rows.slice(0, 40).map(({ fam, a, b, v }) =>
        h('tr', {}, h('td', {}, h('strong', {}, `${a?.name ?? '?'} and ${b?.name ?? '?'}`), h('div', { class: 'sub' }, `${fam.kids.length + (fam.grown?.length ?? 0)} child${fam.kids.length + (fam.grown?.length ?? 0) === 1 ? '' : 'ren'}; married year ${fam.since}${b && b.faithId !== f.id ? '; one spouse not of the faith' : ''}`)), h('td', { class: 'sub worth' }, ...worthCell(v))),
      ),
    ),
  );
}
