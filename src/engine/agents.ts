// Saboteurs. Rivals plant agents who look like ordinary converts (a hidden
// agentOf flag). Agents leak plans, skim coin and spread rumours; each act
// leaves a clue in the Chronicle and a trace on the agent. The player builds
// evidence through investigations (Cunning against Cunning) and may accuse;
// a wrong accusation damages loyalty across the faith.

import { loyaltyOf, makeCharacter, nameGenFor, remember } from './characters';
import type { Ctx } from './ctx';
import { bandScale, contest, statMod, type CheckResult } from './dice';
import {
  CLASSES,
  PERSONAS,
  activeMembers,
  charById,
  clamp,
  heatOf,
  nodeById,
  nodeShare,
  playerFaith,
  realmOfNode,
  rel,
  type Character,
  type ClassName,
  type GameState,
  type Persona,
} from './state';

export const EXPOSE_AT = 100;

export function agentsOf(s: GameState, plantedBy?: string): Character[] {
  return s.characters.filter((c) => c.agentOf && c.status !== 'dead' && c.status !== 'departed' && (!plantedBy || c.agentOf === plantedBy) && c.faithId === s.playerFaithId);
}

/** Churches and rival movements plant agents, more often when Heat is high or the faith is gaining. */
export function plantAgents(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const faith = playerFaith(s);
  const planters: { id: string; realmId: string | null; cun: number }[] = [];
  for (const realm of s.realms) {
    const church = s.faiths.find((f) => f.id === realm.churchId)!;
    const priest = charById(s, church.leaderId);
    if (priest && priest.status === 'free') planters.push({ id: church.id, realmId: realm.id, cun: priest.stats.cun });
  }
  for (const f of s.faiths)
    if (f.kind === 'movement' && !f.isPlayer) {
      const l = charById(s, f.leaderId);
      if (l && l.status === 'free') planters.push({ id: f.id, realmId: null, cun: l.stats.cun });
    }
  for (const p of planters) {
    if (agentsOf(s, p.id).length) continue;
    const nodes = s.nodes.filter((n) => nodeShare(n, faith.id) * n.pop >= 40 && (!p.realmId || realmOfNode(s, n).id === p.realmId));
    if (!nodes.length) continue;
    const heat = p.realmId ? heatOf(s, p.realmId) : 30;
    if (!rng.chance(0.02 + heat / 1000 + (p.cun - 10) / 300)) continue;
    const node = rng.weighted(nodes, (n) => nodeShare(n, faith.id) * n.pop)!;
    const persona = rng.weighted(PERSONAS as unknown as Persona[], (x) => node.members[faith.id][PERSONAS.indexOf(x)] * node.personaMix[PERSONAS.indexOf(x)])!;
    const cls = rng.weighted(CLASSES as unknown as ClassName[], (c) => node.classMix[CLASSES.indexOf(c)])!;
    const c = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: node.regionId, nodeId: node.id, cls, persona, faithId: faith.id });
    c.agentOf = p.id;
    c.stats.cun = Math.max(c.stats.cun, 11 + rng.int(0, 5)); // agents are chosen for guile
    c.loyalty.belief = 5; // a convincing cover
    c.loyalty.gratitude = 10;
    s.characters.push(c);
    // Indistinguishable from any other standout convert.
    ctx.emit('newCharacter', {}, { who: c.id, where: node.id });
  }
}

/** Agents act: leak, skim, whisper. Some genuinely convert. */
export function agentsStep(ctx: Ctx) {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  for (const a of agentsOf(s)) {
    if (a.status !== 'free') continue;
    // Living among believers can turn an agent.
    if (a.stats.dev >= 12 && rng.chance(0.04 + Math.max(0, a.loyalty.belief) / 400)) {
      a.agentOf = undefined;
      remember(a, { year: s.year, kind: 'debt', weight: 5, note: 'turned' });
      continue;
    }
    // Agents act when there is something worth doing and they can do it unseen.
    if (!rng.chance(0.35 + (a.stats.cun - 10) / 40)) continue;
    const act = rng.weighted(['leak', 'skim', 'whisper'] as const, (k) => (k === 'skim' ? (s.coin > 15 ? 1 : 0) : 1))!;
    remember(a, { year: s.year, kind: 'debt', weight: 3, note: `sabotage:${act}` });
    const realm = realmOfNode(s, nodeById(s, a.nodeId));
    switch (act) {
      case 'leak':
        realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 4, 0, 100);
        ctx.emit('clue', { kind: 'leak' }, { realm: realm.id });
        break;
      case 'skim': {
        const amount = Math.min(s.coin, rng.int(4, 10));
        s.coin -= amount;
        ctx.emit('clue', { kind: 'skim', amount }, {});
        break;
      }
      case 'whisper': {
        const victims = activeMembers(s, faith.id).filter((c) => c.id !== a.id && c.id !== faith.leaderId && c.rank >= 1);
        const v = rng.pick(victims.length ? victims : [a]);
        if (v !== a) remember(v, { year: s.year, kind: 'slighted', about: faith.leaderId ?? undefined, weight: 4, note: 'rumour' });
        ctx.emit('clue', { kind: 'whisper' }, v !== a ? { who: v.id } : {});
        break;
      }
    }
  }
  // A spymaster quietly gathers evidence on agents nearby.
  for (const spy of activeMembers(s, faith.id).filter((c) => c.role === 'spymaster')) {
    for (const a of agentsOf(s)) {
      if (realmOfNode(s, nodeById(s, a.nodeId)).id !== realmOfNode(s, nodeById(s, spy.nodeId)).id) continue;
      if (contest(rng, statMod(spy.stats.cun), statMod(a.stats.cun)).margin >= 0) addEvidence(ctx, a, 10 + sabotageCount(a) * 3);
    }
  }
}

function sabotageCount(c: Character): number {
  return c.memory.filter((m) => m.note?.startsWith('sabotage:')).length;
}

function addEvidence(ctx: Ctx, c: Character, n: number) {
  c.evidence = clamp((c.evidence ?? 0) + n, 0, EXPOSE_AT);
  if (c.agentOf && c.evidence >= EXPOSE_AT) expose(ctx, c);
}

/** Investigate a suspect. Agents leave evidence in proportion to what they have done; the innocent leave noise. */
export function investigate(ctx: Ctx, suspectId: string): CheckResult | null {
  const { s, rng } = ctx;
  const faith = playerFaith(s);
  const suspect = charById(s, suspectId);
  if (!suspect || suspect.faithId !== faith.id) return null;
  const spies = activeMembers(s, faith.id).filter((c) => c.id !== suspect.id);
  const inv = spies.sort((a, b) => Number(b.role === 'spymaster') - Number(a.role === 'spymaster') || b.stats.cun - a.stats.cun)[0];
  if (!inv) return null;
  const r = contest(rng, statMod(inv.stats.cun) + (inv.role === 'spymaster' ? 2 : 0), statMod(suspect.stats.cun));
  const k = bandScale(r.band);
  const gain = suspect.agentOf ? Math.round((20 + sabotageCount(suspect) * 8) * Math.max(0.25, k)) : Math.round(rng.int(0, 12) * k);
  // Being watched is noticed.
  if (r.band === 'failure' || r.band === 'partial') remember(suspect, { year: s.year, kind: 'slighted', about: faith.leaderId ?? undefined, weight: suspect.agentOf ? 0.5 : 3, note: 'watched' });
  ctx.emit('action', { action: 'investigate', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, gain }, { who: suspect.id, by: inv.id });
  addEvidence(ctx, suspect, gain);
  return r;
}

function expose(ctx: Ctx, a: Character) {
  const { s } = ctx;
  const faith = playerFaith(s);
  const planter = s.faiths.find((f) => f.id === a.agentOf);
  a.status = 'departed';
  a.role = null;
  a.vis = { mach: 2, narc: 2, ruth: 2 };
  // Exposing a church's spy embarrasses it before the ruler; a rival's spy costs it followers' trust.
  const realm = realmOfNode(s, nodeById(s, a.nodeId));
  if (planter?.kind === 'church') {
    realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) - 8, 0, 100);
    const r = rel(realm, faith.id);
    r.churchGrudge += 15; // humiliated, the church will want revenge
    r.trust += 5; // and the ruler sees the church played dirty
  }
  else if (planter) for (const n of s.nodes) if (n.members[planter.id]) n.members[planter.id] = n.members[planter.id].map((x) => x * 0.92);
  for (const o of activeMembers(s, faith.id)) o.loyalty.belief += 2; // vindication
  ctx.emit('exposed', {}, { who: a.id, rival: a.agentOf ?? '' });
  a.agentOf = undefined;
}

/** Accuse someone openly. Right: they are exposed. Wrong: the paranoia trap. */
export function accuse(ctx: Ctx, suspectId: string) {
  const { s } = ctx;
  const faith = playerFaith(s);
  const c = charById(s, suspectId);
  if (!c || c.faithId !== faith.id || c.id === faith.leaderId) return;
  if (c.agentOf) {
    expose(ctx, c);
    return;
  }
  remember(c, { year: s.year, kind: 'grudge', about: faith.leaderId ?? undefined, weight: 30, note: 'falsely accused' });
  c.evidence = 0;
  for (const o of activeMembers(s, faith.id)) {
    if (o.id === c.id || o.id === faith.leaderId) continue;
    const close = o.kin.includes(c.id) || o.nodeId === c.nodeId;
    remember(o, { year: s.year, kind: 'slighted', about: faith.leaderId ?? undefined, weight: close ? 10 : 2, note: 'witch-hunt' });
  }
  ctx.emit('accused', { loyalty: Math.round(loyaltyOf(c)) }, { who: c.id });
}
