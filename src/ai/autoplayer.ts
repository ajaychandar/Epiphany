// A simple heuristic player for headless runs and "auto-play" in the UI.
// It is deliberately ordinary: it reacts to Heat, rewards wavering lieutenants,
// gives alms where hunger is high, and otherwise preaches where the faith is
// close to tipping. Its randomness comes from its own stream so it never
// perturbs the simulation's RNG.

import { actionError, type PlayerAction } from '../engine/actions';
import { almsCost, careCost, courtCost, renewalCost, stipends } from '../engine/economy';
import { seenLoyalty } from '../engine/practices';
import { strainBand } from '../engine/control';
import { exposure } from '../engine/growth';
import { claimOf } from '../engine/generations';
import { loadContent } from '../engine/content';
import { buildError } from '../engine/institutions';
import { councilCost, strongestPulls } from '../engine/doctrine';
import { towardFounding } from '../engine/visions';
import { variantRows, visitCost } from '../engine/variants';
import { CAPTURE, believerRules, gripTarget } from '../engine/capture';
import { disposition, peaceCost, peaceError } from '../engine/kin';
import { frontCost, frontError, frontUpkeep } from '../engine/fronts';
import { Rng } from '../engine/rng';
import { missionError, tradePath } from '../engine/missionaries';
import { degreeCost, degreeError, feeOf } from '../engine/rites';
import { HOUSE, belongingRows, festivalError } from '../engine/households';
import { COLLECTION, collectionYield } from '../engine/economy';
import { SMEAR, smearError, smearOdds } from '../engine/smear';
import { DIVINE, divineChance, divineError } from '../engine/divine';
import { GROUPS, blockNodes, groupRows, reachableNotables, upliftError, wooChance, wooError, type Offer } from '../engine/groups';
import { choiceError, roller } from '../engine/events';
import type { Effects, Outcome } from '../engine/eventDefs';
import type { Band } from '../engine/dice';
import {
  activeMembers,
  clamp,
  drift,
  fervor,
  followers,
  heatOf,
  nodeById,
  nodeShare,
  playerFaith,
  realmOfNode,
  regionById,
  regionFollowers,
  type Character,
  type GameState,
  type Role,
} from '../engine/state';

/** Probability of each result band for a roll of d20 + mod against dc. */
function bandOdds(mod: number, dc: number): Record<Band, number> {
  const p = (minMargin: number) => clamp((21 - (dc + minMargin - mod)) / 20, 0, 1);
  const t = p(10), su = p(0), pa = p(-5);
  return { triumph: t, success: su - t, partial: pa - su, failure: 1 - pa };
}

/** A rough worth of an event outcome's effects, by control style. */
function effectWorth(s: GameState, e: Effects, cstyle: string): number {
  const heatW = cstyle === 'high' ? 0.25 : 0.4;
  let v = 0;
  v += (e.coin ?? 0) * (s.coin < 60 ? 0.12 : 0.05);
  v -= (e.heat ?? 0) * heatW;
  v += (e.fervor ?? 0) * 0.6 + (e.localFervor ?? 0) * 0.2;
  v -= (e.strain ?? 0) * (cstyle === 'high' ? 0.15 : 0.3);
  v -= (e.notoriety ?? 0) * 0.3;
  v += (e.favour ?? 0) * (s.settings.victory === 'patronage' || s.settings.victory === 'capture' ? 0.4 : 0.15);
  v += (e.trust ?? 0) * 0.2;
  v += (e.growth ?? 0) * 60;
  v += (e.relief ?? 0) * 4 - (e.hunger ?? 0) * 6;
  v -= (e.grievance ?? 0) * 0.2;
  v += (e.loyalty ?? 0) * 0.2 + (e.allLoyalty ?? 0) * 1;
  v -= (e.hostility ?? 0) * 0.1;
  v -= (e.apostates ?? 0) * 0.05;
  v -= (e.wing ?? 0) * 0.2;
  if (e.expelWing) v -= 3;
  if (e.depart) v -= 3;
  if (e.arrest) v -= 2 + e.arrest;
  if (e.martyr) v -= 4;
  if (e.reveal) v += 1;
  if (e.anoint) v += 3;
  if (e.doctrine) {
    // Keepers of the creed dislike every turn of doctrine.
    const shift = Object.values(e.doctrine).reduce((a, b) => a + Math.abs(b ?? 0), 0);
    if (s.settings.victory === 'fidelity' || cstyle === 'high') v -= shift * 3;
  }
  return v;
}

export function bestEventChoice(s: GameState, cstyle: string): number | null {
  const f = playerFaith(s);
  const e = f.event;
  const def = e && loadContent().events[e.id];
  if (!def || !e) return null;
  let best = def.ignore;
  let bestV = -Infinity;
  def.choices.forEach((ch, i) => {
    if (choiceError(s, ch)) return;
    let v = -(ch.cost ?? 0) * (s.coin < 60 ? 0.12 : 0.05) + (ch.bias?.[cstyle as 'open' | 'moderate' | 'high'] ?? 0);
    const goalBonus = (o: Outcome | undefined) => (o?.goal ? 4 : 0) + (o?.followUp ? -1 : 0);
    if (!ch.check) v += effectWorth(s, ch.outcomes.success!.effects ?? {}, cstyle) + goalBonus(ch.outcomes.success);
    else {
      const { mod } = roller(s, f, e.refs, ch);
      const odds = bandOdds(mod, ch.check.dc);
      for (const b of ['triumph', 'success', 'partial', 'failure'] as Band[]) {
        const o = ch.outcomes[b] ?? (b === 'triumph' ? ch.outcomes.success : b === 'partial' ? ch.outcomes.failure ?? ch.outcomes.success : ch.outcomes.partial ?? ch.outcomes.success);
        v += odds[b] * (effectWorth(s, o?.effects ?? {}, cstyle) + goalBonus(o));
      }
    }
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  });
  return best;
}

function bestRole(c: Character): Role {
  if (c.stats.cha >= 13) return 'preacher';
  if (c.stats.emp >= 14) return 'healer';
  if (c.stats.int + c.stats.cun >= 26) return 'organiser';
  return 'recruiter';
}

export type ControlStyle = 'open' | 'moderate' | 'high';

export interface AutoplayStyle {
  /** 0 = cautious, 1 = bold (preaches through Heat). */
  boldness: number;
  /** How much control the leadership reaches for. Default: moderate. */
  control?: ControlStyle;
}

/** The order in which each kind of leadership takes up practices. */
const LADDER: Record<ControlStyle, string[]> = {
  open: ['sharedMeals', 'meditation'],
  moderate: ['sharedMeals', 'initiation', 'fasting', 'innerTongue'],
  high: ['initiation', 'confession', 'giveAll', 'leaderWord', 'innerTongue', 'mission', 'everyRecruiter', 'shunning', 'severTies'],
};

export function autoplay(s: GameState, style: AutoplayStyle = { boldness: 0.5 }): PlayerAction[] {
  const rng = Rng.derive(s.seed, `autoplay:${s.year}`);
  const faith = playerFaith(s);
  const members = activeMembers(s, faith.id);
  const free: PlayerAction[] = [];
  const cstyle = style.control ?? 'moderate';
  const keeper = s.settings.victory === 'fidelity' || cstyle !== 'open'; // cares to hold the founding creed
  // A leadership that guards the creed keeps a theologian: the most learned and devout member.
  let theologianId: string | undefined = members.find((c) => c.role === 'theologian')?.id;
  if (keeper && !theologianId) {
    const t = members
      .filter((c) => c.id !== faith.leaderId && c.role !== 'preacher' && c.stats.int + c.stats.dev >= 24)
      .sort((a, b) => b.stats.int + b.stats.dev - (a.stats.int + a.stats.dev))[0];
    if (t) {
      free.push({ type: 'assign', charId: t.id, role: 'theologian' });
      theologianId = t.id;
    }
  }
  // State capture: pick the court to take (where our grip could grow most) and place the ablest there as envoys.
  const C0 = loadContent();
  const capturing = s.settings.victory === 'capture';
  const envoyIds = new Set<string>();
  let courtId: string | undefined;
  if (capturing) {
    const held = s.realms.find((r) => believerRules(s, faith, r));
    const court = held ?? [...s.realms].sort((a, b) => gripTarget(s, C0, faith, b).target + (faith.capture?.[b.id] ?? 0) - gripTarget(s, C0, faith, a).target - (faith.capture?.[a.id] ?? 0))[0];
    courtId = court.id;
    const here = members
      .filter((c) => c.id !== faith.leaderId && c.id !== theologianId && c.status === 'free' && realmOfNode(s, nodeById(s, c.nodeId)).id === court.id)
      .sort((a, b) => b.stats.cha + b.stats.cun + (b.cls === 'elite' || b.cls === 'wealthy' ? 4 : 0) - (a.stats.cha + a.stats.cun + (a.cls === 'elite' || a.cls === 'wealthy' ? 4 : 0)));
    for (const c of here.slice(0, cstyle === 'high' ? 4 : 3)) {
      envoyIds.add(c.id);
      if (c.role !== 'envoy') free.push({ type: 'assign', charId: c.id, role: 'envoy' });
    }
  }
  // One missionary once the faith is big enough to send one: the hardiest, most persuasive free member.
  let missionaryId: string | undefined = members.find((c) => c.role === 'missionary')?.id;
  if (!missionaryId && followers(s, faith.id) >= 300) {
    const m = members
      .filter((c) => c.id !== faith.leaderId && c.id !== theologianId && !envoyIds.has(c.id) && c.status === 'free' && c.role !== 'preacher')
      .sort((a, b) => b.stats.res + b.stats.cha + b.stats.hea - (a.stats.res + a.stats.cha + a.stats.hea))[0];
    if (m && m.stats.res + m.stats.cha + m.stats.hea >= 33) {
      missionaryId = m.id;
      free.push({ type: 'assign', charId: m.id, role: 'missionary' });
    }
  }
  for (const c of members)
    if ((c.role === null || (c.role === 'envoy' && !envoyIds.has(c.id))) && c.id !== faith.leaderId && c.id !== theologianId && !envoyIds.has(c.id) && c.id !== missionaryId)
      free.push({ type: 'assign', charId: c.id, role: bestRole(c) });

  const options: { a: PlayerAction; score: number }[] = [];
  // Keep enough back for next year's stipends and the work of the faith.
  const reserve = careCost(s) + stipends(s) + 5;
  // Lie low where Heat is dangerous.
  for (const r of s.realms) {
    const h = heatOf(s, r.id);
    if (h >= 55 && members.some((c) => realmOfNode(s, nodeById(s, c.nodeId)).id === r.id))
      options.push({ a: { type: 'lieLow', realmId: r.id }, score: (h - 50) / 10 - style.boldness * 2 + rng.next() });
  }
  // Shore up wavering lieutenants.
  for (const c of members) {
    if (c.id === faith.leaderId) continue;
    const l = seenLoyalty(s, c); // the leadership only sees what it is shown
    if (l < 8 && (c.rank >= 1 || c.role)) {
      const kind = c.rank < 2 ? 'rank' : s.coin >= 10 + reserve ? 'coin' : 'voice';
      options.push({ a: { type: 'reward', charId: c.id, kind }, score: (8 - l) / 6 + rng.next() });
    }
  }
  // Alms in hungry regions with members.
  for (const reg of s.regions) {
    const nodes = reg.nodeIds.map((id) => nodeById(s, id));
    const share = nodes.reduce((a, n) => a + nodeShare(n, faith.id) * n.pop, 0);
    if (share < 20 || s.coin < almsCost(s, reg.id) + reserve) continue;
    const rich = s.coin > reserve + 150; // surplus coin turns into charity even where hunger is mild
    const hunger = nodes.reduce((a, n) => a + n.needs.hunger, 0) / nodes.length;
    options.push({ a: { type: 'alms', regionId: reg.id }, score: hunger * 2 + (rich ? 1.2 : 0) + rng.next() });
  }
  // Preach: each speaker picks the reachable node closest to tipping.
  const speakers = members.filter((c) => c.stats.cha >= 11).sort((a, b) => b.stats.cha - a.stats.cha).slice(0, 3);
  for (const c of speakers) {
    const region = regionById(s, c.regionId);
    const reach = [region.id, ...region.trade];
    let best: { id: string; v: number } | null = null;
    for (const rid of reach)
      for (const id of regionById(s, rid).nodeIds) {
        const n = nodeById(s, id);
        const share = nodeShare(n, faith.id);
        const v = exposure(s, n, faith.id) * (1 - share) + (share === 0 && rid !== region.id ? 0.02 : 0) + rng.next() * 0.03;
        if (!best || v > best.v) best = { id, v };
      }
    if (best) {
      const heat = heatOf(s, realmOfNode(s, nodeById(s, best.id)).id);
      options.push({ a: { type: 'preach', charId: c.id, nodeId: best.id }, score: 1 + c.stats.cha / 10 - (heat / 40) * (1 - style.boldness) + rng.next() });
    }
  }
  // Now and then, send someone down a trade route to an empty region.
  if (rng.chance(0.15) && members.length > 3) {
    const c = rng.pick(members.filter((m) => m.id !== faith.leaderId));
    const region = regionById(s, c.regionId);
    const empty = region.trade.filter((rid) => regionById(s, rid).nodeIds.every((id) => nodeShare(nodeById(s, id), faith.id) === 0));
    if (empty.length) options.push({ a: { type: 'move', charId: c.id, nodeId: regionById(s, rng.pick(empty)).nodeIds[0] }, score: 1.5 + rng.next() });
  }

  // Build: a meeting house, then a granary or school, in the strongest region when coin allows.
  const C = loadContent();
  // With coin to spare, a leadership builds beyond its strongest region (a well-funded faith spreads its houses).
  const ranked = [...s.regions].sort((a, b) => regionFollowers(s, b.id, faith.id) - regionFollowers(s, a.id, faith.id));
  const flush = s.coin > reserve + 120;
  const order = s.settings.victory === 'influence' ? (['school', 'meetingHouse', 'granary', 'seminary', 'temple'] as const) : (['meetingHouse', 'granary', 'school', 'seminary', 'temple'] as const);
  build: for (const reg of ranked.slice(0, flush ? 4 : 1))
    for (const t of order) {
      if (s.coin < C.institutions[t].cost + reserve + C.institutions[t].upkeep * 2) continue;
      if (buildError(s, C, faith.id, t, reg.id)) continue;
      options.push({ a: { type: 'build', institution: t, regionId: reg.id }, score: 2.1 + (flush ? 0.4 : 0) + rng.next() });
      break build;
    }
  // Counter-intelligence: after clues, investigate the newest unproven convert; accuse at high suspicion.
  const clues = s.log.filter((e) => e.kind === 'clue' && e.year >= s.year - 2).length;
  if (clues) {
    const suspects = members.filter((c) => c.id !== faith.leaderId && c.joinedYear > s.startYear).sort((a, b) => (b.evidence ?? 0) - (a.evidence ?? 0) || b.joinedYear - a.joinedYear);
    const top = suspects[0];
    if (top && (top.evidence ?? 0) >= 60) options.push({ a: { type: 'accuse', suspectId: top.id }, score: 2 + rng.next() });
    else if (top) options.push({ a: { type: 'investigate', suspectId: rng.pick(suspects.slice(0, 3)).id }, score: 0.8 + clues * 0.3 + rng.next() });
  }
  // Visions: open leaderships endorse; keepers of the creed endorse only what leads back to the founding.
  if (faith.vision) {
    const v = faith.vision;
    const back = towardFounding(faith, v);
    const response =
      v.kind === 'practice'
        ? LADDER[cstyle].includes(v.practice!) || cstyle === 'open' ? 'endorse' : 'optional'
        : back
          ? 'endorse'
          : cstyle === 'open' && s.settings.victory !== 'fidelity'
            ? 'endorse'
            : cstyle === 'moderate' && s.settings.victory !== 'fidelity'
              ? 'optional'
              : 'suppress';
    free.push({ type: 'vision', response });
  }
  // A breakaway has taken a real share: stay, unless it has outgrown us and we would be the smaller church.
  if (faith.split) {
    const kin = s.faiths.find((x) => x.id === faith.split!.newId);
    const follow = !!kin && followers(s, kin.id) > 1.3 * followers(s, faith.id);
    free.push({ type: 'split', choice: follow ? 'follow' : 'stay' });
  }
  // Authored events: pick the answer with the best expected outcome for this style.
  if (faith.event) {
    const choice = bestEventChoice(s, cstyle);
    if (choice !== null) free.push({ type: 'event', choice });
  }
  // A silenced prophet holding separate gatherings: open and moderate leaderships give them a voice.
  if (cstyle !== 'high')
    for (const c of members) if (c.tags.includes('gathering')) options.push({ a: { type: 'reward', charId: c.id, kind: 'voice' }, score: 2.6 + rng.next() });
  // Regional variants: keepers send visitors; open leaderships recognise them, once warning signs show.
  for (const r of variantRows(s, C, faith))
    if (r.tension >= 50 && !r.recognised) {
      if (cstyle === 'open' && s.settings.victory !== 'fidelity') options.push({ a: { type: 'recognise', regionId: r.regionId }, score: 1.5 + r.tension / 60 + rng.next() });
      else if (s.coin >= visitCost(s, r.regionId) + reserve) options.push({ a: { type: 'unify', regionId: r.regionId }, score: 1.4 + r.tension / 50 + rng.next() });
    }
  // Fronts: a flush leadership funds fronts where they would recruit most (controlling faiths have most to hide).
  if (s.coin > reserve + 80) {
    const near = new Set<string>();
    for (const r of s.regions) if (regionFollowers(s, r.id, faith.id) >= 1) [r.id, ...r.trade].forEach((x) => near.add(x));
    const target = s.regions
      .filter((r) => near.has(r.id) && !frontError(s, r.id) && s.coin >= frontCost(s, r.id) + reserve + frontUpkeep(s, r.id) * 5)
      .sort((a, b) => regionFollowers(s, b.id, faith.id) - regionFollowers(s, a.id, faith.id))[0];
    if (target) options.push({ a: { type: 'front', regionId: target.id }, score: 1.8 + (cstyle === 'high' ? 0.6 : 0) + rng.next() });
  }
  // Kin: open and moderate leaderships make peace with a hostile breakaway. A high-control one shuns apostates.
  if (cstyle !== 'high')
    for (const kin of s.faiths)
      if (kin.parentId === faith.id && kin.kind === 'movement' && disposition(kin) === 'hostile' && !peaceError(s, kin.id) && s.coin >= peaceCost(s, kin.id) + reserve)
        options.push({ a: { type: 'peace', faithId: kin.id }, score: 1.4 + (kin.hostility ?? 65) / 60 + rng.next() });
  // Missions: post an idle missionary to the most promising unsettled region within reach.
  for (const c of members) {
    if (c.role !== 'missionary' || c.status !== 'free' || (c.mission && c.mission.regionId !== c.regionId) || (c.mission?.arrived !== undefined && s.year - c.mission.arrived < 6)) continue;
    const rows = s.regions
      .filter((r) => r.id !== c.regionId && regionFollowers(s, r.id, faith.id) / Math.max(1, r.pop) < 0.03)
      .map((r) => ({ r, path: tradePath(s, c.regionId, r.id) }))
      .filter((x) => x.path && x.path.length > 0 && x.path.length <= 3 && !missionError(s, c.id, x.r.id))
      .map((x) => ({ ...x, score: x.r.pop / 25000 - x.path!.length * 0.4 - (s.realms.find((q) => q.id === x.r.realmId)!.heat[faith.id] ?? 0) / 40 }))
      .sort((a, b) => b.score - a.score);
    if (rows[0] && !c.mission) options.push({ a: { type: 'mission', charId: c.id, regionId: rows[0].r.id }, score: 1.6 + Math.max(0, rows[0].score) + rng.next() * 0.5 });
    // Already on station with the region taking root: move on.
    else if (rows[0] && c.mission?.arrived !== undefined && regionFollowers(s, c.regionId, faith.id) / Math.max(1, regionById(s, c.regionId).pop) >= 0.04)
      options.push({ a: { type: 'mission', charId: c.id, regionId: rows[0].r.id }, score: 1.2 + rng.next() * 0.5 });
  }
  // Leader conversion: win over a chief or steward whose dependents are worth having.
  if (s.coin >= GROUPS.wooCost + reserve) {
    const offer: Offer = cstyle === 'high' ? 'protector' : cstyle === 'open' && s.settings.victory !== 'fidelity' ? 'seat' : 'title';
    for (const n of reachableNotables(s, faith)) {
      if (wooError(s, faith, n.id, offer)) continue;
      const orbit = blockNodes(s, n.nodeId).reduce((a, x) => a + x.pop, 0);
      options.push({ a: { type: 'woo', notableId: n.id, offer }, score: 0.9 + wooChance(s, faith, n, offer) * 1.2 + Math.min(1.5, orbit / 15000) + rng.next() * 0.5 });
    }
  }
  // Upliftment: keep promises to low-status groups we have won or promised; not for keepers of a closed hierarchy.
  if (cstyle !== 'high' && s.settings.victory !== 'fidelity' && s.coin >= GROUPS.upliftCost + reserve)
    for (const r of groupRows(s, C, faith))
      if (r.status <= 0.5 && r.members >= 60 && r.share >= 0.1 && (!r.offered || r.delivered < 35) && !upliftError(s, C, r.id))
        options.push({ a: { type: 'uplift', groupId: r.id }, score: 1.2 + r.share * 3 + rng.next() });
  // Doctrine: keepers of the creed call a council once drift shows; open leaderships bless the new ways.
  const d = drift(faith.doctrine, faith.founding);
  const limit = s.settings.victory === 'fidelity' ? 10 : cstyle === 'high' ? 15 : cstyle === 'moderate' ? 22 : 99;
  if (d >= limit && s.coin >= councilCost(s) + reserve) options.push({ a: { type: 'restate' }, score: 1.5 + (d - limit) / 8 + rng.next() });
  if (cstyle === 'open' && s.settings.victory !== 'fidelity' && fervor(s, faith.id) < 60 && strongestPulls(s, C, faith, 1).length && rng.chance(0.25))
    options.push({ a: { type: 'embrace' }, score: 1.3 + rng.next() });
  // Practices: climb this leadership's ladder when members will accept the next step.
  const next = LADDER[cstyle].find((id) => !actionError(s, { type: 'adopt', practice: id }));
  if (next) options.push({ a: { type: 'adopt', practice: next }, score: (cstyle === 'high' ? 2.3 : 1.4) + rng.next() });
  // Hearing grievances: open leaders do it early, moderate ones when it is bad, high-control ones never.
  const band = strainBand(faith.strain);
  if ((cstyle === 'open' && band !== 'little') || (cstyle === 'moderate' && (band === 'heavy' || band === 'breaking')))
    options.push({ a: { type: 'listen' }, score: (band === 'breaking' ? 3 : 1.6) + rng.next() });
  // A high-control leadership lets pressure out with retreats, and listens only when the dam is about to go.
  if (cstyle === 'high') {
    const due = (faith.renewedYear ?? -99) < s.year - 1;
    // Flush, or with an old leader (a succession shock on top of strain breaks the dam), retreats come early and often.
    const flushNow = s.coin > reserve + renewalCost(s) * 4 + 100;
    const ageing = (members.find((c) => c.id === faith.leaderId)?.age ?? 0) >= 58;
    if ((flushNow || ageing) && faith.strain >= 30 && s.coin >= renewalCost(s) + reserve)
      options.push({ a: { type: 'renewal' }, score: 2 + faith.strain / 40 + rng.next() });
    else if (band !== 'little' && due && s.coin >= renewalCost(s) + reserve)
      options.push({ a: { type: 'renewal' }, score: (band === 'breaking' ? 3 : band === 'heavy' ? 2.4 : 1.7) + rng.next() });
    if (band === 'breaking' && (faith.renewedYear ?? -99) >= s.year - 1) options.push({ a: { type: 'listen' }, score: 2.5 + rng.next() });
  }
  // Succession planning: a charismatic leadership anoints an heir early; others once the leader ages.
  const leaderC = members.find((c) => c.id === faith.leaderId);
  const heirOk = members.some((c) => c.id === faith.heirId);
  if (leaderC && !heirOk && (cstyle === 'high' || leaderC.age >= 55)) {
    const pick = members
      .filter((c) => c.id !== faith.leaderId && c.age < leaderC.age && seenLoyalty(s, c) >= 10)
      .sort((a, b) => claimOf(b) - claimOf(a))[0];
    if (pick) options.push({ a: { type: 'anoint', charId: pick.id }, score: 1.8 + (leaderC.age >= 60 ? 1 : 0) + rng.next() });
  }
  // Patronage: with coin to spare, keep gifts flowing to the most promising court.
  if (s.settings.victory === 'patronage') {
    const court = [...s.realms].sort((a, b) => (b.favour[faith.id] ?? 0) - (a.favour[faith.id] ?? 0))[0];
    if (court && s.coin >= courtCost(s, court.id) + reserve + 30 && members.some((c) => realmOfNode(s, nodeById(s, c.nodeId)).id === court.id))
      options.push({ a: { type: 'court', realmId: court.id }, score: 1.7 + rng.next() });
  }
  // Rites: raise the great ceremonies to a fixed fee when coin is short and strain allows; ease off when the flock is strained.
  {
    const order = ['free', 'offering', 'fixed', 'premium'] as const;
    if (s.coin < reserve + 30 && faith.strain < 45)
      for (const c of ['marriage', 'naming', 'funeral'] as const) {
        if (order.indexOf(feeOf(faith, c)) < 2) options.push({ a: { type: 'fees', ceremony: c, level: 'fixed' }, score: 1.1 + rng.next() * 0.3 });
      }
    if (faith.strain >= 60)
      for (const c of ['marriage', 'naming', 'funeral', 'blessing'] as const) if (order.indexOf(feeOf(faith, c)) >= 3) options.push({ a: { type: 'fees', ceremony: c, level: 'fixed' }, score: 1.2 });
    if (!degreeError(s, faith) && s.coin >= degreeCost(faith) + reserve + 20 && faith.strain < 50) options.push({ a: { type: 'degree' }, score: 1 + rng.next() * 0.3 });
    // (Household decrees are left to the player: the autoplayer never uses them.)
  }
  // Short of coin: pass the plate, unless we did so lately.
  if (s.coin < reserve + 25 && (faith.collectedYear ?? -99) <= s.year - COLLECTION.cooldown)
    options.push({ a: { type: 'collection' }, score: 1.2 + Math.min(1.5, collectionYield(s) / 30) + rng.next() * 0.3 });
  // Lonely towns where we are present and our fellowship is thin: a feast draws them in.
  if (s.coin >= HOUSE.festivalCost + reserve + 10)
    for (const r of s.regions) {
      if (festivalError(s, faith, r.id)) continue;
      const b = belongingRows(s, faith, r);
      if (b.need >= 0.5 && b.offer < 0.5) options.push({ a: { type: 'festival', regionId: r.id }, score: 0.9 + b.need - b.offer + rng.next() * 0.4 });
    }
  // Turn a ruler against a rival that is hurting us: report what is true; slander only when pressed and bold.
  if (s.coin >= SMEAR.cost + reserve + 15)
    for (const o of s.faiths) {
      if (o.kind !== 'movement' || o.isPlayer || (o.hostility ?? 0) < 50 && followers(s, o.id) < followers(s, faith.id) * 0.5) continue;
      for (const r of s.realms) {
        for (const mode of ['denounce', 'slander'] as const) {
          if (smearError(s, mode, o.id, r.id)) continue;
          if (mode === 'slander' && (style.boldness < 0.6 || (o.hostility ?? 0) < 65)) continue;
          const odds = smearOdds(s, mode, o, r);
          if (odds.chance < (mode === 'slander' ? 0.55 : 0.45)) continue;
          options.push({ a: { type: 'smear', mode, faithId: o.id, realmId: r.id }, score: 1 + (o.hostility ?? 40) / 100 + odds.chance * 0.5 - (mode === 'slander' ? 0.4 : 0) + rng.next() * 0.4 });
        }
      }
    }
  // A divine king: where the court is warm and the creed already leans toward the crown, make the bid.
  if (cstyle !== 'open' && faith.doctrine.authority >= -2)
    for (const r of s.realms) {
      if (divineError(s, faith, r.id) || s.coin < DIVINE.cost + reserve + 20) continue;
      const fav = r.favour[faith.id] ?? 0;
      const { mod, dc } = divineChance(s, faith, r);
      if (fav >= 30 && fav < 75 && dc - mod <= 11 && faith.strain < 50) options.push({ a: { type: 'divine', realmId: r.id }, score: 1.4 + fav / 100 + rng.next() * 0.5 });
    }
  // Buy goodwill at court when the ruler turns hostile and the treasury allows.
  for (const r of s.realms) {
      if (s.coin < courtCost(s, r.id) + reserve) continue;
      const h = heatOf(s, r.id);
      const st = r.relations[faith.id]?.stance;
      if ((h >= 60 || st === 'crackdown' || st === 'purge') && members.some((c) => realmOfNode(s, nodeById(s, c.nodeId)).id === r.id))
        options.push({ a: { type: 'court', realmId: r.id }, score: 1 + h / 60 + (s.coin > 3 * courtCost(s, r.id) ? 0.5 : 0) + rng.next() });
    }
  // State capture: reach for the throne once the court is ours; keep the court sweet while we wait.
  if (capturing && courtId) {
    const court = s.realms.find((r) => r.id === courtId)!;
    const g = faith.capture?.[court.id] ?? 0;
    const bold = cstyle === 'high' ? 0 : cstyle === 'moderate' ? 8 : 15; // open leaderships wait for a surer thing
    if (g >= CAPTURE.seizeAt + bold) options.push({ a: { type: 'seize', realmId: court.id }, score: 3 + rng.next() });
    if (!believerRules(s, faith, court) && g >= 30 && s.coin >= courtCost(s, court.id) + reserve && rng.chance(0.4))
      options.push({ a: { type: 'court', realmId: court.id }, score: 1.6 + rng.next() });
  }
  options.sort((a, b) => b.score - a.score);
  const chosen: PlayerAction[] = [];
  const usedChars = new Set<string>();
  for (const o of options) {
    if (chosen.length >= 2) break;
    if (actionError(s, o.a)) continue;
    const who = 'charId' in o.a ? o.a.charId : 'suspectId' in o.a ? o.a.suspectId : undefined;
    if (who && usedChars.has(who)) continue;
    if (chosen.some((c) => c.type === o.a.type && (c.type === 'lieLow' || c.type === 'renewal' || c.type === 'court' || c.type === 'listen' || c.type === 'restate' || c.type === 'embrace'))) continue;
    if (who) usedChars.add(who);
    chosen.push(o.a);
  }
  return [...free, ...chosen];
}
