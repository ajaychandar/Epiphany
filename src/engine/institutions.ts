// Institutions: built per region with Coin, staffed by a character, paid for
// every year. Each adds local strength; together they cool Fervor, pull the
// faith toward hierarchy and make rulers nervous. Unpaid, unstaffed or raided
// institutions lose stability and are lost at zero.

import { loyaltyOf } from './characters';
import type { Content, InstitutionSpec } from './content';
import type { Ctx } from './ctx';
import {
  PERSONAS,
  activeMembers,
  charById,
  clamp,
  heatOf,
  nodeById,
  regionById,
  regionFollowers,
  type GameState,
  type Institution,
  type InstitutionType,
  coinFlow,
} from './state';

export const MIN_FOLLOWERS_TO_BUILD = 50;
/** A mission house: a meeting house raised where a missionary of ours has worked a while. */
export const MISSION_HOUSE_FOLLOWERS = 15;
export function missionOn(s: GameState, regionId: string, faithId: string): boolean {
  return s.characters.some((c) => c.faithId === faithId && c.status === 'free' && c.role === 'missionary' && c.regionId === regionId && c.mission?.arrived !== undefined && s.year - c.mission.arrived >= 2);
}

export interface RegionEffects {
  retention: number;
  appeal: number[];
  preach: number;
  relief: number;
  fervor: number;
  heat: number;
  influence: number;
  inheritance: number;
}

function working(i: Institution): number {
  // A shaky institution delivers less.
  return clamp(i.stability / 60, 0, 1);
}

export function institutionsIn(s: GameState, regionId: string, faithId: string): Institution[] {
  return s.institutions.filter((i) => i.regionId === regionId && i.faithId === faithId);
}

export function regionEffects(s: GameState, content: Content, regionId: string, faithId: string): RegionEffects {
  const e: RegionEffects = { retention: 0, appeal: PERSONAS.map(() => 0), preach: 0, relief: 0, fervor: 0, heat: 0, influence: 0, inheritance: 0 };
  for (const inst of institutionsIn(s, regionId, faithId)) {
    const spec: InstitutionSpec = content.institutions[inst.type];
    const k = working(inst);
    e.retention += (spec.retention ?? 0) * k;
    PERSONAS.forEach((p, i) => (e.appeal[i] += (spec.appeal?.[p] ?? 0) * k));
    e.preach += (spec.preach ?? 0) * k;
    e.relief += (spec.relief ?? 0) * k;
    e.fervor += spec.fervor;
    e.heat += spec.heat;
    e.influence += (spec.influence ?? 0) * k;
    e.inheritance += (spec.inheritance ?? 0) * k;
  }
  e.retention = Math.min(0.6, e.retention);
  return e;
}

export function buildError(s: GameState, content: Content, faithId: string, type: InstitutionType, regionId: string): string | null {
  const spec = content.institutions[type];
  if (s.coin < spec.cost) return `${spec.label} costs ${spec.cost} coin.`;
  const need = type === 'meetingHouse' && missionOn(s, regionId, faithId) ? MISSION_HOUSE_FOLLOWERS : MIN_FOLLOWERS_TO_BUILD;
  if (regionFollowers(s, regionId, faithId) < need) return `Needs at least ${need} followers in the region.${type === 'meetingHouse' ? ` (Only ${MISSION_HOUSE_FOLLOWERS} where one of our missionaries has worked for two years.)` : ''}`;
  if (institutionsIn(s, regionId, faithId).some((i) => i.type === type)) return `There is already a ${spec.label.toLowerCase()} there.`;
  return null;
}

function pickStaff(s: GameState, inst: Institution, content: Content): string | null {
  const role = content.institutions[inst.type].staffRole;
  const taken = new Set(s.institutions.map((i) => i.staffId));
  const pool = activeMembers(s, inst.faithId).filter((c) => c.regionId === inst.regionId && !taken.has(c.id));
  pool.sort((a, b) => Number(b.role === role) - Number(a.role === role) || b.stats.int - a.stats.int);
  return pool[0]?.id ?? null;
}

export function build(ctx: Ctx, faithId: string, type: InstitutionType, regionId: string, staffId?: string): Institution | null {
  const { s, content } = ctx;
  if (buildError(s, content, faithId, type, regionId)) return null;
  coinFlow(s, 'building', -content.institutions[type].cost);
  const inst: Institution = { id: `i${s.counters.nextId++}`, type, regionId, faithId, staffId: staffId ?? null, stability: 70, builtYear: s.year };
  inst.staffId ??= pickStaff(s, inst, content);
  s.institutions.push(inst);
  ctx.emit('institution', { event: 'built', type: content.institutions[type].label.toLowerCase() }, { region: regionId, ...(inst.staffId ? { who: inst.staffId } : {}) });
  return inst;
}

/** Yearly upkeep, staffing and stability. Returns total upkeep paid. */
export function institutionsStep(ctx: Ctx): number {
  const { s, content, rng } = ctx;
  let paid = 0;
  for (const inst of [...s.institutions]) {
    if (inst.faithId !== s.playerFaithId) continue;
    const spec = content.institutions[inst.type];
    let delta = 8;
    // Upkeep.
    if (s.coin >= spec.upkeep) {
      coinFlow(s, 'upkeep', -spec.upkeep);
      paid += spec.upkeep;
    } else delta -= 25;
    // Staff.
    let staff = charById(s, inst.staffId);
    if (!staff || staff.status !== 'free' || staff.faithId !== inst.faithId) {
      inst.staffId = pickStaff(s, inst, content);
      staff = charById(s, inst.staffId);
    }
    if (!staff) delta -= 15;
    else {
      if (staff.role === spec.staffRole) delta += 4;
      if (staff.id !== s.faiths.find((f) => f.id === inst.faithId)?.leaderId && loyaltyOf(staff) < 0) delta -= 8;
    }
    // Raids under heavy Heat.
    const heat = heatOf(s, regionById(s, inst.regionId).realmId, inst.faithId);
    delta -= Math.max(0, heat - 50) / 4;
    // Too few members left to use it.
    if (regionFollowers(s, inst.regionId, inst.faithId) < MIN_FOLLOWERS_TO_BUILD / 2) delta -= 10;
    const before = inst.stability;
    inst.stability = clamp(inst.stability + delta + rng.gauss() * 3, 0, 100);
    if (before >= 35 && inst.stability < 35) ctx.emit('institution', { event: 'shaky', type: spec.label.toLowerCase() }, { region: inst.regionId });
    if (inst.stability <= 0) {
      s.institutions.splice(s.institutions.indexOf(inst), 1);
      ctx.emit('institution', { event: heat >= 70 ? 'seized' : 'abandoned', type: spec.label.toLowerCase() }, { region: inst.regionId });
    }
  }
  return paid;
}

/** Institutions pull doctrine toward hierarchy (temples) and pass faith to children (schools). */
export function institutionDrift(ctx: Ctx) {
  const { s, content } = ctx;
  for (const faith of s.faiths) {
    if (faith.kind !== 'movement') continue;
    let pull = 0;
    for (const inst of s.institutions) if (inst.faithId === faith.id) pull += content.institutions[inst.type].authorityPull ?? 0;
    faith.doctrine.authority = clamp(faith.doctrine.authority + pull, -10, 10);
    for (const r of s.regions) {
      const e = regionEffects(s, content, r.id, faith.id);
      if (e.inheritance <= 0) continue;
      for (const id of r.nodeIds) {
        const n = nodeById(s, id);
        const m = n.members[faith.id];
        if (m) n.members[faith.id] = m.map((x) => clamp(x * (1 + e.inheritance), 0, 1));
      }
    }
  }
}
