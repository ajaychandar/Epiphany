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
  return !HIDDEN.has(ev.kind) || (ev.kind === 'heat' && Number(ev.data.level) >= 40);
}

export function renderChronicle(s: GameState, onRef: (ref: string) => void): HTMLElement {
  const byYear = new Map<number, SimEvent[]>();
  for (const ev of s.log) {
    if (!visible(ev)) continue;
    if (!byYear.has(ev.year)) byYear.set(ev.year, []);
    byYear.get(ev.year)!.push(ev);
  }
  const pages = [...byYear.entries()].map(([year, evs]) => {
    const stats = s.history.find((x) => x.year === year);
    return h(
      'article',
      { class: 'page' },
      h('h2', { class: 'year' }, `Year ${year}`, stats ? h('span', { class: 'year-stats' }, `${stats.followers.toLocaleString()} faithful`) : null),
      ...evs.map((ev) => h('p', { class: `entry kind-${ev.kind}${ev.kind === 'action' ? ' mine' : ''}` }, richText(ev.text ?? '', onRef))),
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
