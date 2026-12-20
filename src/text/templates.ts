// Fills content/text templates from simulation events. Entity names become
// link tokens [[id|Name]] that the UI makes tappable. Text is rendered once,
// when the event happens, so a later rename only affects later entries.

import chronicle from '../../content/text/chronicle.json';
import { Rng } from '../engine/rng';
import { charById, type GameState, type SimEvent } from '../engine/state';

const TEMPLATES = chronicle as unknown as Record<string, string[]>;
for (const [k, v] of Object.entries(TEMPLATES))
  if (!k.startsWith('_') && (!Array.isArray(v) || v.some((x) => typeof x !== 'string')))
    throw new Error(`content/text/chronicle.json: ${k} must be a list of strings`);

function keysFor(ev: SimEvent): string[] {
  const d = ev.data;
  const keys: string[] = [];
  if (ev.kind === 'policy') keys.push(`policy.${d.stance}`);
  if (ev.kind === 'church') keys.push(`church.${d.move}`);
  if (ev.kind === 'betrayal' && d.kind === 'coup') keys.push(`betrayal.coup.${d.result}`);
  if (ev.kind === 'betrayal') keys.push(`betrayal.${d.kind}`);
  if (ev.kind === 'succession' && d.ruler) keys.push('succession.ruler');
  if (ev.kind === 'succession' && d.anointed) keys.push('succession.anointed');
  if (ev.kind === 'succession' && d.church) keys.push('succession.church');
  if (ev.kind === 'rival') keys.push(`rival.${d.move}`);
  if (ev.kind === 'poach') keys.push(`poach.${d.dir}`);
  if (ev.kind === 'contested') keys.push(`contested.${d.result}`);
  if (ev.kind === 'institution') keys.push(`institution.${d.event}`);
  if (ev.kind === 'mission') keys.push(`mission.${d.event}`);
  if (ev.kind === 'divine') keys.push(`divine.${d.event}`);
  if (ev.kind === 'split') keys.push(`split.${d.event}`);
  if (ev.kind === 'smear') keys.push(`smear.${d.event}`);
  if (ev.kind === 'strike') keys.push(`strike.${d.event}`);
  if (ev.kind === 'household') keys.push(`household.${d.event}`);
  if (ev.kind === 'rites') keys.push(`rites.${d.event}`);
  if (ev.kind === 'persecution') keys.push(`persecution.${d.event}`);
  if (ev.kind === 'alliance') keys.push(`alliance.${d.event}`);
  if (ev.kind === 'wing') keys.push(`wing.${d.event}`);
  if (ev.kind === 'formation') keys.push(`formation.${d.event}`);
  if (ev.kind === 'group') keys.push(`group.${d.event}`);
  if (ev.kind === 'clue') keys.push(`clue.${d.kind}`);
  if (ev.kind === 'practice') keys.push(`practice.${d.event}`);
  if (ev.kind === 'exodus') keys.push(`exodus.${d.cause}`);
  if (ev.kind === 'zeal') keys.push(`zeal.${d.kind}`);
  if (ev.kind === 'strain') keys.push(`strain.${d.level}`);
  if (ev.kind === 'treasury') keys.push(`treasury.${d.event}`);
  if (ev.kind === 'drift') keys.push(`drift.${d.event}`);
  if (ev.kind === 'vision') keys.push(`vision.${d.event}`);
  if (ev.kind === 'variant') keys.push(`variant.${d.event}`);
  if (ev.kind === 'front') keys.push(`front.${d.event}`);
  if (ev.kind === 'capture') keys.push(`capture.${d.event}.${d.band}`, `capture.${d.event}`);
  if (ev.kind === 'favour' && d.level === 95) keys.push('favour.courtship');
  if (ev.kind === 'action') {
    keys.push(`action.${d.action}.${d.kind ?? d.band}`, `action.${d.action}.${d.band}`, `action.${d.action}`);
  }
  keys.push(ev.kind);
  return keys;
}

const link = (id: string, name: string) => `[[${id}|${name}]]`;

function slotValue(s: GameState, ev: SimEvent, slot: string): string | undefined {
  const refs = ev.refs ?? {};
  const pf = s.faiths.find((f) => f.isPlayer)!;
  switch (slot) {
    case 'faith':
      return link(`faith:${pf.id}`, pf.name);
    case 'members':
      return pf.memberName;
    case 'church': {
      const f = s.faiths.find((x) => x.id === refs.church) ?? s.faiths.find((x) => x.id === s.realms[0].churchId);
      return f ? link(`faith:${f.id}`, f.name) : 'the church';
    }
    case 'rival': {
      const f = s.faiths.find((x) => x.id === refs.rival);
      return f ? link(`faith:${f.id}`, f.name) : 'a rival';
    }
    case 'by': {
      const c = charById(s, refs.by);
      return c ? link(`char:${c.id}`, c.name) : '';
    }
    case 'where': {
      const n = s.nodes.find((x) => x.id === refs.where);
      return n ? link(`region:${n.regionId}`, n.name) : undefined;
    }
    case 'region': {
      const r = s.regions.find((x) => x.id === refs.region);
      return r ? link(`region:${r.id}`, r.name) : undefined;
    }
    case 'realm': {
      const r = s.realms.find((x) => x.id === refs.realm);
      return r ? link(`realm:${r.id}`, r.name) : undefined;
    }
  }
  if (refs[slot]) {
    const c = charById(s, refs[slot]);
    if (c) return link(`char:${c.id}`, c.name);
  }
  const v = ev.data[slot];
  return v === undefined ? undefined : String(v);
}

function goalLead(ev: SimEvent): string {
  if (ev.data.event === 'set') return `New aim (${ev.data.years} years): `;
  if (ev.data.event === 'met') return 'Aim achieved: ';
  if (ev.data.event === 'failed') return 'Aim failed: ';
  return '';
}

export function renderEvent(s: GameState, ev: SimEvent, rng?: Rng): string {
  const r = rng ?? new Rng(s.textRng);
  if ((ev.kind === 'event' || ev.kind === 'goal') && typeof ev.data.text === 'string') {
    // Authored event text is its own template.
    const out = ev.data.text.replace(/\{(\w+)\}/g, (m, slot: string) => slotValue(s, ev, slot) ?? m);
    const lead = ev.kind === 'goal' ? goalLead(ev) : '';
    return lead + out.charAt(0).toUpperCase() + out.slice(1);
  }
  for (const key of keysFor(ev)) {
    const variants = TEMPLATES[key];
    if (!variants?.length) continue;
    // Prefer variants whose slots this event can fill (e.g. no {prev} after an interregnum).
    const fillable = variants.filter((v) => [...v.matchAll(/\{(\w+)\}/g)].every((m) => slotValue(s, ev, m[1]) !== undefined));
    if (!fillable.length) continue;
    const t = r.pick(fillable);
    const out = t.replace(/\{(\w+)\}/g, (m, slot: string) => slotValue(s, ev, slot) ?? m);
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  return `[${ev.kind}]`;
}

/** Strip link tokens for plain-text export. */
export function plain(text: string): string {
  return text.replace(/\[\[[^|\]]*\|([^\]]*)\]\]/g, '$1');
}

/** Fill an authored string's slots against the given refs (event cards, choice labels). */
export function fillSlots(s: GameState, text: string, refs: Record<string, string>, data: SimEvent['data'] = {}): string {
  const ev: SimEvent = { year: s.year, kind: 'event', data, refs };
  return text.replace(/\{(\w+)\}/g, (m, slot: string) => slotValue(s, ev, slot) ?? m);
}
