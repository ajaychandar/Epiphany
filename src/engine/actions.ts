// Player actions (core loop steps 2-3). Each costs one of the year's action
// slots unless marked free, and resolves with d20 + modifiers vs difficulty.

import { assignStaff, setTractFocus, staffError, tractFocusError, type TractAim } from './tracts';
import { merge, mergerError } from './merger';
import { missionError, recall, envoyError, sendEnvoy, sendMission } from './missionaries';
import { uplift, upliftError, woo, wooError, type Offer } from './groups';
import { answerEvent, choiceError } from './events';
import { remember } from './characters';
import type { Ctx } from './ctx';
import { bandScale, check, statMod, type CheckResult } from './dice';
import { publicness } from './growth';
import { arrest } from './actors';
import {
  activeMembers,
  charById,
  clamp,
  heatOf,
  nodeById,
  playerFaith,
  realmById,
  realmOfNode,
  regionById,
  type Character,
  type GameState,
  type VictoryPath,
  type InstitutionType,
  type VisionResponse,
  type Role,
  coinFlow,
} from './state';
import { build, buildError } from './institutions';
import { accuse, investigate } from './agents';
import { loadContent } from './content';
import { COIN_GIFT, PROTECTION_COST, almsCost, courtCost, renewalCost } from './economy';
import { abandon, adopt, adoptError, court, takeCollection, listen, renewal } from './practices';
import { councilCost, embrace, restate } from './doctrine';
import { answerVision } from './visions';
import { recognise, unify, visitCost } from './variants';
import { seize, seizeError } from './capture';
import { makePeace, peaceError } from './kin';
import { pathError, switchPath } from './reorient';
import { degreeError, openDegree, setDecree, setFee, type Ceremony, type Decree, type FeeLevel } from './rites';
import { festival, festivalError } from './households';
import { disown, disownError, strike, strikeError, type StrikeAim } from './strike';
import { smear, smearError, type SmearMode } from './smear';
import { answerSplit, splitError } from './split';
import { divineError, proclaimDivine } from './divine';
import { closeFront, foundFront, frontError, hasFront } from './fronts';

export const ACTIONS_PER_YEAR = 2;
export { COIN_GIFT, PROTECTION_COST } from './economy';

export type RewardKind = 'rank' | 'coin' | 'protection' | 'voice';

export type PlayerAction =
  | { type: 'preach'; charId: string; nodeId: string }
  | { type: 'alms'; regionId: string; charId?: string }
  | { type: 'lieLow'; realmId: string }
  | { type: 'reward'; charId: string; kind: RewardKind }
  | { type: 'move'; charId: string; nodeId: string }
  | { type: 'assign'; charId: string; role: Role | null }
  | { type: 'build'; institution: InstitutionType; regionId: string; staffId?: string }
  | { type: 'investigate'; suspectId: string }
  | { type: 'accuse'; suspectId: string }
  | { type: 'adopt'; practice: string }
  | { type: 'abandon'; practice: string }
  | { type: 'listen'; charId?: string }
  | { type: 'renewal' }
  | { type: 'anoint'; charId: string }
  | { type: 'court'; realmId: string }
  | { type: 'divine'; realmId: string }
  | { type: 'collection' }
  | { type: 'strike'; aim: StrikeAim; faithId: string; regionId: string }
  | { type: 'disown' }
  | { type: 'festival'; regionId: string }
  | { type: 'fees'; ceremony: Ceremony; level: FeeLevel }
  | { type: 'decree'; decree: Decree; on: boolean }
  | { type: 'degree' }
  | { type: 'path'; path: VictoryPath }
  | { type: 'smear'; mode: SmearMode; faithId: string; realmId: string }
  | { type: 'split'; choice: 'stay' | 'follow' }
  | { type: 'restate' }
  | { type: 'embrace' }
  | { type: 'vision'; response: VisionResponse }
  | { type: 'event'; choice: number }
  | { type: 'uplift'; groupId: string }
  | { type: 'mission'; charId: string; regionId: string }
  | { type: 'envoy'; charId: string; realmId: string }
  | { type: 'recall'; charId: string }
  | { type: 'woo'; notableId: string; offer: Offer }
  | { type: 'unify'; regionId: string }
  | { type: 'recognise'; regionId: string }
  | { type: 'seize'; realmId: string }
  | { type: 'peace'; faithId: string }
  | { type: 'merge'; faithId: string }
  | { type: 'front'; regionId: string }
  | { type: 'closeFront'; regionId: string }
  | { type: 'staff'; institutionId: string; charId: string }
  | { type: 'tractFocus'; target: string | null; aim: string | null };

export function isFree(a: PlayerAction): boolean {
  return a.type === 'assign' || a.type === 'vision' || a.type === 'event' || a.type === 'recall' || a.type === 'disown' || a.type === 'split' || a.type === 'closeFront' || a.type === 'staff' || a.type === 'tractFocus';
}

/** Why an action can't be taken right now, or null if it can. */
export function actionError(s: GameState, a: PlayerAction): string | null {
  const faith = playerFaith(s);
  const who = 'charId' in a && a.charId ? charById(s, a.charId) : undefined;
  if ('charId' in a && a.charId && (!who || who.faithId !== faith.id || who.status !== 'free')) return 'That person is not free to act.';
  switch (a.type) {
    case 'preach': {
      const node = nodeById(s, a.nodeId);
      const from = regionById(s, who!.regionId);
      if (node.regionId !== from.id && !from.trade.includes(node.regionId)) return 'Too far: preach in their own region or one on a trade route.';
      return null;
    }
    case 'alms':
      return s.coin < almsCost(s, a.regionId) ? `Alms for this region cost ${almsCost(s, a.regionId)} coin.` : null;
    case 'reward':
      if (a.kind === 'coin' && s.coin < COIN_GIFT) return `A gift costs ${COIN_GIFT} coin.`;
      if (a.kind === 'protection' && s.coin < PROTECTION_COST) return `Protection costs ${PROTECTION_COST} coin.`;
      if (a.kind === 'rank' && who!.rank >= 2) return 'Already in the inner circle.';
      if (who!.id === faith.leaderId) return 'The leader needs no reward.';
      return null;
    case 'move': {
      const node = nodeById(s, a.nodeId);
      const from = regionById(s, who!.regionId);
      if (node.regionId !== from.id && !from.trade.includes(node.regionId)) return 'They can only travel one trade route per year.';
      return null;
    }
    case 'build':
      return buildError(s, loadContent(), faith.id, a.institution, a.regionId);
    case 'adopt':
      return adoptError(s, loadContent(), a.practice);
    case 'abandon':
      return faith.practices.includes(a.practice) ? null : 'Not a practice of ours.';
    case 'listen':
      return null;
    case 'anoint':
      if (who!.id === faith.leaderId) return 'The leader cannot anoint themself.';
      return faith.heirId === who!.id ? 'Already the anointed heir.' : null;
    case 'restate':
      return s.coin < councilCost(s) ? `A council costs ${councilCost(s)} coin.` : null;
    case 'embrace':
      return null;
    case 'vision':
      return faith.vision ? null : 'No vision awaits an answer.';
    case 'mission':
      return missionError(s, a.charId, a.regionId);
    case 'envoy':
      return envoyError(s, a.charId, a.realmId);
    case 'recall':
      return who?.mission ? null : 'They are on no mission.';
    case 'uplift':
      return upliftError(s, loadContent(), a.groupId);
    case 'woo':
      return wooError(s, faith, a.notableId, a.offer);
    case 'event': {
      const def = faith.event && loadContent().events[faith.event.id];
      if (!def) return 'Nothing awaits an answer.';
      const ch = def.choices[a.choice];
      return ch ? choiceError(s, ch) : 'No such answer.';
    }
    case 'unify':
      if (!faith.local?.[a.regionId]) return 'The faith has no local version there.';
      return s.coin < visitCost(s, a.regionId) ? `A visit costs ${visitCost(s, a.regionId)} coin.` : null;
    case 'seize':
      return seizeError(s, a.realmId);
    case 'merge':
      return mergerError(s, a.faithId);
    case 'tractFocus':
      return tractFocusError(s, a.target, a.aim);
    case 'staff':
      return staffError(s, a.institutionId, a.charId);
    case 'peace':
      return peaceError(s, a.faithId);
    case 'front':
      return frontError(s, a.regionId);
    case 'closeFront':
      return hasFront(faith, a.regionId) ? null : 'We run no front there.';
    case 'recognise':
      if (!faith.local?.[a.regionId]) return 'The faith has no local version there.';
      return faith.recognised?.includes(a.regionId) ? 'Already recognised.' : null;
    case 'renewal':
      return s.coin < renewalCost(s) ? `A retreat for the whole flock costs ${renewalCost(s)} coin.` : null;
    case 'court': {
      if (s.coin < courtCost(s, a.realmId)) return `Gifts at this court cost ${courtCost(s, a.realmId)} coin.`;
      const realm = realmById(s, a.realmId);
      return realm.stub && !s.nodes.some((n) => realmOfNode(s, n) === realm && (n.members[faith.id] ?? []).some((x) => x > 0)) ? 'We have no one in that realm.' : null;
    }
    case 'path':
      return pathError(s, a.path);
    case 'degree':
      return degreeError(s, faith);
    case 'festival':
      return festivalError(s, faith, a.regionId);
    case 'strike':
      return strikeError(s, faith, a.faithId, a.regionId);
    case 'disown':
      return disownError(faith);
    case 'smear':
      return smearError(s, a.mode, a.faithId, a.realmId);
    case 'split':
      return splitError(s, faith);
    case 'divine':
      return divineError(s, faith, a.realmId);
    case 'investigate':
    case 'accuse': {
      const c = charById(s, a.suspectId);
      if (!c || c.faithId !== faith.id || c.status === 'dead' || c.status === 'departed') return 'They are not one of us.';
      if (c.id === faith.leaderId) return 'Not the leader.';
      return null;
    }
    default:
      return null;
  }
}

function emitAction(ctx: Ctx, a: PlayerAction, r: CheckResult | null, extra: Record<string, string | number> = {}, refs: Record<string, string> = {}) {
  ctx.emit(
    'action',
    { action: a.type, band: r?.band ?? 'success', roll: r?.roll ?? 0, total: r?.total ?? 0, dc: r?.difficulty ?? 0, ...extra },
    refs,
  );
}

export function resolveAction(ctx: Ctx, a: PlayerAction): CheckResult | null {
  const { s, rng } = ctx;
  const err = actionError(s, a);
  if (err) return null;
  const faith = playerFaith(s);
  const pub = publicness(faith);
  switch (a.type) {
    case 'preach': {
      const c = charById(s, a.charId)!;
      const node = nodeById(s, a.nodeId);
      const realm = realmOfNode(s, node);
      const heat = heatOf(s, realm.id);
      const r = check(rng, statMod(c.stats.cha) + Math.floor(statMod(c.stats.dev) / 2), 10 + Math.floor(heat / 10));
      const k = bandScale(r.band);
      node.preach[faith.id] = (node.preach[faith.id] ?? 0) + 0.15 * k;
      for (const id of regionById(s, node.regionId).nodeIds)
        if (id !== node.id) {
          const n = nodeById(s, id);
          n.preach[faith.id] = (n.preach[faith.id] ?? 0) + 0.04 * k;
        }
      const heatGain = (r.band === 'failure' ? 6 : r.band === 'partial' ? 5 : 3) * pub;
      realm.heat[faith.id] = clamp(heat + heatGain, 0, 100);
      if (r.band === 'triumph') node.fervor[faith.id] = clamp((node.fervor[faith.id] ?? 0) + 5, 0, 100);
      emitAction(ctx, a, r, {}, { who: c.id, where: node.id });
      if (r.band === 'failure' && heat >= 40 && rng.chance(0.3)) arrest(ctx, c, realm, rng.int(1, 3));
      return r;
    }
    case 'alms': {
      const region = regionById(s, a.regionId);
      const giver =
        (a.charId && charById(s, a.charId)) ||
        activeMembers(s, faith.id)
          .filter((c) => c.regionId === region.id)
          .sort((x, y) => y.stats.emp - x.stats.emp)[0];
      const r = check(rng, giver ? statMod(giver.stats.emp) : -1, 10);
      const cost = almsCost(s, region.id);
      coinFlow(s, 'alms', -cost);
      const k = Math.max(0.5, bandScale(r.band));
      for (const id of region.nodeIds) {
        const n = nodeById(s, id);
        n.relief[faith.id] = clamp((n.relief[faith.id] ?? 0) + 0.35 * k, 0, 1);
      }
      emitAction(ctx, a, r, { cost }, { region: region.id, ...(giver ? { who: giver.id } : {}) });
      return r;
    }
    case 'lieLow': {
      const realm = realmById(s, a.realmId);
      const leader = charById(s, faith.leaderId);
      const r = check(rng, leader ? statMod(leader.stats.cun) : 0, 10);
      const drop = clamp(8 + r.margin / 2, 4, 15);
      realm.heat[faith.id] = clamp((realm.heat[faith.id] ?? 0) - drop, 0, 100);
      realm.lowProfileUntil[faith.id] = s.year + 1;
      for (const reg of s.regions)
        if (reg.realmId === realm.id)
          for (const id of reg.nodeIds) {
            const n = nodeById(s, id);
            n.preach[faith.id] = 0;
            if (n.fervor[faith.id]) n.fervor[faith.id] = clamp(n.fervor[faith.id] - 3, 0, 100);
          }
      emitAction(ctx, a, r, { drop: Math.round(drop) }, { realm: realm.id });
      return r;
    }
    case 'reward': {
      const c = charById(s, a.charId)!;
      reward(ctx, c, a.kind);
      emitAction(ctx, a, null, { kind: a.kind }, { who: c.id });
      return null;
    }
    case 'move': {
      const c = charById(s, a.charId)!;
      const node = nodeById(s, a.nodeId);
      c.nodeId = node.id;
      c.regionId = node.regionId;
      emitAction(ctx, a, null, {}, { who: c.id, where: node.id });
      return null;
    }
    case 'assign': {
      const c = charById(s, a.charId)!;
      if (c.id === faith.leaderId) return null;
      c.role = a.role;
      return null;
    }
    case 'build':
      build(ctx, faith.id, a.institution, a.regionId, a.staffId);
      return null;
    case 'investigate':
      return investigate(ctx, a.suspectId);
    case 'accuse':
      accuse(ctx, a.suspectId);
      return null;
    case 'adopt':
      adopt(ctx, a.practice);
      return null;
    case 'abandon':
      abandon(ctx, a.practice);
      return null;
    case 'listen':
      return listen(ctx, a.charId);
    case 'renewal':
      renewal(ctx);
      return null;
    case 'anoint': {
      const c = charById(s, a.charId)!;
      faith.heirId = c.id;
      c.rank = Math.max(c.rank, 2);
      c.loyalty.gratitude += 10;
      remember(c, { year: s.year, kind: 'rewarded', about: faith.leaderId ?? undefined, weight: 6 });
      for (const o of activeMembers(s, faith.id))
        if (o.id !== c.id && o.id !== faith.leaderId && o.rank >= 1 && (o.motives.includes('power') || o.dark.narc >= 13))
          remember(o, { year: s.year, kind: 'slighted', about: faith.leaderId ?? undefined, weight: 6 });
      emitAction(ctx, a, null, {}, { who: c.id });
      return null;
    }
    case 'court':
      return court(ctx, a.realmId);
    case 'path':
      switchPath(ctx, a.path);
      return null;
    case 'fees':
      setFee(ctx, a.ceremony, a.level);
      return null;
    case 'decree':
      setDecree(ctx, a.decree, a.on);
      return null;
    case 'degree':
      openDegree(ctx);
      return null;
    case 'festival':
      festival(ctx, a.regionId);
      return null;
    case 'strike':
      strike(ctx, a.aim, a.faithId, a.regionId);
      return null;
    case 'disown':
      disown(ctx);
      return null;
    case 'smear':
      smear(ctx, a.mode, a.faithId, a.realmId);
      return null;
    case 'split':
      answerSplit(ctx, a.choice);
      return null;
    case 'collection':
      takeCollection(ctx);
      return null;
    case 'divine':
      return proclaimDivine(ctx, a.realmId);
    case 'restate':
      return restate(ctx);
    case 'embrace':
      embrace(ctx);
      return null;
    case 'vision':
      answerVision(ctx, a.response);
      return null;
    case 'event':
      answerEvent(ctx, a.choice);
      return null;
    case 'uplift':
      uplift(ctx, a.groupId);
      return null;
    case 'mission':
      sendMission(ctx, a.charId, a.regionId);
      return null;
    case 'envoy':
      sendEnvoy(ctx, a.charId, a.realmId);
      return null;
    case 'recall':
      recall(ctx, a.charId);
      return null;
    case 'woo':
      woo(ctx, a.notableId, a.offer);
      return null;
    case 'unify':
      return unify(ctx, a.regionId);
    case 'recognise':
      recognise(ctx, a.regionId);
      return null;
    case 'seize':
      return seize(ctx, a.realmId);
    case 'tractFocus':
      setTractFocus(ctx, a.target, a.aim as TractAim | null);
      return null;
    case 'staff':
      assignStaff(ctx, a.institutionId, a.charId);
      return null;
    case 'merge':
      merge(ctx, a.faithId);
      return null;
    case 'peace':
      return makePeace(ctx, a.faithId);
    case 'front':
      foundFront(ctx, a.regionId);
      return null;
    case 'closeFront':
      closeFront(ctx, a.regionId);
      return null;
  }
}

function reward(ctx: Ctx, c: Character, kind: RewardKind) {
  const { s } = ctx;
  const faith = playerFaith(s);
  switch (kind) {
    case 'rank': {
      const oldRank = c.rank;
      c.rank += 1;
      c.loyalty.incentives += 10;
      c.loyalty.gratitude += 15;
      remember(c, { year: s.year, kind: 'rewarded', about: faith.leaderId ?? undefined, weight: 5 });
      // Envy: ambitious peers at or above the old rank feel passed over.
      for (const o of activeMembers(s, faith.id))
        if (o.id !== c.id && o.id !== faith.leaderId && o.rank >= oldRank && (o.motives.includes('status') || o.motives.includes('power') || o.dark.narc >= 13))
          remember(o, { year: s.year, kind: 'slighted', about: faith.leaderId ?? undefined, weight: 3 });
      break;
    }
    case 'coin':
      coinFlow(s, 'rewards', -COIN_GIFT);
      c.loyalty.incentives += 20;
      break;
    case 'protection':
      coinFlow(s, 'rewards', -PROTECTION_COST);
      c.loyalty.gratitude += 20;
      remember(c, { year: s.year, kind: 'protected', about: faith.leaderId ?? undefined, weight: 5 });
      break;
    case 'voice':
      // A voice in doctrine: they feel heard, and their wishes now pull the teaching.
      c.loyalty.belief += 8;
      c.loyalty.gratitude += 10;
      if (!c.tags.includes('voice')) c.tags.push('voice');
      c.tags = c.tags.filter((t) => t !== 'suppressed' && t !== 'gathering'); // a silenced prophet, heard at last
      break;
  }
}
