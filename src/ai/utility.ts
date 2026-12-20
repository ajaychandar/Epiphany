// Utility AI for AI-run movements (rival upstarts and breakaways).
// Each year a movement scores its available moves from its goals, its
// personality and the current state, and plays the best one (with a little
// noise so it isn't predictable). Rulers and churches are still the thin
// threshold scaffolding in engine/actors.ts.

import { loyaltyOf, makeCharacter, nameGenFor, remember } from '../engine/characters';
import { realmFollowersPop } from '../engine/actors';
import type { Content } from '../engine/content';
import { statMod } from '../engine/dice';
import { publicness } from '../engine/growth';
import { regionEffects } from '../engine/institutions';
import { controlProfile } from '../engine/control';
import type { Ctx } from '../engine/ctx';
import { exposure } from '../engine/growth';
import { appealDelta } from '../engine/personas';
import { KIN, claimTrueFaith, denounce, disposition, zealots } from '../engine/kin';
import {
  CLASSES,
  PERSONAS,
  activeMembers,
  charById,
  clamp,
  heatOf,
  nodeById,
  nodeShare,
  followers,
  realmOfNode,
  CHURCH_MOVES,
  STANCES,
  rel,
  type Character,
  type ChurchMove,
  type ClassName,
  type Faith,
  type GameState,
  type NetNode,
  type Persona,
  type Realm,
  type Stance,
} from '../engine/state';

type Move =
  | { kind: 'expand'; node: NetNode }
  | { kind: 'poach'; node: NetNode }
  | { kind: 'court'; target: string }
  | { kind: 'lieLow'; realmId: string }
  | { kind: 'denounce'; realmId: string }
  | { kind: 'claim'; node: NetNode }
  | { kind: 'zealots' };

export function rivalAiStep(ctx: Ctx) {
  const { s } = ctx;
  const total = s.faiths.filter((f) => f.kind === 'movement').reduce((a, f) => a + followers(s, f.id), 0);
  const leading = total > 0 && followers(s, s.playerFaithId) / total >= 0.35;
  for (const faith of s.faiths) {
    if (faith.kind !== 'movement' || faith.isPlayer) continue;
    if (!ensureLeader(ctx, faith)) continue;
    const move = chooseMove(ctx, faith);
    if (move) play(ctx, faith, move);
    // Rivals close ranks against a runaway leader: they take a second move a year.
    if (leading && ctx.s.year % 2 === 0) {
      const again = chooseMove(ctx, faith);
      if (again) play(ctx, faith, again);
    }
  }
}

/** An AI movement whose leader is gone raises a new one from its strongest node, or dies out. */
function ensureLeader(ctx: Ctx, faith: Faith): boolean {
  const { s, rng, content } = ctx;
  const leader = charById(s, faith.leaderId);
  if (leader && leader.status === 'free' && leader.faithId === faith.id) return true;
  const heirs = activeMembers(s, faith.id);
  if (heirs.length) {
    const h = heirs.sort((a, b) => b.stats.cha + b.stats.res - (a.stats.cha + a.stats.res))[0];
    faith.leaderId = h.id;
    h.rank = 3;
    h.role = 'founder';
    faith.successions++;
    return true;
  }
  let best: NetNode | null = null;
  for (const n of s.nodes) if (!best || nodeShare(n, faith.id) * n.pop > nodeShare(best, faith.id) * best.pop) best = n;
  if (!best || nodeShare(best, faith.id) * best.pop < 30) return false;
  const persona = rng.weighted(PERSONAS as unknown as Persona[], (p) => best!.members[faith.id][PERSONAS.indexOf(p)])!;
  const cls = rng.weighted(CLASSES as unknown as ClassName[], (c) => best!.classMix[CLASSES.indexOf(c)])!;
  const c = makeCharacter(s, rng, nameGenFor(s, rng), content, { regionId: best.regionId, nodeId: best.id, cls, persona, faithId: faith.id });
  c.rank = 3;
  c.role = 'founder';
  s.characters.push(c);
  faith.leaderId = c.id;
  faith.successions++;
  return true;
}

function chooseMove(ctx: Ctx, faith: Faith): Move | null {
  const { s, rng, content } = ctx;
  const ai = faith.ai ?? { aggression: 0.5, caution: 0.5 };
  const leader = charById(s, faith.leaderId)!;
  const options: { move: Move; u: number }[] = [];
  const pid = s.playerFaithId;
  // Expand: the node where a push converts the most, among the faith's nodes and their neighbours.
  let bestExpand: { node: NetNode; v: number } | null = null;
  let bestPoach: { node: NetNode; v: number } | null = null;
  for (const n of s.nodes) {
    const own = nodeShare(n, faith.id);
    const e = exposure(s, n, faith.id);
    if (own <= 0 && e <= 0.005) continue;
    const d = appealDelta(s, content, n, faith);
    const pull = d.reduce((a, x, i) => a + Math.max(0, x) * n.personaMix[i], 0);
    const v = pull * (1 - own) * (0.3 + e);
    if (!bestExpand || v > bestExpand.v) bestExpand = { node: n, v };
    const theirs = nodeShare(n, pid);
    if (theirs > 0.005) {
      const pv = theirs * (1 - (n.fervor[pid] ?? 0) / 100) * (0.3 + e);
      if (!bestPoach || pv > bestPoach.v) bestPoach = { node: n, v: pv };
    }
  }
  const heatAt = (n: NetNode) => heatOf(s, realmOfNode(s, n).id, faith.id);
  if (bestExpand) options.push({ move: { kind: 'expand', node: bestExpand.node }, u: 1 + bestExpand.v * 3 - (heatAt(bestExpand.node) / 100) * ai.caution * 2 });
  if (bestPoach) options.push({ move: { kind: 'poach', node: bestPoach.node }, u: 0.6 + ai.aggression * 1.2 + bestPoach.v * 20 - (heatAt(bestPoach.node) / 100) * ai.caution * 2 });
  // Court a wavering member of the player's faith.
  const marks = activeMembers(s, pid).filter((c) => c.id !== s.faiths.find((f) => f.id === pid)!.leaderId && loyaltyOf(c) < 12 && !c.tags.includes(`courted:${faith.id}`));
  if (marks.length) {
    const t = marks.sort((a, b) => loyaltyOf(a) - loyaltyOf(b))[0];
    options.push({ move: { kind: 'court', target: t.id }, u: 0.5 + ai.aggression + (12 - loyaltyOf(t)) / 30 });
  }
  // Kin faiths: a sister church does not poach from or court its parent; a hostile one turns on it.
  const disp = faith.parentId === pid ? disposition(faith) : 'rival';
  if (disp === 'sister') for (const o of options) if (o.move.kind === 'poach' || o.move.kind === 'court') o.u -= 9;
  if (disp === 'rival' && faith.allies) {
    // Allies of a rival pact turn on the leader together.
    const shared = s.realms
      .filter((r) => s.nodes.some((n) => realmOfNode(s, n) === r && nodeShare(n, faith.id) > 0.005 && nodeShare(n, pid) > 0.005))
      .sort((a, b) => (a.heat[pid] ?? 0) - (b.heat[pid] ?? 0))[0];
    if (shared && (shared.heat[pid] ?? 0) < 90) options.push({ move: { kind: 'denounce', realmId: shared.id }, u: 0.4 + ai.aggression });
  }
  if (disp === 'hostile') {
    const h = faith.hostility ?? KIN.hostileAt;
    // Denounce us where both faiths live and the authorities can still be stirred.
    const shared = s.realms
      .filter((r) => s.nodes.some((n) => realmOfNode(s, n) === r && nodeShare(n, faith.id) > 0.005 && nodeShare(n, pid) > 0.005))
      .sort((a, b) => (a.heat[pid] ?? 0) - (b.heat[pid] ?? 0))[0];
    if (shared && (shared.heat[pid] ?? 0) < 90) options.push({ move: { kind: 'denounce', realmId: shared.id }, u: 0.5 + ai.aggression + h / 60 });
    if (bestPoach) options.push({ move: { kind: 'claim', node: bestPoach.node }, u: 0.7 + h / 50 + bestPoach.v * 20 - (heatAt(bestPoach.node) / 100) * ai.caution });
    if (h >= 75) options.push({ move: { kind: 'zealots' }, u: (h - 70) / 10 + ai.aggression - ai.caution });
  }
  // Lie low where the heat is on.
  const realm = realmOfNode(s, nodeById(s, leader.nodeId));
  const h = heatOf(s, realm.id, faith.id);
  if (h > 45) options.push({ move: { kind: 'lieLow', realmId: realm.id }, u: (ai.caution * h) / 35 });
  if (!options.length) return null;
  for (const o of options) o.u += rng.gauss() * 0.25;
  options.sort((a, b) => b.u - a.u);
  return options[0].move;
}

function play(ctx: Ctx, faith: Faith, move: Move) {
  const { s } = ctx;
  const leader = charById(s, faith.leaderId)!;
  const pid = s.playerFaithId;
  switch (move.kind) {
    case 'expand':
    case 'poach': {
      const push = 0.08 + leader.stats.cha * 0.004;
      move.node.preach[faith.id] = (move.node.preach[faith.id] ?? 0) + push;
      const realm = realmOfNode(s, move.node);
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 2, 0, 100);
      if (move.kind === 'poach' || nodeShare(move.node, pid) > 0)
        ctx.emit('rival', { move: move.kind }, { rival: faith.id, where: move.node.id, who: leader.id });
      break;
    }
    case 'court': {
      const t = charById(s, move.target)!;
      t.loyalty.offers += 8 + (leader.stats.cha - 10);
      t.tags.push(`courted:${faith.id}`);
      remember(t, { year: s.year, kind: 'debt', about: leader.id, weight: 2, note: 'courted' });
      ctx.emit('rival', { move: 'court' }, { rival: faith.id, who: t.id, by: leader.id });
      break;
    }
    case 'denounce':
      denounce(ctx, faith, move.realmId);
      break;
    case 'claim':
      claimTrueFaith(ctx, faith, move.node.id, 0.08 + leader.stats.cha * 0.004);
      break;
    case 'zealots':
      zealots(ctx, faith);
      break;
    case 'lieLow': {
      const realm = s.realms.find((r) => r.id === move.realmId)!;
      realm.lowProfileUntil[faith.id] = s.year + 1;
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) - 8, 0, 100);
      break;
    }
  }
}

// ================================================================ rulers and churches
//
// Each year, per realm and per movement, the church picks a move and then the
// ruler picks a stance. Both score every option from the situation (how big and
// visible the movement is, what trouble it has caused, how much persecuting it
// would cost) weighted by the actor's traits and its memory (trust, grudges,
// martyrs made). The stance sets where Heat is heading; reactions follow the
// stance (see engine/actors.ts).

/** Where Heat heads under each stance. Tolerance scales with how threatening the movement looks. */
export function stanceHeat(stance: Stance, threat: number): number {
  switch (stance) {
    case 'sponsor':
      return 3;
    case 'tolerate':
      return clamp(threat * 0.3, 0, 15);
    case 'tax':
      return 22;
    case 'watch':
      return 48;
    case 'crackdown':
      return 76;
    case 'purge':
      return 94;
  }
}

export interface RulerView {
  share: number;
  threat: number;
  incidents: number;
  unrest: number;
  lobby: number;
  traits: { cruelty: number; greed: number; piety: number };
  scores: Record<Stance, number>;
  /** What the threat is made of (for the Realms tab and tuning). */
  parts: { size: number; incidents: number; institutions: number; antiThrone: number; cultish: number; trust: number };
}

function rulerTraits(ruler: Character | undefined) {
  if (!ruler || ruler.status === 'dead') return { cruelty: 0, greed: 0.4, piety: 0.5 };
  return {
    cruelty: clamp((ruler.dark.ruth - 10) / 10, -0.6, 1),
    greed: clamp((ruler.motives.includes('revenue') || ruler.motives.includes('wealth') ? 0.6 : 0.2) + (ruler.dark.mach - 10) / 20, 0, 1.2),
    piety: clamp(ruler.stats.dev / 20, 0.1, 1),
  };
}

/** How the ruler sees a movement this year, and what each stance is worth to them. Pure: no state changes. */
export function rulerView(s: GameState, content: Content, realm: Realm, faith: Faith): RulerView {
  const r = rel(realm, faith.id);
  const { followers, pop } = realmFollowersPop(s, realm, faith.id);
  const share = followers / Math.max(1, pop);
  const lowProfile = (realm.lowProfileUntil[faith.id] ?? -1) >= s.year;
  const vis = share * 100 * publicness(faith) * (lowProfile ? 0.5 : 1);
  const heat = realm.heat[faith.id] ?? 0;
  const incidents = Math.max(0, heat - r.heatTarget);
  let instHeat = 0;
  for (const g of s.regions) if (g.realmId === realm.id) instHeat += regionEffects(s, content, g.id, faith.id).heat;
  const antiThrone = Math.max(0, -faith.doctrine.state) * 1.2;
  // "They say it's a cult": a closed, controlling group and what its ex-members say about it.
  const ctl = controlProfile(s, content, faith);
  const cultish = followers >= 1 ? ctl.total * 0.15 * ctl.known + faith.notoriety * 0.3 : 0;
  const parts = {
    // Size alarms gradually: a few percent of the realm is a curiosity, a fifth is a power.
    size: 75 * (1 - Math.exp(-vis / 15)) * (1.3 - realm.tolerance),
    // What the movement does weighs more than how big it is.
    incidents: incidents * 1.2,
    institutions: instHeat,
    antiThrone: followers >= 1 ? antiThrone : 0,
    cultish,
    trust: -r.trust / 5,
  };
  const threat = clamp(Object.values(parts).reduce((a, b) => a + b, 0), 0, 100);
  const t = rulerTraits(charById(s, realm.rulerId));
  const unrest = (share * 100) / 8; // persecuting 8% of your people is a real cost
  const lobby = r.lobby / 20;
  const martyrCost = r.martyrs * 0.4;
  const favour = realm.favour[faith.id] ?? 0;
  const present = followers >= 1;
  // A crackdown that has not worked after a few years tempts a ruler to go further.
  const frustration = r.stance === 'crackdown' ? Math.min(1.5, (s.year - r.since) * 0.25) : 0;
  const scores: Record<Stance, number> = {
    tolerate: 1.2 + realm.tolerance - threat / 35 - lobby * t.piety * 1.2 + r.trust / 60 + Math.max(0, faith.doctrine.state) / 8 + favour / 60, // a faith that blesses the throne earns patience
    tax: present && share > 0.002 ? 0.6 + t.greed * 1.2 + Math.min(1, share * 15) + Math.min(0.8, unrest * 0.2) - threat / 60 : -9, // too big to fight: bleed it instead
    watch: present ? Math.min(threat, 75) / 30 + lobby * t.piety * 0.6 - 0.3 - Math.min(0.8, unrest * 0.15) : -9, // you cannot spy on a fifth of the realm
    crackdown: present ? threat / 22 + t.cruelty * 0.8 + lobby * t.piety - unrest * 0.8 - martyrCost - 1.0 : -9,
    purge:
      present && (r.stance === 'crackdown' || r.stance === 'purge')
        ? threat / 20 + t.cruelty * 2 + lobby * t.piety - unrest * 1.2 - martyrCost * 2 - 1.4 + frustration
        : -9,
    sponsor: present && favour >= 40 ? favour / 40 + faith.doctrine.state / 10 + share * 6 + t.greed * 0.3 - lobby * t.piety * 1.5 - threat / 50 - 1.5 : -9,
  };
  // A believer on the throne protects their own faith.
  const ruler = charById(s, realm.rulerId);
  if (ruler && ruler.faithId === faith.id) {
    for (const k of STANCES) scores[k] = k === 'sponsor' ? 5 : k === 'tolerate' ? 2 : -9;
  }
  scores[r.stance] += 0.35; // policies have inertia
  return { share, threat, incidents, unrest, lobby, traits: t, scores, parts };
}

export function rulerAiStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  for (const realm of s.realms)
    for (const faith of s.faiths) {
      if (faith.kind !== 'movement') continue;
      const r = rel(realm, faith.id);
      const view = rulerView(s, content, realm, faith);
      let best: Stance = r.stance;
      let bestU = -Infinity;
      for (const st of STANCES) {
        const u = view.scores[st] + rng.gauss() * 0.2;
        if (u > bestU) [best, bestU] = [st, u];
      }
      const prev = r.stance;
      if (best !== prev) {
        r.stance = best;
        r.since = s.year;
        if (faith.isPlayer && (view.share > 0 || prev !== 'tolerate'))
          ctx.emit('policy', { stance: best, prev, threat: Math.round(view.threat), lobby: +view.lobby.toFixed(2), unrest: +view.unrest.toFixed(2) }, { realm: realm.id, ...(realm.rulerId ? { by: realm.rulerId } : {}) });
      }
      // Trust: quiet, paying, throne-friendly years build it; trouble erodes it.
      const quiet = view.incidents < 5;
      r.trust = clamp(
        r.trust + (quiet ? 1 : 0) + (quiet && (best === 'tolerate' || best === 'tax' || best === 'sponsor') ? 2 : 0) - view.incidents / 4 + (faith.doctrine.state >= 3 ? 2 : 0) + ((realm.lowProfileUntil[faith.id] ?? -1) >= s.year ? 3 : 0),
        -50,
        60,
      );
      // Heat heads toward the stance; whatever the movement does on top shows as incidents next year.
      r.heatTarget = stanceHeat(best, view.threat);
      const h = realm.heat[faith.id] ?? 0;
      realm.heat[faith.id] = clamp(h + (r.heatTarget - h) * 0.35, 0, 100);
      r.martyrs *= 0.8;
      r.lobby *= 0.5;
    }
}

export interface ChurchView {
  threat: number;
  scores: Record<ChurchMove, number>;
}

export function churchView(s: GameState, realm: Realm, faith: Faith, priest: Character): ChurchView {
  const r = rel(realm, faith.id);
  const { followers, pop } = realmFollowersPop(s, realm, faith.id);
  const share = followers / Math.max(1, pop);
  const threat = Math.min(3, (share * 100) / 2) + r.churchGrudge / 40 + faith.notoriety / 50 + (faith.doctrine.exclusivity > 5 ? 0.3 : 0) + (followers >= 1 ? 0.2 : 0);
  const present = followers >= 1;
  const scores: Record<ChurchMove, number> = {
    ignore: 1.0 - threat,
    denounce: present ? 0.2 + threat * 0.8 + (priest.dark.narc - 10) / 20 : -9,
    outGive: present ? threat * 0.7 + (priest.stats.emp - 10) / 20 + 0.1 : -9,
    coOpt: present ? threat * 0.7 + (priest.dark.mach - 10) / 10 : -9,
    // No need to lobby for persecution that is already happening.
    demandPersecution: present ? threat * 0.9 + (priest.dark.ruth - 10) / 15 + r.churchGrudge / 50 - 0.2 - (r.stance === 'crackdown' || r.stance === 'purge' ? 0.9 : 0) : -9,
  };
  // Diminishing returns: the same sermon twice is worth less.
  if (r.churchMove !== 'ignore') scores[r.churchMove] -= 0.25;
  return { threat, scores };
}

export function churchAiStep(ctx: Ctx) {
  const { s, rng } = ctx;
  for (const realm of s.realms) {
    const church = s.faiths.find((f) => f.id === realm.churchId);
    const priest = charById(s, church?.leaderId);
    if (!church || !priest || priest.status !== 'free') continue;
    for (const faith of s.faiths) {
      if (faith.kind !== 'movement') continue;
      const r = rel(realm, faith.id);
      r.churchGrudge *= 0.95;
      const view = churchView(s, realm, faith, priest);
      let move: ChurchMove = 'ignore';
      let bestU = -Infinity;
      for (const m of CHURCH_MOVES) {
        const u = view.scores[m] + rng.gauss() * 0.2;
        if (u > bestU) [move, bestU] = [m, u];
      }
      const prevMove = r.churchMove;
      r.churchMove = move;
      // The chronicle notes a change of tactics, or a reminder every few years; not every sermon.
      const visible = faith.isPlayer && move !== 'ignore' && (move !== prevMove || s.year - (r.churchSaid ?? -99) >= 4);
      if (visible) r.churchSaid = s.year;
      switch (move) {
        case 'denounce':
          r.denouncedUntil = s.year + 1;
          realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) + 3, 0, 100);
          if (visible) ctx.emit('church', { move }, { by: priest.id, realm: realm.id, rival: church.id });
          break;
        case 'outGive':
          realm.churchCharityUntil = s.year + 1;
          if (visible) ctx.emit('church', { move }, { by: priest.id, realm: realm.id, rival: church.id });
          break;
        case 'coOpt':
          if (faith.isPlayer) coOpt(ctx, realm, priest); // the bribe is its own event
          break;
        case 'demandPersecution':
          r.lobby = Math.max(r.lobby, 8 + priest.stats.cun);
          if (visible) ctx.emit('church', { move }, { by: priest.id, realm: realm.id, rival: church.id, ...(realm.rulerId ? { who: realm.rulerId } : {}) });
          break;
        case 'ignore':
          break;
      }
    }
  }
}

/** The priest quietly courts the most corruptible member they know of. */
function coOpt(ctx: Ctx, realm: Realm, priest: Character) {
  const { s, rng } = ctx;
  const faith = s.faiths.find((f) => f.isPlayer)!;
  const targets = activeMembers(s, faith.id).filter(
    (c) => c.id !== faith.leaderId && realmOfNode(s, nodeById(s, c.nodeId)).id === realm.id && (c.rank >= 1 || c.tags.includes('identified')),
  );
  // Priests read people: weight by greed, ambition and weak belief.
  const t = rng.weighted(targets, (c) => Math.max(0.1, c.dark.mach / 10 + (c.motives.includes('wealth') || c.motives.includes('status') ? 1 : 0) - c.stats.dev / 20));
  if (!t) return;
  const size = 8 + statMod(priest.stats.cun) * 2 + (realm.heat[faith.id] ?? 0) / 10;
  t.loyalty.offers += size;
  ctx.emit('bribe', { size: Math.round(size) }, { who: t.id, by: priest.id });
}
