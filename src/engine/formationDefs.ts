// Emergent formations as data (design doc): movements members start on their
// own when pressure builds. A formation has a pressure score fed by weighted
// terms (not a fixed checklist), a leader chosen by traits, a decision card
// (an event record in content/events/formations.json), and persistent states
// the leadership's answer settles it into, each with yearly effects.

import { DARK, STATS } from './state';
import { validateEffects, type Effects } from './eventDefs';

/** Measures a formation's pressure can draw on, each 0..1 (see formations.ts). */
export const TERMS = [
  'exclusivity', 'fervor', 'persecution', 'zealots', 'martial', 'resolve', 'ruth', 'coin',
  'ascetic', 'devotion', 'mystics', 'secrecy', 'famine', 'revelation', 'mystic', 'inequality', 'strain',
] as const;
export type Term = (typeof TERMS)[number];

export interface FormationState {
  label: string;
  /** Applied every year while the state holds. */
  yearly?: Effects;
  /** Yearly chance its leader breaks away with part of the faith. */
  schismRisk?: number;
  /** May form again after a while (the answer did not settle it for good). */
  retry?: boolean;
}

export interface FormationDef {
  id: string;
  label: string;
  /** The event record that asks the leadership how to answer. */
  event: string;
  /** Pressure at which it forms. */
  at: number;
  pressure: { term: Term; w: number }[];
  /** Who leads it: weights over stats and dark traits. */
  leader: Record<string, number>;
  states: Record<string, FormationState>;
}

class FormationContentError extends Error {}
function fail(path: string, msg: string): never {
  throw new FormationContentError(`Content error at ${path}: ${msg}`);
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validateFormations(raw: unknown, practices: Record<string, unknown>): FormationDef[] {
  if (!isObj(raw) || !Array.isArray(raw.formations)) fail('formations.json', 'expected { formations: [...] }');
  return raw.formations.map((f, i) => {
    const p = `formations[${i}]`;
    if (!isObj(f)) fail(p, 'expected an object');
    for (const k of ['id', 'label', 'event'] as const) if (typeof f[k] !== 'string' || !f[k]) fail(`${p}.${k}`, 'expected a string');
    if (typeof f.at !== 'number') fail(`${p}.at`, 'expected a number');
    if (!Array.isArray(f.pressure) || !f.pressure.length) fail(`${p}.pressure`, 'expected a list of {term, w}');
    for (const t of f.pressure as { term: string; w: number }[]) {
      if (!TERMS.includes(t.term as Term)) fail(`${p}.pressure`, `unknown term ${t.term}`);
      if (typeof t.w !== 'number') fail(`${p}.pressure.${t.term}`, 'expected a weight');
    }
    if (!isObj(f.leader)) fail(`${p}.leader`, 'expected trait weights');
    for (const k of Object.keys(f.leader)) if (!(STATS as readonly string[]).includes(k) && !(DARK as readonly string[]).includes(k)) fail(`${p}.leader`, `unknown trait ${k}`);
    if (!isObj(f.states) || !Object.keys(f.states).length) fail(`${p}.states`, 'expected states');
    for (const [sid, st] of Object.entries(f.states)) {
      if (!isObj(st) || typeof st.label !== 'string') fail(`${p}.states.${sid}`, 'expected a label');
      if (st.yearly !== undefined) validateEffects(st.yearly, `${p}.states.${sid}.yearly`, practices);
    }
    return f as unknown as FormationDef;
  });
}
