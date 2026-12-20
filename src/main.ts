// Browser entry: founding screen, then the Chronicle and the Ledger.

import './style.css';
import type { PlayerAction } from './engine/actions';
import { newGame, playYear } from './engine/loop';
import { fervor, followers, playerFaith, type GameState } from './engine/state';
import { renderChoices } from './ui/choices';
import { exportChronicle, fillText, renderChronicle } from './ui/chronicle';
import { h, renamer, symbolEl } from './ui/dom';
import { renderFounding } from './ui/founding';
import { renderFaith, renderPeople, renderRealms, renderRivals } from './ui/ledger';
import { dangers } from './engine/victory';
import { musicOn, setMusic } from './ui/music';
import { clearSave, loadGame, saveGame } from './ui/save';

type Tab = 'chronicle' | 'faith' | 'people' | 'realms' | 'rivals';

const root = document.getElementById('app')!;
let game: GameState | null = null;
let tab: Tab = 'chronicle';
let focus: string | null = null;
const pending: PlayerAction[] = [];

function start(g: GameState) {
  game = g;
  pending.length = 0;
  fillText(game);
  document.documentElement.style.setProperty('--faith', playerFaith(game).colour);
  render();
  window.scrollTo(0, document.body.scrollHeight);
}

const s0 = () => game?.playerFaithId;

function openRef(ref: string) {
  const [kind, id] = ref.split(':');
  if (kind === 'char') {
    tab = 'people';
    focus = id;
  } else if (kind === 'region' || kind === 'realm') {
    tab = 'realms';
    focus = ref;
  } else if (kind === 'faith' && id !== s0()) tab = 'rivals';
  else tab = 'faith';
  render();
  const el = document.getElementById(kind === 'char' ? `char-${id}` : `${kind}-${id}`);
  el?.scrollIntoView({ block: 'center' });
}

function endYear() {
  if (!game) return;
  playYear(game, pending.splice(0));
  fillText(game);
  saveGame(game);
  tab = 'chronicle';
  render();
  window.scrollTo(0, document.body.scrollHeight);
}

function download(name: string, text: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.addEventListener('epiphany:redraw', () => render());

function render() {
  if (!game) {
    renderFounding(root, (o) => start(newGame(o)), !!loadGame(), () => {
      const g = loadGame();
      if (g) start(g);
    });
    return;
  }
  const s = game;
  const f = playerFaith(s);
  const maxHeat = Math.max(...s.realms.map((r) => r.heat[f.id] ?? 0));
  const tabBtn = (t: Tab, label: string) => h('button', { class: `tab ${tab === t ? 'active' : ''}`, onclick: () => ((tab = t), (focus = null), render()) }, label);
  const header = h(
    'header',
    { class: 'top' },
    h('div', { class: 'faith-name' }, h('span', { class: 'mark' }, symbolEl(f, 22)), ' ', f.name, ' ', renamer(f, 'the faith', render), h('span', { class: 'sub' }, ` · Year ${s.year}`)),
    h(
      'div',
      { class: 'topstats' },
      h('span', {}, `Followers ${Math.round(followers(s, f.id)).toLocaleString()}`),
      h('span', {}, `Fervor ${fervor(s, f.id).toFixed(0)}`),
      h('span', {}, `Coin ${Math.floor(s.coin)}`),
      h('span', { class: maxHeat >= 70 ? 'hot' : '' }, `Heat ${Math.round(maxHeat)}`),
    ),
    ...dangers(s).filter((d) => d.level === 'danger').map((d) => h('div', { class: 'danger-banner', title: d.detail }, `Danger: ${d.label}. ${d.detail}`)),
    h('nav', { class: 'tabs' }, tabBtn('chronicle', 'Chronicle'), tabBtn('faith', 'Faith'), tabBtn('people', 'People'), tabBtn('realms', 'Realms'), tabBtn('rivals', 'Rivals')),
  );
  let body: HTMLElement;
  if (tab === 'chronicle') {
    body = h(
      'main',
      {},
      renderChronicle(s, openRef),
      s.outcome
        ? h(
            'section',
            { class: 'choices' },
            h('h3', {}, 'The chronicle is complete'),
            h('p', {}, s.outcome.reason),
            h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => download(`${f.name}-chronicle.txt`, exportChronicle(s)) }, 'Export the chronicle'), h('button', { onclick: () => (clearSave(), (game = null), render()) }, 'New game')),
          )
        : renderChoices(s, pending, render, endYear),
    );
  } else if (tab === 'faith') body = h('main', {}, renderFaith(s));
  else if (tab === 'people') body = h('main', {}, renderPeople(s, focus, () => (saveGame(s), render())));
  else if (tab === 'rivals') body = h('main', {}, renderRivals(s));
  else body = h('main', {}, renderRealms(s, focus, render));
  const footer = h(
    'footer',
    {},
    h('button', { class: 'link', onclick: () => download(`${f.name}-chronicle.txt`, exportChronicle(s)) }, 'Export chronicle'),
    ' · ',
    h('button', { class: 'link', onclick: () => confirm('Abandon this chronicle and start again?') && (clearSave(), (game = null), render()) }, 'New game'),
    ' · ',
    h('button', { class: 'link', onclick: () => (setMusic(!musicOn()), render()) }, musicOn() ? 'Music: on' : 'Music: off'),
    h('span', { class: 'sub' }, ` · seed ${s.seed}`),
  );
  root.replaceChildren(header, body, footer);
}

render();
