// Tracts: seminaries and schools, when staffed, write and copy short teachings. Preachers, missionaries and
// recruiters carry them into the towns where they work, and each tract in hand adds recruiting pressure there.
// The printed word is seen, so it also adds a little Heat in that realm.
import { neighbours } from './network';
import type { Ctx } from './ctx';
import { activeMembers, charById, clamp, nodeById, nodeShare, playerFaith, realmOfNode, regionById, type Faith, type GameState, type Institution } from './state';

/** What the tracts are written to bring about among our own people. */
export const AIMS = ['marriage', 'children', 'giving', 'obedience'] as const;
export type TractAim = (typeof AIMS)[number];
export const AIM_LABEL: Record<TractAim, [string, string]> = {
  marriage: ['Marriage', 'Young members are urged to wed within the faith: more weddings.'],
  children: ['Children', 'Families are urged to have children and raise them in the faith: more births, and more of the young keep the faith.'],
  giving: ['Giving', 'Members are urged to give: higher offerings and tithes.'],
  obedience: ['Obedience', 'Members are taught to trust the leadership: belief deepens, doubt is shamed.'],
};

export const TRACTS = {
  /** The most a campaign can lean on the flock, reached at this many tracts used in a year. */
  fullForce: 24,
  targetFervor: 0.5,
  targetHostility: 0.25,
  strain: 0.4,
  notoriety: 0.15,
  doubt: 0.2,
  obey: 0.12,
  /** Per staffed seminary per year: base plus the staff member's Intellect over this divisor. */
  seminary: 3,
  school: 1,
  perInt: 0.4,
  theologianBonus: 1.5,
  /** Most tracts a carrier can use in a year, and the preaching pressure each adds. */
  carry: 6,
  pressure: 0.003,
  heat: 0.05,
  /** Stock lost each year to damp, burning and use. */
  loss: 0.25,
  cap: 400,
};

const CARRIERS = new Set(['preacher', 'missionary', 'recruiter', 'crier']);

/** Share of each class who can read: the medieval world is mostly unlettered. */
export const LITERACY = [0.01, 0.03, 0.2, 0.55, 0.9];
export const literacyOf = (classMix: number[]): number => classMix.reduce((a, x, i) => a + x * (LITERACY[i] ?? 0), 0);
/** A crier reads aloud and is heard by all; others hand the page to those who can read it. */
export function reach(role: string | null, classMix: number[]): number {
  return role === 'crier' ? 1 : 0.3 + 0.7 * literacyOf(classMix);
}

export function tractFocusError(s: GameState, target: string | null, aim: string | null): string | null {
  if (target !== null && !s.faiths.some((f) => f.id === target && f.kind === 'movement' && !f.isPlayer)) return 'No such faith.';
  if (aim !== null && !(AIMS as readonly string[]).includes(aim)) return 'No such aim.';
  return null;
}

export function setTractFocus(ctx: Ctx, target: string | null, aim: TractAim | null) {
  const f = playerFaith(ctx.s);
  f.tractTarget = target ?? undefined;
  f.tractAim = aim ?? undefined;
  const name = target ? ctx.s.faiths.find((x) => x.id === target)?.name : undefined;
  ctx.emit('institution', { event: 'tractFocus', target: name ?? 'the unconvinced', aim: aim ? AIM_LABEL[aim][0].toLowerCase() : 'nothing in particular' }, {});
}

/** How hard the campaign leans on the flock this year, 0..1 (zero without an aim). */
export function tractForce(f: Faith): number {
  return f.tractAim ? Math.min(1, (f.tractForce ?? 0)) : 0;
}

export function staffError(s: GameState, instId: string, charId: string): string | null {
  const inst = s.institutions.find((i) => i.id === instId);
  const c = charById(s, charId);
  if (!inst || inst.faithId !== s.playerFaithId) return 'No such institution.';
  if (!c || c.faithId !== s.playerFaithId || c.status !== 'free') return 'They are not free to serve.';
  if (c.regionId !== inst.regionId) return 'They must live in the same region as the institution.';
  if (s.institutions.some((i) => i.id !== inst.id && i.staffId === c.id)) return 'They already run another institution.';
  return null;
}

export function assignStaff(ctx: Ctx, instId: string, charId: string) {
  const inst = ctx.s.institutions.find((i) => i.id === instId)!;
  inst.staffId = charId;
}

export function tractYield(s: GameState, inst: Institution): number {
  if (inst.type !== 'seminary' && inst.type !== 'school') return 0;
  if (inst.stability < 30) return 0;
  const staff = charById(s, inst.staffId);
  if (!staff || staff.status !== 'free') return 0;
  const base = inst.type === 'seminary' ? TRACTS.seminary : TRACTS.school;
  return (base + staff.stats.int * TRACTS.perInt) * (staff.role === 'theologian' ? TRACTS.theologianBonus : 1);
}

export function tractsStep(ctx: Ctx) {
  const { s } = ctx;
  const f: Faith = playerFaith(s);
  let made = 0;
  for (const inst of s.institutions) if (inst.faithId === f.id) made += tractYield(s, inst);
  let stock = Math.min(TRACTS.cap, (f.tracts ?? 0) * (1 - TRACTS.loss) + made);
  const carriers = activeMembers(s, f.id).filter((c) => c.status === 'free' && c.role && CARRIERS.has(c.role));
  let used = 0;
  let ownUsed = 0;
  const target = f.tractTarget ? s.faiths.find((x) => x.id === f.tractTarget) : undefined;
  for (const c of carriers) {
    if (stock - used < 1) break;
    const take = Math.min(c.role === 'crier' ? TRACTS.carry + 4 : TRACTS.carry, stock - used);
    const node = nodeById(s, c.nodeId);
    const eff = take * reach(c.role, node.classMix);
    const realm = realmOfNode(s, node);
    const rivalHere = target && nodeShare(node, target.id) > 0.01;
    if (rivalHere && target) {
      // Aimed at the rival's flock: the tracts shake their commitment and make them easier to win.
      node.fervor[target.id] = clamp((node.fervor[target.id] ?? 0) - eff * TRACTS.targetFervor, 0, 100);
      node.preach[f.id] = (node.preach[f.id] ?? 0) + eff * TRACTS.pressure * 0.5;
      if (target.hostility !== undefined) target.hostility = clamp(target.hostility + eff * TRACTS.targetHostility, 0, 100);
    } else {
      node.preach[f.id] = (node.preach[f.id] ?? 0) + eff * TRACTS.pressure;
      if (nodeShare(node, f.id) > 0.01) ownUsed += eff;
      if (c.role === 'crier')
        for (const nb of neighbours(s, node.id)) if (nb.node.regionId === node.regionId) nb.node.preach[f.id] = (nb.node.preach[f.id] ?? 0) + eff * TRACTS.pressure * 0.35;
    }
    realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + take * TRACTS.heat, 0, 100);
    used += take;
  }
  f.tractForce = f.tractAim ? Math.min(1, ownUsed / TRACTS.fullForce) : 0;
  if (f.tractAim && f.tractForce > 0) {
    const force = f.tractForce;
    f.strain = clamp(f.strain + force * TRACTS.strain, 0, 100);
    f.notoriety = clamp(f.notoriety + force * TRACTS.notoriety, 0, 100);
    for (const c of activeMembers(s, f.id)) {
      if (f.tractAim === 'obedience' && c.id !== f.leaderId) c.loyalty.belief += force * TRACTS.obey;
      if (c.persona === 'skeptic') c.loyalty.belief -= force * TRACTS.doubt; // they smell the manoeuvre
    }
  }
  stock -= used;
  f.tracts = stock;
  if (made >= 1 && s.year % 5 === 0) {
    const where = carriers[0] ? regionById(s, carriers[0].regionId).id : undefined;
    ctx.emit('institution', { event: 'tracts', count: Math.round(made) }, where ? { region: where } : {});
  }
}
