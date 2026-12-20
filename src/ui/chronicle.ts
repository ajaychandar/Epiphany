// The Chronicle: one page per year of entries generated from what happened.

import { Rng } from '../engine/rng';
import type { GameState, SimEvent } from '../engine/state';
import { plain, renderEvent } from '../text/templates';
import { h, richText } from './dom';

/** Events the chronicle does not show (noise). */
const HIDDEN = new Set(['heat']);

/** Render text for any events that have none yet (uses the text RNG stream). */
export function fillText(s: GameState) {
  const rng = new Rng(s.textRng);
  for (const ev of s.log) if (ev.text === undefined) ev.text = renderEvent(s, ev, rng);
}

function visible(ev: SimEvent) {
  return !HIDDEN.has(ev.kind);
}

/** How much an entry matters to the story of the year; the top few become the headlines. */
const WEIGHT: Record<string, number> = {
  gameOver: 10, martyr: 8, schism: 8, split: 8, divine: 8, succession: 8, interregnum: 8, crackdown: 7, purge: 7, betrayal: 7, exposed: 7, strike: 7, arrest: 6,
  death: 6, event: 6, goal: 6, alliance: 6, exodus: 6, wing: 5, rival: 5, contested: 5, smear: 5, accused: 5, reveal: 5, newRegion: 5, favour: 4, mission: 4, formation: 4,
  institution: 3, poach: 3, church: 3, testimony: 3, household: 2, rites: 2, group: 3, practice: 3, newCharacter: 2, treasury: 1, strain: 2,
};
const weightOf = (ev: SimEvent) => (ev.kind === 'action' ? 5 : WEIGHT[ev.kind] ?? 2);
const HEADLINES = 3;

export function renderChronicle(s: GameState, onRef: (ref: string) => void): HTMLElement {
  const byYear = new Map<number, SimEvent[]>();
  for (const ev of s.log) {
    if (!visible(ev)) continue;
    if (!byYear.has(ev.year)) byYear.set(ev.year, []);
    byYear.get(ev.year)!.push(ev);
  }
  const pages = [...byYear.entries()].map(([year, evs]) => {
    const stats = s.history.find((x) => x.year === year);
    const ranked = evs.map((ev, i) => ({ ev, i, w: weightOf(ev) })).sort((a, b) => b.w - a.w || a.i - b.i);
    const top = new Set(ranked.slice(0, HEADLINES).filter((x) => x.w >= 3).map((x) => x.i));
    for (const x of ranked) if (x.ev.kind === 'action') top.add(x.i); // what we did is always shown
    const entry = (ev: SimEvent, head: boolean) => h('p', { class: `entry kind-${ev.kind}${ev.kind === 'action' ? ' mine' : ''}${head ? ' headline' : ''}` }, richText(ev.text ?? '', onRef));
    const rest = evs.filter((_, i) => !top.has(i));
    return h(
      'article',
      { class: 'page' },
      h('h2', { class: 'year' }, `Year ${year}`, stats ? h('span', { class: 'year-stats' }, `${stats.followers.toLocaleString()} faithful`) : null),
      ...evs.filter((_, i) => top.has(i)).map((ev) => entry(ev, true)),
      rest.length ? h('details', { class: 'minor', ...(year >= s.year - 1 && top.size === 0 ? { open: 'open' } : {}) }, h('summary', {}, `${rest.length} smaller happening${rest.length === 1 ? '' : 's'}`), ...rest.map((ev) => entry(ev, false))) : null,
    );
  });
  return h('div', { class: 'chronicle' }, ...pages);
}

export function exportChronicle(s: GameState): string {
  const lines: string[] = [];
  let year = -Infinity;
  for (const ev of s.log) {
    if (!visible(ev)) continue;
    if (ev.year !== year) {
      year = ev.year;
      lines.push('', `Year ${year}`, '');
    }
    lines.push(plain(ev.text ?? ''));
  }
  return lines.join('\n').trim() + '\n';
}
