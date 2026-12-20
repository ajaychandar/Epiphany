// Symbols (design doc: Symbols). Every faith has a mark: a base shape holding an
// inner mark, drawn in the faith's colour. The player chooses theirs at
// founding; a breakaway keeps its parent's with one change; a faith that
// teaches in secret keeps its symbol hidden. Pure data and SVG strings, so the
// engine stays free of the DOM.

import { Rng } from './rng';

export const SHAPES = ['circle', 'ring', 'triangle', 'square', 'diamond', 'crescent', 'star'] as const;
export const MARKS = ['eye', 'flame', 'wave', 'key', 'hand', 'tree', 'dot', 'line', 'door'] as const;
export type Shape = (typeof SHAPES)[number];
export type Mark = (typeof MARKS)[number];
export interface FaithSymbol {
  shape: Shape;
  mark: Mark;
}

export const SHAPE_LABEL: Record<Shape, string> = { circle: 'Circle', ring: 'Ring', triangle: 'Triangle', square: 'Square', diamond: 'Diamond', crescent: 'Crescent', star: 'Star' };
export const MARK_LABEL: Record<Mark, string> = { eye: 'Eye', flame: 'Flame', wave: 'Wave', key: 'Key', hand: 'Hand', tree: 'Tree', dot: 'Dot', line: 'Line', door: 'Open door' };

export const SECRET_AT = 5;

export function symbolFor(seed: string, label: string): FaithSymbol {
  const rng = Rng.derive(seed, `symbol:${label}`);
  return { shape: rng.pick([...SHAPES]), mark: rng.pick([...MARKS]) };
}

/** A breakaway keeps its parent's symbol with one change: the shape or the mark. */
export function mutateSymbol(sym: FaithSymbol, seed: string, label: string): FaithSymbol {
  const rng = Rng.derive(seed, `symbol-split:${label}`);
  if (rng.chance(0.5)) return { shape: rng.pick(SHAPES.filter((x) => x !== sym.shape)), mark: sym.mark };
  return { shape: sym.shape, mark: rng.pick(MARKS.filter((x) => x !== sym.mark)) };
}

/** A faith that teaches mysteries keeps its symbol out of sight. */
export const symbolHidden = (secrecy: number) => secrecy >= SECRET_AT;

const MARK_PATH: Record<Mark, string> = {
  eye: '<path d="M4.5 12 Q12 5 19.5 12 Q12 19 4.5 12 Z"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>',
  flame: '<path d="M12 4.5 C15.5 8.5 16.5 11 16.5 13.5 A4.5 4.5 0 0 1 7.5 13.5 C7.5 11.5 9 10.2 9.6 8 C10.7 9.2 11 9.8 11.4 10.4 C12 8.8 12.2 6.8 12 4.5 Z"/>',
  wave: '<path d="M4.5 9.5 q2.4 -2.4 4.8 0 t4.8 0 t4.8 0 M4.5 14.5 q2.4 -2.4 4.8 0 t4.8 0 t4.8 0"/>',
  key: '<circle cx="8.5" cy="12" r="3"/><path d="M11.5 12 H19.5 M17 12 v3 M19.5 12 v2.2"/>',
  hand: '<path d="M8 19.5 V11 M10.7 19.5 V7 M13.4 19.5 V6.5 M16 19.5 V9.5 M8 14.5 L5.2 11.8 M8 19.5 H16"/>',
  tree: '<path d="M12 19.5 V6.5 M12 15 L8 11.5 M12 12.5 L16 9 M12 9.5 L10 7.5"/>',
  dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  line: '<path d="M12 5.5 V18.5"/>',
  door: '<path d="M7.5 19.5 V10 Q7.5 5 12 5 Q16.5 5 16.5 10 V19.5 M16.5 10 L13 11.5 V18.5 L16.5 19.5"/>',
};

/** Where to centre the mark and how big, per shape (the crescent and star hold less). */
const MARK_BOX: Record<Shape, [number, number, number]> = {
  circle: [12, 12, 0.7],
  ring: [12, 12, 0.62],
  triangle: [12, 14.6, 0.52],
  square: [12, 12, 0.74],
  diamond: [12, 12, 0.56],
  crescent: [15.4, 12, 0.4],
  star: [12, 13, 0.46],
};

const SHAPE_SVG: Record<Shape, string> = {
  circle: '<circle cx="12" cy="12" r="10"/>',
  ring: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2.6"/>',
  triangle: '<polygon points="12,2.5 22,20.5 2,20.5"/>',
  square: '<rect x="3" y="3" width="18" height="18" rx="1.5"/>',
  diamond: '<polygon points="12,1.8 22.2,12 12,22.2 1.8,12"/>',
  crescent: '<path d="M16.5 3.5 A9.5 9.5 0 1 0 16.5 20.5 A7.4 7.4 0 1 1 16.5 3.5 Z"/>',
  star: '<polygon points="12,1.8 14.9,8.6 22.2,9.2 16.6,14 18.4,21.2 12,17.3 5.6,21.2 7.4,14 1.8,9.2 9.1,8.6"/>',
};

/** SVG markup (a string) for a symbol. `hidden` draws a veiled, dashed outline instead. */
export function symbolSvg(sym: FaithSymbol, colour: string, size = 20, hidden = false): string {
  const [cx, cy, k] = MARK_BOX[sym.shape];
  const markColour = sym.shape === 'ring' || sym.shape === 'crescent' ? colour : '#f6efe0';
  const mark = `<g transform="translate(${cx} ${cy}) scale(${k}) translate(-12 -12)" fill="none" stroke="${markColour}" color="${markColour}" stroke-width="${(1.8 / k).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${MARK_PATH[sym.mark]}</g>`;
  if (hidden)
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" role="img" aria-label="symbol kept hidden" style="color:${colour}"><g fill="none" stroke="${colour}" stroke-width="1.4" stroke-dasharray="2.4 2.2" opacity="0.75">${SHAPE_SVG[sym.shape].replace(/fill="[^"]*"/, '').replace(/stroke-width="[^"]*"/, '')}</g><text x="12" y="16" text-anchor="middle" font-size="11" fill="${colour}" opacity="0.8">?</text></svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" role="img" aria-label="${SHAPE_LABEL[sym.shape]} with ${MARK_LABEL[sym.mark].toLowerCase()}" style="color:${colour}"><g fill="${colour}" stroke="none">${SHAPE_SVG[sym.shape]}</g>${mark}</svg>`;
}
