// The Ledger: Faith, People, Realms tabs.

import { loyaltyOf, traitHint } from '../engine/characters';
import {
  AXES,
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
import { h, select } from './dom';

export type LedgerTab = 'faith' | 'people' | 'realms';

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
    ),
    h(
      'table',
      { class: 'doctrine' },
      h('tr', {}, h('th', {}, 'Axis'), h('th', {}, 'Now'), h('th', {}, 'Founding')),
      ...AXES.map((ax) => h('tr', {}, h('td', {}, AXIS_LABEL[ax][0]), h('td', {}, String(Math.round(f.doctrine[ax]))), h('td', {}, String(f.founding[ax])))),
    ),
    h('p', { class: 'note' }, 'Practices, factions and tension arrive with the doctrine and schism systems.'),
  );
}

type SortKey = 'name' | 'role' | 'rank' | 'loyalty' | 'age' | 'cha' | 'dev';
let sortKey: SortKey = 'rank';

export function renderPeople(s: GameState, focus: string | null, onChange: () => void): HTMLElement {
  const f = playerFaith(s);
  const people = s.characters.filter((c) => c.faithId === f.id || c.tags.includes('ruler') || c.tags.includes('antagonist') || c.tags.includes('church-leader'));
  const ours = (c: Character) => c.faithId === f.id && c.status !== 'dead' && c.status !== 'departed';
  const val = (c: Character): number | string =>
    sortKey === 'name' ? c.name : sortKey === 'role' ? c.role ?? '' : sortKey === 'loyalty' ? (ours(c) ? loyaltyOf(c) : -999) : sortKey === 'age' ? c.age : sortKey === 'rank' ? (ours(c) ? c.rank * 10 + (c.status === 'free' ? 1 : 0) : -1) : c.stats[sortKey];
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
      h('td', {}, isOurs && c.id !== f.leaderId ? `${loyaltyWord(loyaltyOf(c))} (${Math.round(loyaltyOf(c))})` : ''),
      h('td', { class: 'statline' }, `Cha ${c.stats.cha} Int ${c.stats.int} Dev ${c.stats.dev} Cun ${c.stats.cun} Res ${c.stats.res} Emp ${c.stats.emp} Hea ${c.stats.hea}`),
      h('td', { class: 'sub' }, `${c.motives.join(', ')}; Mach ${traitHint(c, 'mach')}, Narc ${traitHint(c, 'narc')}, Ruth ${traitHint(c, 'ruth')}`),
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
        h('p', { class: 'sub' }, `${ruler ? ruler.name : 'No ruler'} · ${church.name} · Heat ${Math.round(heat)} (${band})`),
        h(
          'table',
          {},
          h('tr', {}, h('th', {}, 'Region'), h('th', {}, 'People'), h('th', {}, f.memberName), h('th', {}, 'Share')),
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
              );
            }),
        ),
      );
    }),
  );
}
