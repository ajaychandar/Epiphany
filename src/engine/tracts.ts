// Tracts: seminaries and schools, when staffed, write and copy short teachings. Preachers, missionaries and
// recruiters carry them into the towns where they work, and each tract in hand adds recruiting pressure there.
// The printed word is seen, so it also adds a little Heat in that realm.
import type { Ctx } from './ctx';
import { activeMembers, charById, clamp, nodeById, playerFaith, realmOfNode, regionById, type Faith, type GameState, type Institution } from './state';

export const TRACTS = {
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

const CARRIERS = new Set(['preacher', 'missionary', 'recruiter']);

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
  for (const c of carriers) {
    if (stock - used < 1) break;
    const take = Math.min(TRACTS.carry, stock - used);
    const node = nodeById(s, c.nodeId);
    node.preach[f.id] = (node.preach[f.id] ?? 0) + take * TRACTS.pressure;
    const realm = realmOfNode(s, node);
    realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + take * TRACTS.heat, 0, 100);
    used += take;
  }
  stock -= used;
  f.tracts = stock;
  if (made >= 1 && s.year % 5 === 0) {
    const where = carriers[0] ? regionById(s, carriers[0].regionId).id : undefined;
    ctx.emit('institution', { event: 'tracts', count: Math.round(made) }, where ? { region: where } : {});
  }
}
