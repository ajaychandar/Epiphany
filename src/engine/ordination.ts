// Ordination: institutions as breeding grounds. Each year a healthy, staffed institution may raise a new
// named member from the faithful of its region and train them for the work it is built for: seminaries
// make theologians, missionaries and envoys; temples preachers; meeting houses organisers and recruiters;
// schools scholars and envoys; granaries healers.
import { makeCharacter, nameGenFor } from './characters';
import type { Ctx } from './ctx';
import { Rng } from './rng';
import { CLASSES, PERSONAS, STATS, charById, clamp, membersOf, nodeById, regionFollowers, regionById, playerFaith, type ClassName, type InstitutionType, type Persona, type Role, type StatName } from './state';

export const ORDAIN = { cap: 32, base: 0.05, perFollower: 1 / 12000, maxChance: 0.3, minStability: 40, minFollowers: 40, boost: 2, seminary: 1.8 };

/** Roles each institution trains, with weights. */
export const TRAINS: Record<InstitutionType, Partial<Record<Role, number>>> = {
  seminary: { theologian: 3, missionary: 2, envoy: 1 },
  temple: { preacher: 1, crier: 1 },
  meetingHouse: { organiser: 2, recruiter: 1, crier: 2 },
  school: { theologian: 2, envoy: 1, recruiter: 1, crier: 1 },
  granary: { healer: 1 },
};

const KEY_STATS: Partial<Record<Role, StatName[]>> = {
  theologian: ['int', 'dev'],
  missionary: ['cha', 'res'],
  envoy: ['cun', 'cha'],
  preacher: ['cha'],
  crier: ['cha'],
  organiser: ['int'],
  recruiter: ['cha'],
  healer: ['emp'],
};

export function ordinationChance(followers: number, type: InstitutionType, stability: number): number {
  const k = ((ORDAIN.base + followers * ORDAIN.perFollower) * (type === 'seminary' ? ORDAIN.seminary : 1) * stability) / 100;
  return clamp(k, 0, ORDAIN.maxChance);
}

export function ordinationStep(ctx: Ctx) {
  const { s, content } = ctx;
  const faith = playerFaith(s);
  const rng = Rng.derive(s.seed, `ordain:${s.year}`);
  let active = membersOf(s, faith.id).length;
  for (const inst of s.institutions) {
    if (inst.faithId !== faith.id || active >= ORDAIN.cap) continue;
    if (inst.stability < ORDAIN.minStability || !charById(s, inst.staffId)) continue;
    const fol = regionFollowers(s, inst.regionId, faith.id);
    if (fol < ORDAIN.minFollowers || !rng.chance(ordinationChance(fol, inst.type, inst.stability))) continue;
    const trains = TRAINS[inst.type];
    const roles = Object.keys(trains) as Role[];
    const role = rng.weighted(roles, (r) => trains[r] ?? 0)!;
    const region = regionById(s, inst.regionId);
    const node = region.nodeIds.map((id) => nodeById(s, id)).filter((n) => n.members[faith.id]).sort((a, b) => b.pop * (b.members[faith.id].reduce((x, y) => x + y, 0)) - a.pop * (a.members[faith.id].reduce((x, y) => x + y, 0)))[0];
    if (!node) continue;
    const m = node.members[faith.id];
    const persona = rng.weighted(PERSONAS as unknown as Persona[], (p) => m[PERSONAS.indexOf(p)] * node.personaMix[PERSONAS.indexOf(p)] + 1e-6)!;
    const cls = rng.weighted(CLASSES as unknown as ClassName[], (c) => node.classMix[CLASSES.indexOf(c)])!;
    const c = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: region.id, nodeId: node.id, cls, persona, faithId: faith.id });
    for (const k of KEY_STATS[role] ?? []) if (STATS.includes(k)) c.stats[k] = clamp(c.stats[k] + ORDAIN.boost, 1, 20);
    c.role = role;
    c.rank = 0;
    s.characters.push(c);
    active++;
    ctx.emit('institution', { event: 'ordained', type: content.institutions[inst.type].label.toLowerCase(), role }, { who: c.id, region: region.id });
  }
}
