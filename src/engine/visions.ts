// Visions (design doc: mystic revelation). A devout member of a faith with
// mystical practices, or one that believes prophecy is ongoing, may see a
// vision: a new tenet that moves one doctrine axis the way the seer's persona
// wants, or a call to take up a practice. The leadership answers:
//
//  Endorse: the tenet becomes doctrine (axis +-3), the seer becomes a prophet
//    with a voice in doctrine, fervor rises. Purists resent a vision that
//    leads away from the founding and welcome one that leads back.
//  Make optional: a gentler shift (+-1.5); those who wish keep it.
//  Suppress: the seer nurses a grievance and leans toward heresy; the canon
//    closes a little. A faith with a closed canon suppresses at less cost.
//  Ignore: after two years the vision spreads anyway (half the shift), and the
//    seer feels unheard.
//
// AI-run movements answer their own visions at once.

import { KIN, addGrievance } from './kin';
import { remember } from './characters';
import type { Ctx } from './ctx';
import { MAX_PRACTICES, controlProfile } from './control';
import { statMod } from './dice';
import { breakaway } from './schism';
import {
  activeMembers,
  charById,
  clamp,
  nodeById,
  playerFaith,
  type Axis,
  type Character,
  type Faith,
  type Vision,
  type VisionResponse,
} from './state';

export const VISIONS = {
  /** Devotion a seer needs. */
  minDevotion: 14,
  /** Base yearly chance of a vision, before practices and prophecy. */
  base: 0.04,
  perMystical: 0.05,
  /** Extra chance at revelation +10. */
  prophecy: 0.1,
  /** Doctrine shift of an endorsed tenet. */
  shift: 3,
  /** Years before an unanswered vision resolves itself. */
  patience: 2,
};

export function seers(s: Ctx['s'], f: Faith): Character[] {
  return activeMembers(s, f.id).filter((c) => c.id !== f.leaderId && c.stats.dev >= VISIONS.minDevotion);
}

/** Yearly chance that this faith sees a vision. */
export function visionChance(ctx: Ctx, f: Faith): number {
  const mystical = f.practices.filter((p) => ctx.content.visions.mystical.includes(p)).length;
  const n = seers(ctx.s, f).length;
  if (!n) return 0;
  const rev = f.doctrine.revelation;
  const p = VISIONS.base + mystical * VISIONS.perMystical + (Math.max(0, rev) / 10) * VISIONS.prophecy;
  return clamp(p * (rev < -5 ? 0.5 : 1) * Math.min(1, n / 3), 0, 0.4);
}

function drawVision(ctx: Ctx, f: Faith): Vision | null {
  const { s, rng, content } = ctx;
  const pool = seers(s, f);
  if (!pool.length) return null;
  const seer = rng.weighted(pool, (c) => c.stats.dev - 12)!;
  // Sometimes a vision calls for a practice the faith does not yet keep.
  const missing = content.visions.callable.filter((p) => !f.practices.includes(p));
  if (missing.length && f.practices.length < MAX_PRACTICES && rng.chance(0.25))
    return { seerId: seer.id, year: s.year, kind: 'practice', practice: rng.pick(missing) };
  // Otherwise a tenet along an axis the seer's persona cares about, with room to move.
  const w = content.personas[seer.persona].weights;
  const axes = (Object.keys(w) as Axis[]).filter((ax) => Math.abs(f.doctrine[ax] + Math.sign(w[ax]!) * VISIONS.shift) <= 10);
  if (!axes.length) return null;
  const axis = rng.weighted(axes, (ax) => Math.abs(w[ax]!))!;
  const dir = (Math.sign(w[axis]!) || 1) as 1 | -1;
  const words = content.visions.tenets[axis][dir > 0 ? 'up' : 'down'];
  const known = new Set(f.tenets.map((t) => t.text));
  const fresh = words.filter((t) => !known.has(t));
  if (!fresh.length) return null;
  return { seerId: seer.id, year: s.year, kind: 'tenet', axis, dir, tenet: rng.pick(fresh) };
}

/** Does this vision lead back toward the founding doctrine? */
export function towardFounding(f: Faith, v: Vision): boolean {
  if (v.kind !== 'tenet' || !v.axis || !v.dir) return false;
  const now = Math.abs(f.doctrine[v.axis] - f.founding[v.axis]);
  const after = Math.abs(f.doctrine[v.axis] + v.dir * VISIONS.shift - f.founding[v.axis]);
  return after < now;
}

/**
 * Silenced prophets do not stop believing: they believe their own revelation.
 * A suppressed seer may hold separate gatherings (a warning), then walk out and
 * found a breakaway. A voice in doctrine, or an endorsed vision, heals it;
 * hearing grievances openly brings the gatherings back in for a while.
 */
function silencedProphets(ctx: Ctx, f: Faith) {
  const { s, rng, content } = ctx;
  const surveillance = controlProfile(s, content, f).surveillance;
  for (const c of activeMembers(s, f.id)) {
    if (!c.tags.includes('suppressed') || c.id === f.leaderId) continue;
    // Watchful groups catch gatherings early; under a closed canon silence is expected.
    const p =
      clamp(0.025 + statMod(c.stats.cha) * 0.01 + (Math.max(0, f.doctrine.revelation) / 10) * 0.05 + (f.strain / 100) * 0.04, 0.005, 0.12) *
      (1 - surveillance * 0.8) *
      (f.doctrine.revelation < 0 ? 0.6 : 1);
    if (!rng.chance(p)) continue;
    if (!c.tags.includes('gathering')) {
      c.tags.push('gathering');
      if (f.isPlayer) ctx.emit('vision', { event: 'gathering' }, { who: c.id });
    } else {
      c.tags = c.tags.filter((t) => t !== 'gathering' && t !== 'suppressed');
      breakaway(ctx, c, f, clamp(0.06 + statMod(c.stats.cha) * 0.03 + c.rank * 0.03, 0.03, 0.3), 'revelation');
      return; // one walkout a year
    }
  }
}

/** Yearly: unanswered visions resolve themselves; new visions come; silenced prophets gather. */
export function visionsStep(ctx: Ctx) {
  const { s, rng } = ctx;
  for (const f of s.faiths) if (f.kind === 'movement' && f.isPlayer) silencedProphets(ctx, f);
  for (const f of s.faiths) {
    if (f.kind !== 'movement') continue;
    if (f.vision && s.year - f.vision.year >= VISIONS.patience) applyVision(ctx, f, null);
    if (f.vision || !rng.chance(visionChance(ctx, f))) continue;
    const v = drawVision(ctx, f);
    if (!v) continue;
    if (!f.isPlayer) {
      // Rival movements: the bold embrace prophecy, the cautious contain it.
      f.vision = v;
      applyVision(ctx, f, rng.chance(0.4 + (f.ai?.aggression ?? 0.5) * 0.4 - (f.doctrine.revelation < 0 ? 0.3 : 0)) ? 'endorse' : 'suppress');
      continue;
    }
    f.vision = v;
    ctx.emit(
      'vision',
      v.kind === 'tenet'
        ? { event: 'tenet', tenet: v.tenet!, shift: ctx.content.drift[v.axis!][v.dir! > 0 ? 'up' : 'down'] }
        : { event: 'practice', practice: ctx.content.practices[v.practice!].label },
      { who: v.seerId },
    );
  }
}

/** Answer the pending vision. response null = ignored too long. */
export function applyVision(ctx: Ctx, f: Faith, response: VisionResponse | null) {
  const { s, content } = ctx;
  const v = f.vision;
  if (!v) return;
  f.vision = undefined;
  const seer = charById(s, v.seerId);
  const alive = seer && seer.status !== 'dead' && seer.status !== 'departed' && seer.faithId === f.id;
  const back = towardFounding(f, v);
  const k = response === 'endorse' ? 1 : response === 'optional' || response === null ? 0.5 : 0;
  if (k > 0) {
    if (v.kind === 'tenet') {
      f.doctrine[v.axis!] = clamp(f.doctrine[v.axis!] + v.dir! * VISIONS.shift * k, -10, 10);
      f.tenets.push({ text: v.tenet!, year: s.year, seerId: v.seerId, ...(k < 1 ? { optional: true } : {}) });
    } else if (k === 1 && f.practices.length < MAX_PRACTICES && !f.practices.includes(v.practice!)) f.practices.push(v.practice!);
    // Accepting prophecy makes a faith expect more of it.
    if (response) f.doctrine.revelation = clamp(f.doctrine.revelation + 0.5 * k, -10, 10);
    for (const n of s.nodes) if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] + (response === 'endorse' ? 5 : 2), 0, 100);
  }
  if (response === 'suppress') {
    f.doctrine.revelation = clamp(f.doctrine.revelation - 0.5, -10, 10);
    if (alive) {
      const n = nodeById(s, seer.nodeId);
      if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - 4, 0, 100);
    }
  }
  if (alive) {
    if (response === 'endorse') {
      seer.rank = Math.max(1, seer.rank);
      seer.loyalty.gratitude += 15;
      for (const t of ['prophet', 'voice']) if (!seer.tags.includes(t)) seer.tags.push(t);
      seer.tags = seer.tags.filter((t) => t !== 'suppressed' && t !== 'gathering');
    } else if (response === 'optional') seer.loyalty.gratitude += 5;
    else if (response === 'suppress') {
      // A closed canon makes silence expected; an open one makes it a wound.
      remember(seer, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight: f.doctrine.revelation < 0 ? 6 : 10 });
      if (!seer.tags.includes('suppressed')) seer.tags.push('suppressed');
      if (f.isPlayer) addGrievance(f, seer.regionId, KIN.silenced); // the seer's region remembers
    } else remember(seer, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight: 4 });
  }
  // Purists: a tenet that leads away from the founding offends them; one that leads back pleases them.
  if (k > 0 && v.kind === 'tenet')
    for (const c of activeMembers(s, f.id))
      if (c.id !== v.seerId && c.id !== f.leaderId && c.stats.dev >= 13) {
        if (back) c.loyalty.gratitude += 3 * k;
        else remember(c, { year: s.year, kind: 'slighted', about: f.leaderId ?? undefined, weight: 2 * k });
      }
  if (f.isPlayer)
    ctx.emit('vision', { event: response ?? 'ignored', ...(v.kind === 'tenet' ? { tenet: v.tenet! } : { practice: content.practices[v.practice!].label }) }, alive ? { who: v.seerId } : {});
}

/** Player action: answer the pending vision. */
export function answerVision(ctx: Ctx, response: VisionResponse) {
  applyVision(ctx, playerFaith(ctx.s), response);
}
