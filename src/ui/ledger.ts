// The Ledger: Faith, People, Realms tabs.

import { traitHint } from '../engine/characters';
import {
  AXES,
  type Axis,
  ROLES,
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
import { careCost, collection, reach, stipends } from '../engine/economy';
import { seenLoyalty } from '../engine/practices';
import { lineage } from '../engine/schism';
import { rulerView } from '../ai/utility';
import { favourCeiling, victoryProgress } from '../engine/victory';
import { believerRules, envoysAt } from '../engine/capture';
import { KIN, disposition } from '../engine/kin';
import { h, select } from './dom';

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
    h('h3', {}, 'Institutions'),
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
      h('td', {}, h('span', { style: `color:${x.colour}` }, '◉ '), h('strong', {}, x.name), x.parentId ? h('div', { class: 'sub' }, `broke from ${s.faiths.find((p) => p.id === x.parentId)?.name} in year ${x.foundedYear}`) : null),
      h('td', {}, leader ? `${leader.name}${leader.status === 'dead' ? ' (dead)' : ''}` : '-'),
      h('td', {}, x.kind === 'movement' ? fol.toLocaleString() : 'established'),
      h('td', { class: 'sub' }, x.parentId === f.id ? `${disposition(x) === 'sister' ? 'a sister church' : disposition(x) === 'hostile' ? 'hostile to us' : 'a rival'} (hostility ${Math.round(x.hostility ?? KIN.defaultStart)})${x.independent ? '; now a religion of its own' : ''}; ` : '', x.ai ? `${x.ai.aggression > 0.6 ? 'aggressive' : x.ai.aggression < 0.35 ? 'peaceable' : 'ambitious'}, ${x.ai.caution > 0.6 ? 'cautious' : 'bold'}; drift from us ${drift(x.doctrine, f.doctrine).toFixed(0)}%` : `doctrine ${drift(x.doctrine, f.doctrine).toFixed(0)}% from ours`),
    );
  };
  return h(
    'div',
    { class: 'ledger' },
    h('h3', {}, 'Rival movements'),
    movements.length ? h('table', {}, ...movements.map(row)) : h('p', { class: 'note' }, 'None.'),
    h('h3', {}, 'Churches'),
    h('table', {}, ...churches.map(row)),
    h('h3', {}, 'Lineage'),
    h('pre', { class: 'lineage' }, lineage(s, f.id).join('\n')),
  );
}

type SortKey = 'name' | 'role' | 'rank' | 'loyalty' | 'age' | 'cha' | 'dev';
let sortKey: SortKey = 'rank';

export function renderPeople(s: GameState, focus: string | null, onChange: () => void): HTMLElement {
  const f = playerFaith(s);
  const people = s.characters.filter((c) => c.faithId === f.id || c.tags.includes('ruler') || c.tags.includes('antagonist') || c.tags.includes('church-leader'));
  const ours = (c: Character) => c.faithId === f.id && c.status !== 'dead' && c.status !== 'departed';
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
        h('div', { class: 'sub' }, `${c.title}, ${c.age}${status}`),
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
          ? select([{ value: '', label: '-' }, ...ROLES.filter((r) => r !== 'founder').map((r) => ({ value: r, label: r }))], c.role ?? '', (v) => {
              c.role = (v || null) as Role | null;
              onChange();
            })
          : c.id === f.leaderId
            ? 'leader'
            : c.tags.includes('ruler')
              ? 'ruler'
              : c.role ?? '',
      ),
      h('td', {}, isOurs ? ['member', 'circle', 'inner', 'leader'][c.rank] : ''),
      h('td', {}, isOurs && c.id !== f.leaderId ? `${loyaltyWord(seenLoyalty(s, c))} (${Math.round(seenLoyalty(s, c))})` : ''),
      h('td', { class: 'statline' }, `Cha ${c.stats.cha} Int ${c.stats.int} Dev ${c.stats.dev} Cun ${c.stats.cun} Res ${c.stats.res} Emp ${c.stats.emp} Hea ${c.stats.hea}`),
      h('td', { class: 'sub' }, `${c.motives.join(', ')}; Mach ${traitHint(c, 'mach')}, Narc ${traitHint(c, 'narc')}, Ruth ${traitHint(c, 'ruth')}${c.evidence ? `; suspicion ${Math.round(c.evidence)}` : ''}`),
    );
  });
  return h(
    'div',
    { class: 'ledger' },
    h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'people' }, h('tr', {}, th('name', 'Name'), th('role', 'Role'), th('rank', 'Rank'), th('loyalty', 'Loyalty'), th('cha', 'Stats'), h('th', {}, 'Motives & read')), ...rows),
    ),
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

export function renderRealms(s: GameState, focus: string | null): HTMLElement {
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
        h('h3', {}, realm.name),
        h('p', { class: 'sub' }, `${ruler ? ruler.name : 'No ruler'} · ${church.name} · Heat ${Math.round(heat)} (${band}) · ruler's favour ${Math.round(realm.favour[f.id] ?? 0)}${favourCeiling(s, realm) < 95 ? ` (a devout ruler: no more than ${favourCeiling(s, realm)})` : ''}${(f.patronYears?.[realm.id] ?? 0) > 0 ? `, won over for ${f.patronYears![realm.id]} of ${s.settings.patronageYears} years` : ''} · influence ${Math.round(realm.influence[f.id] ?? 0)} · grip on the court ${Math.round(f.capture?.[realm.id] ?? 0)}${envoysAt(s, f, realm).length ? ` (${envoysAt(s, f, realm).length} envoy${envoysAt(s, f, realm).length === 1 ? '' : 's'})` : ''}${believerRules(s, f, realm) ? `; a believer on the throne, held ${f.heldYears?.[realm.id] ?? 0} of ${s.settings.captureYears ?? 3} years` : ''}`),
        stanceLine(s, realm.id, f.id),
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
                h('td', {}, h('strong', {}, r.name), where ? h('div', { class: 'sub' }, where) : null),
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
