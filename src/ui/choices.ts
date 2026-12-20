// The year's decision block: choose up to two actions, then end the year.

import { AIMS, AIM_LABEL, type TractAim } from '../engine/tracts';
import { staffError } from '../engine/tracts';
import { TRAINS } from '../engine/ordination';
import { MIN_FOLLOWERS_TO_BUILD, MISSION_HOUSE_FOLLOWERS, buildError } from '../engine/institutions';
import { ENVOY, courtRegion } from '../engine/missionaries';
import { MERGER, mergeable, mergerError } from '../engine/merger';
import { autoplay } from '../ai/autoplayer';
import { ACTIONS_PER_YEAR, COIN_GIFT, PROTECTION_COST, actionError, isFree, type PlayerAction, type RewardKind } from '../engine/actions';
import { INSTITUTION_TYPES, VICTORY_PATHS, type VictoryPath, rel, activeMembers, charById, followers, nodeById, playerFaith, regionById, regionFollowers, type GameState, type InstitutionType, type VisionResponse } from '../engine/state';
import { loadContent } from '../engine/content';
import { SPLIT } from '../engine/split';
import { DIVINE, divineChance, divineError } from '../engine/divine';
import { COLLECTION, collectionYield, almsCost, courtCost, renewalCost } from '../engine/economy';
import { CAPTURE, believerRules, claimant, seizeCost } from '../engine/capture';
import { PATH_LABEL, REORIENT, pathError } from '../engine/reorient';
import { CEREMONIES, CEREMONY_LABEL, DECREES, DECREE_LABEL, DEGREES, FEE_LEVELS, LEVEL_LABEL, decreeOn, degreeCost, degreeError, degreeGross, feeOf, riteCounts, ritesGross, type Ceremony, type Decree, type FeeLevel } from '../engine/rites';
import { collection } from '../engine/economy';
import { HOUSE, belongingRows, festivalError } from '../engine/households';
import { STRIKE, exposureBand, strikeError, strikeOdds, type StrikeAim } from '../engine/strike';
import { SMEAR, smearError, smearOdds, type SmearMode } from '../engine/smear';
import { realmFollowersPop } from '../engine/actors';
import { KIN, disposition, peaceCost } from '../engine/kin';
import { FRONTS, frontCost, frontUpkeep, hasFront } from '../engine/fronts';
import { councilCost } from '../engine/doctrine';
import { VISIONS, towardFounding } from '../engine/visions';
import { variantName, variantRows, visitCost } from '../engine/variants';
import { h, richText, select, sub } from './dom';
import { GROUPS, OFFERS, blockNodes, groupRows, groupSpec, reachableNotables, type Offer } from '../engine/groups';
import { tradePath } from '../engine/missionaries';
import { statLabel } from '../engine/characters';
import { choiceError, successChance, roller, EVENTS } from '../engine/events';
import { fillSlots, plain } from '../text/templates';

const INSTITUTION_HELP: Record<InstitutionType, string> = {
  meetingHouse: 'A place to gather: raises fervor and keeps members from leaving. The cheapest foothold.',
  temple: 'A grand house of worship: draws traditionalists and the status-minded and pulls the faith toward hierarchy, but is seen by rulers.',
  seminary: 'A house of study: trains theologians, missionaries and envoys faster than anything else, adds a little recruiting pressure, and steadies the creed against drift.',
  granary: 'Stores and gives out grain: eases hunger around it and trains healers.',
  school: 'Teaches children: more of them keep the faith, adds influence among the educated, and trains scholars.',
};
type Kind = 'preach' | 'alms' | 'lieLow' | 'reward' | 'move' | 'build' | 'investigate' | 'accuse' | 'adopt' | 'abandon' | 'listen' | 'renewal' | 'court' | 'anoint' | 'restate' | 'embrace' | 'unify' | 'recognise' | 'seize' | 'peace' | 'front' | 'closeFront' | 'uplift' | 'woo' | 'mission' | 'envoy' | 'recall' | 'divine' | 'denounce' | 'slander' | 'collection' | 'strike' | 'disown' | 'festival' | 'fees' | 'decree' | 'degree' | 'path' | 'merge' | 'staff' | 'tractFocus';
const KIND_LABEL: Record<Kind, string> = {
  build: 'Build an institution',
  investigate: 'Investigate someone',
  accuse: 'Accuse someone of spying',
  preach: 'Preach',
  alms: 'Give alms',
  lieLow: 'Lie low',
  reward: 'Reward someone',
  move: 'Send someone on the road',
  adopt: 'Adopt a practice',
  abandon: 'Abandon a practice',
  listen: 'Hear grievances openly',
  renewal: 'Hold a renewal retreat',
  court: 'Court the ruler',
  divine: 'Proclaim the ruler divine',
  anoint: 'Anoint an heir',
  restate: 'Call a council to restate the creed',
  embrace: 'Bless the new ways',
  unify: 'Bring a region back into line',
  recognise: 'Recognise a regional variant',
  seize: 'Seize the throne',
  peace: 'Make peace with a breakaway',
  front: 'Found a front organisation',
  closeFront: 'Close a front (free)',
  uplift: 'Raise up a low-status group',
  woo: 'Court a chief, headman or steward',
  mission: 'Post a missionary',
  envoy: 'Send an envoy to a ruler\'s court',
  recall: 'Recall a missionary (free)',
  collection: 'Take up a collection',
  festival: 'Hold a feast and matchmaking',
  fees: 'Set the price of a ceremony',
  decree: 'Decree on marriage and children',
  degree: 'Open the next degree of initiation',
  path: 'Change the faith\'s aim (once only)',
  merge: 'Merge a sister church back into ours',
  staff: 'Appoint who runs an institution (free)',
  tractFocus: 'Aim the tracts: a rival\'s flock, or our own (free)',
  strike: 'Send the hard men against a rival',
  disown: 'Publicly disown the extremist wing (free)',
  denounce: 'Denounce a rival faith to a ruler',
  slander: 'Spread a slander against a rival faith',
};

export function describeAction(s: GameState, a: PlayerAction): string {
  const who = 'charId' in a && a.charId ? charById(s, a.charId)?.name : '';
  switch (a.type) {
    case 'preach':
      return `${who} preaches in ${nodeById(s, a.nodeId).name}`;
    case 'alms':
      return `Alms for ${regionById(s, a.regionId).name}`;
    case 'lieLow':
      return `Lie low in ${s.realms.find((r) => r.id === a.realmId)!.name}`;
    case 'reward':
      return `Reward ${who}: ${a.kind}`;
    case 'move':
      return `${who} travels to ${nodeById(s, a.nodeId).name}`;
    case 'assign':
      return `${who} becomes ${a.role ?? 'unassigned'}`;
    case 'build':
      return `Build a ${loadContent().institutions[a.institution].label.toLowerCase()} in ${regionById(s, a.regionId).name}`;
    case 'investigate':
      return `Investigate ${charById(s, a.suspectId)?.name}`;
    case 'accuse':
      return `Accuse ${charById(s, a.suspectId)?.name} of spying`;
    case 'adopt':
      return `Adopt ${loadContent().practices[a.practice]?.label}`;
    case 'abandon':
      return `Abandon ${loadContent().practices[a.practice]?.label}`;
    case 'listen':
      return a.charId ? `${who} hears grievances` : 'Hear grievances';
    case 'renewal':
      return 'A renewal retreat';
    case 'anoint':
      return `Anoint ${who} as heir`;
    case 'restate':
      return 'A council to restate the founding creed';
    case 'embrace':
      return 'Bless the new ways the faithful have found';
    case 'unify':
      return `A visitor to bring ${variantName(s, playerFaith(s), a.regionId)} back into line`;
    case 'recognise':
      return `Recognise ${variantName(s, playerFaith(s), a.regionId)}`;
    case 'event': {
      const e = playerFaith(s).event;
      const def = e && loadContent().events[e.id];
      return def ? `Answer: ${plain(fillSlots(s, def.choices[a.choice]?.label ?? '', e.refs))}` : 'Answer the event';
    }
    case 'vision':
      return a.response === 'endorse' ? 'Endorse the vision' : a.response === 'optional' ? 'Make the vision optional' : 'Suppress the vision';
    case 'fees':
      return `${CEREMONY_LABEL[a.ceremony][0]}: ${LEVEL_LABEL[a.level]}`;
    case 'decree':
      return `${a.on ? 'Decree' : 'Lift'}: ${DECREE_LABEL[a.decree][0].toLowerCase()}`;
    case 'path':
      return `Change the faith's aim to ${PATH_LABEL[a.path].split(':')[0].toLowerCase()}`;
    case 'degree':
      return 'Open the next degree of initiation';
    case 'festival':
      return `Hold a feast in ${regionById(s, a.regionId).name}`;
    case 'disown':
      return 'Publicly condemn the extremist wing';
    case 'strike': {
      const t = s.faiths.find((x) => x.id === a.faithId)?.name ?? 'a rival';
      return a.aim === 'leader' ? `Quietly arrange for the leader of ${t} in ${regionById(s, a.regionId).name} to be dealt with` : `Let the wing loose on ${t} in ${regionById(s, a.regionId).name}`;
    }
    case 'collection':
      return 'Take up a collection among the members';
    case 'smear': {
      const t = s.faiths.find((x) => x.id === a.faithId)?.name ?? 'a rival';
      const r = s.realms.find((x) => x.id === a.realmId)!.name;
      return a.mode === 'denounce' ? `Report ${t} to the court of ${r}` : `Spread a slander about ${t} in ${r}`;
    }
    case 'split':
      return a.choice === 'follow' ? 'Follow the breakaway' : 'Stay with the old faith';
    case 'divine':
      return `Proclaim the ruler of ${s.realms.find((r) => r.id === a.realmId)!.name} divine`;
    case 'envoy':
      return `Send ${who} to the court of ${s.realms.find((r) => r.id === a.realmId)!.name}`;
    case 'mission':
      return `Post ${who} to ${regionById(s, a.regionId).name}`;
    case 'recall':
      return `Recall ${who} from the mission`;
    case 'uplift':
      return `Upliftment for ${groupSpec(loadContent(), a.groupId).label}`;
    case 'woo': {
      const n = charById(s, a.notableId);
      return `Court ${n ? `${n.name}, ${n.title}` : 'a notable'}, offering ${OFFERS[a.offer].label}`;
    }
    case 'front':
      return `Found a front in ${regionById(s, a.regionId).name}`;
    case 'closeFront':
      return `Close our front in ${regionById(s, a.regionId).name}`;
    case 'tractFocus':
      return `Aim the tracts${a.target ? ' at ' + (s.faiths.find((x) => x.id === a.target)?.name ?? 'a rival') : ''}${a.aim ? ' toward ' + AIM_LABEL[a.aim as TractAim][0].toLowerCase() : ''}`;
    case 'staff':
      return `${who} takes charge of the ${loadContent().institutions[s.institutions.find((i) => i.id === a.institutionId)!.type].label.toLowerCase()} in ${regionById(s, s.institutions.find((i) => i.id === a.institutionId)!.regionId).name}`;
    case 'merge':
      return `Join ${s.faiths.find((x) => x.id === a.faithId)?.name ?? 'the sister church'} to ours`;
    case 'peace':
      return `A delegation to make peace with ${s.faiths.find((x) => x.id === a.faithId)?.name ?? 'the breakaway'}`;
    case 'seize':
      return `Put ${claimant(s, playerFaith(s), s.realms.find((r) => r.id === a.realmId)!)?.name ?? 'our claimant'} on the throne of ${s.realms.find((r) => r.id === a.realmId)!.name}`;
    case 'court':
      return `Gifts and envoys to the court of ${s.realms.find((r) => r.id === a.realmId)!.name}`;
  }
}

/** A pending vision: who saw what, and the three answers (free; ignoring it is a fourth). */
function renderVision(s: GameState, pending: PlayerAction[], onChange: () => void): HTMLElement | null {
  const f = playerFaith(s);
  const v = f.vision;
  if (!v || pending.some((a) => a.type === 'vision')) return null;
  const C = loadContent();
  const seer = charById(s, v.seerId);
  const what =
    v.kind === 'tenet'
      ? `"${v.tenet}". It would turn the teaching toward ${C.drift[v.axis!][v.dir! > 0 ? 'up' : 'down']}${towardFounding(f, v) ? ', back toward the founding' : ''}.`
      : `a call to take up ${C.practices[v.practice!].label.toLowerCase()}.`;
  const left = VISIONS.patience - (s.year - v.year);
  const answer = (response: VisionResponse) => () => (pending.push({ type: 'vision', response }), onChange());
  return h(
    'div',
    { class: 'vision' },
    h('p', {}, `${seer?.name ?? 'A seer'} has had a vision: ${what}`),
    sub(`Endorse: it becomes teaching, the seer a prophet, fervor rises. Optional: a gentler change. Suppress: the seer is wounded and may turn heretic. Ignore it and it spreads anyway in ${left} year${left === 1 ? '' : 's'}. Answering costs no action.`),
    h('div', { class: 'row' }, h('button', { onclick: answer('endorse') }, 'Endorse'), h('button', { onclick: answer('optional') }, 'Make optional'), h('button', { onclick: answer('suppress') }, 'Suppress')),
  );
}

/** A breakaway has taken a real share: stay with the old faith, or follow it (free). */
function renderSplit(s: GameState, pending: PlayerAction[], onChange: () => void): HTMLElement | null {
  const f = playerFaith(s);
  const sp = f.split;
  if (!sp || pending.some((a) => a.type === 'split')) return null;
  const kin = s.faiths.find((x) => x.id === sp.newId);
  if (!kin) return null;
  const lead = charById(s, kin.leaderId);
  const left = SPLIT.patience - (s.year - sp.year);
  const theirs = Math.round(followers(s, kin.id));
  const ours = Math.round(followers(s, f.id));
  const answer = (choice: 'stay' | 'follow') => () => (pending.push({ type: 'split', choice }), onChange());
  return h(
    'div',
    { class: 'vision' },
    h('p', {}, `${lead?.name ?? 'A dissenter'} has left with about ${theirs} people and founded ${kin.name}. We keep about ${ours}. Where do we stand?`),
    sub(`Stay: we keep our name, our teaching and our buildings; they become a rival or, if we make peace, a sister church. Follow: the leadership goes over to ${kin.name}, under ${lead?.name ?? 'their leader'}, with their teaching and only the friends who go along. We start again smaller; the old church becomes a rival. Answering costs no action. Left alone it settles as "stay" in ${left} year${left === 1 ? '' : 's'}.`),
    h('div', { class: 'row' }, h('button', { onclick: answer('stay') }, 'Stay with the old faith'), h('button', { onclick: answer('follow') }, `Follow ${kin.name}`)),
  );
}

/** A pending authored event: its card and choices (free to answer; left alone, it takes its default). */
function renderEventCard(s: GameState, pending: PlayerAction[], onChange: () => void): HTMLElement | null {
  const f = playerFaith(s);
  const e = f.event;
  if (!e || pending.some((a) => a.type === 'event')) return null;
  const def = loadContent().events[e.id];
  if (!def) return null;
  const left = EVENTS.patience - (s.year - e.year);
  const noRef = () => {};
  return h(
    'div',
    { class: 'vision event' },
    h('p', {}, h('strong', {}, plain(fillSlots(s, def.title, e.refs))), ' ', richText(fillSlots(s, def.text, e.refs), noRef)),
    ...def.choices.map((ch, i) => {
      const err = choiceError(s, ch);
      const odds = ch.check
        ? (() => {
            const r = roller(s, f, e.refs, ch);
            const p = Math.round(successChance(s, f, e.refs, ch) * 100);
            return ` (${r.who ? r.who.name : 'no one fit'} rolls ${statLabel(ch.check.stat)}, about ${p}% to succeed)`;
          })()
        : '';
      return h(
        'div',
        { class: 'event-choice' },
        h('button', { disabled: !!err, onclick: () => (pending.push({ type: 'event', choice: i }), onChange()) }, plain(fillSlots(s, ch.label, e.refs))),
        h('span', { class: 'sub' }, ' ', plain(fillSlots(s, ch.hint ?? '', e.refs)), odds, err ? ` ${err}` : '', i === def.ignore ? ' (what happens if we do nothing)' : ''),
      );
    }),
    h('p', { class: 'sub' }, `Free to answer. Settles itself in ${left} year${left === 1 ? '' : 's'} if ignored.`),
  );
}

export function renderChoices(s: GameState, pending: PlayerAction[], onChange: () => void, onEndYear: () => void): HTMLElement {
  const faith = playerFaith(s);
  const members = activeMembers(s, faith.id);
  const used = pending.filter((a) => !isFree(a)).length;
  let kind: Kind = 'preach';
  const draft: Record<string, string> = {};
  const builder = h('div', { class: 'builder' });
  const error = h('div', { class: 'error' });

  const reachableNodes = (charId: string) => {
    const c = charById(s, charId);
    if (!c) return [];
    const reg = regionById(s, c.regionId);
    return [reg.id, ...reg.trade].flatMap((rid) => regionById(s, rid).nodeIds.map((id) => nodeById(s, id)).map((n) => ({ value: n.id, label: `${n.name} (${regionById(s, n.regionId).name})` })));
  };
  const peopleOpts = members.map((c) => ({ value: c.id, label: `${c.name}, ${c.title}` }));

  const build = (): PlayerAction | null => {
    switch (kind) {
      case 'preach':
        return draft.charId && draft.nodeId ? { type: 'preach', charId: draft.charId, nodeId: draft.nodeId } : null;
      case 'alms':
        return draft.regionId ? { type: 'alms', regionId: draft.regionId } : null;
      case 'lieLow':
        return draft.realmId ? { type: 'lieLow', realmId: draft.realmId } : null;
      case 'reward':
        return draft.charId ? { type: 'reward', charId: draft.charId, kind: (draft.reward as RewardKind) ?? 'rank' } : null;
      case 'move':
        return draft.charId && draft.nodeId ? { type: 'move', charId: draft.charId, nodeId: draft.nodeId } : null;
      case 'build':
        return draft.regionId && draft.inst ? { type: 'build', regionId: draft.regionId, institution: draft.inst as InstitutionType } : null;
      case 'investigate':
      case 'accuse':
        return draft.charId ? { type: kind, suspectId: draft.charId } : null;
      case 'adopt':
      case 'abandon':
        return draft.practice ? { type: kind, practice: draft.practice } : null;
      case 'listen':
        return { type: 'listen', ...(draft.charId ? { charId: draft.charId } : {}) };
      case 'renewal':
        return { type: 'renewal' };
      case 'restate':
        return { type: 'restate' };
      case 'unify':
        return draft.variant ? { type: 'unify', regionId: draft.variant } : null;
      case 'recognise':
        return draft.variant ? { type: 'recognise', regionId: draft.variant } : null;
      case 'embrace':
        return { type: 'embrace' };
      case 'anoint':
        return draft.charId ? { type: 'anoint', charId: draft.charId } : null;
      case 'court':
        return draft.realmId ? { type: 'court', realmId: draft.realmId } : null;
      case 'seize':
        return draft.realmId ? { type: 'seize', realmId: draft.realmId } : null;
      case 'front':
        return draft.frontRegion ? { type: 'front', regionId: draft.frontRegion } : null;
      case 'closeFront':
        return draft.frontRegion ? { type: 'closeFront', regionId: draft.frontRegion } : null;
      case 'divine':
        return draft.realmId ? { type: 'divine', realmId: draft.realmId } : null;
      case 'envoy':
        return draft.charId && draft.realmId ? { type: 'envoy', charId: draft.charId, realmId: draft.realmId } : null;
      case 'mission':
        return draft.charId && draft.missionRegion ? { type: 'mission', charId: draft.charId, regionId: draft.missionRegion } : null;
      case 'recall':
        return draft.charId ? { type: 'recall', charId: draft.charId } : null;
      case 'uplift':
        return draft.groupId ? { type: 'uplift', groupId: draft.groupId } : null;
      case 'woo':
        return draft.notableId ? { type: 'woo', notableId: draft.notableId, offer: (draft.offer || 'title') as Offer } : null;
      case 'collection':
        return { type: 'collection' };
      case 'disown':
        return { type: 'disown' };
      case 'fees':
        return draft.ceremony && draft.level ? { type: 'fees', ceremony: draft.ceremony as Ceremony, level: draft.level as FeeLevel } : null;
      case 'decree':
        return draft.decree ? { type: 'decree', decree: draft.decree as Decree, on: draft.decreeOn !== 'off' } : null;
      case 'degree':
        return { type: 'degree' };
      case 'path':
        return draft.path ? { type: 'path', path: draft.path as VictoryPath } : null;
      case 'festival':
        return draft.regionId ? { type: 'festival', regionId: draft.regionId } : null;
      case 'strike':
        return draft.faithId && draft.strikeRegion ? { type: 'strike', aim: (draft.aim || 'raid') as StrikeAim, faithId: draft.faithId, regionId: draft.strikeRegion } : null;
      case 'denounce':
      case 'slander':
        return draft.faithId && draft.smearRealm ? { type: 'smear', mode: kind, faithId: draft.faithId, realmId: draft.smearRealm } : null;
      case 'tractFocus':
        return { type: 'tractFocus', target: draft.tractTarget || null, aim: draft.tractAim || null };
      case 'staff':
        return draft.instId && draft.charId ? { type: 'staff', institutionId: draft.instId, charId: draft.charId } : null;
      case 'merge':
        return draft.faithId ? { type: 'merge', faithId: draft.faithId } : null;
      case 'peace':
        return draft.faithId ? { type: 'peace', faithId: draft.faithId } : null;
    }
  };

  const redraw = () => {
    const fields: HTMLElement[] = [select((Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] })), kind, (v) => {
      kind = v as Kind;
      for (const k of Object.keys(draft)) delete draft[k];
      redraw();
    })];
    if (kind === 'adopt' || kind === 'abandon') {
      const C = loadContent();
      const ids = kind === 'adopt' ? Object.keys(C.practices).filter((id) => !faith.practices.includes(id)) : faith.practices;
      const opts = ids.map((id) => {
        const p = C.practices[id];
        const dims = Object.entries(p.dims).map(([k, v]) => `${k} ${v}`).join(', ');
        return { value: id, label: `${p.label}${kind === 'adopt' ? ` (${[p.cost ? `${p.cost} coin` : '', p.minFervor ? `fervor ${p.minFervor}+` : '', dims].filter(Boolean).join('; ')})` : ''}` };
      });
      draft.practice ??= opts[0]?.value ?? '';
      fields.push(select(opts, draft.practice, (v) => ((draft.practice = v), redraw())));
      const p = C.practices[draft.practice];
      if (p) fields.push(sub(p.desc));
    }
    if (kind === 'listen') {
      draft.charId ??= [...members].sort((a, b) => b.stats.emp - a.stats.emp)[0]?.id ?? '';
      fields.push(select(peopleOpts.map((o) => ({ ...o, label: `${o.label} (Empathy ${charById(s, o.value)?.stats.emp})` })), draft.charId, (v) => (draft.charId = v)));
    }
    if (kind === 'preach' || kind === 'reward' || kind === 'move' || kind === 'investigate' || kind === 'accuse' || kind === 'anoint') {
      const pool = kind === 'preach' || kind === 'move' ? peopleOpts : peopleOpts.filter((o) => o.value !== faith.leaderId).map((o) => {
        const ev = charById(s, o.value)?.evidence;
        return ev ? { ...o, label: `${o.label} (suspicion ${Math.round(ev)})` } : o;
      });
      draft.charId ??= pool[0]?.value ?? '';
      fields.push(select(pool, draft.charId, (v) => ((draft.charId = v), delete draft.nodeId, redraw())));
    }
    if (kind === 'preach' || kind === 'move') {
      const nodes = reachableNodes(draft.charId);
      draft.nodeId ??= nodes[0]?.value ?? '';
      fields.push(select(nodes, draft.nodeId, (v) => (draft.nodeId = v)));
    }
    if (kind === 'reward') {
      draft.reward ??= 'rank';
      fields.push(
        select(
          [
            { value: 'rank', label: 'Raise in rank' },
            { value: 'coin', label: `Gift of coin (${COIN_GIFT})` },
            { value: 'protection', label: `Protection (${PROTECTION_COST})` },
            { value: 'voice', label: 'A voice in doctrine' },
          ],
          draft.reward,
          (v) => (draft.reward = v),
        ),
      );
    }
    if (kind === 'alms') {
      const regions = s.regions.filter((r) => members.some((c) => c.regionId === r.id) || r.realmId === 'vael');
      draft.regionId ??= regions[0]?.id ?? '';
      fields.push(select(regions.map((r) => ({ value: r.id, label: `${r.name} (${almsCost(s, r.id)} coin)` })), draft.regionId, (v) => (draft.regionId = v)));
    }
    if (kind === 'unify' || kind === 'recognise') {
      const rows = variantRows(s, loadContent(), faith);
      draft.variant ??= rows[0]?.regionId ?? '';
      if (!rows.some((r) => r.regionId === draft.variant)) draft.variant = rows[0]?.regionId ?? '';
      fields.push(
        rows.length
          ? select(rows.map((r) => ({ value: r.regionId, label: `${r.name}: ${r.gap.toFixed(0)}% apart, tension ${Math.round(r.tension)}${kind === 'unify' ? `; ${visitCost(s, r.regionId)} coin` : ''}` })), draft.variant, (v) => (draft.variant = v))
          : sub('The faith is kept much the same everywhere for now.'),
      );
      fields.push(
        sub(kind === 'unify' ? 'Pulls the local practice back toward the doctrine and eases tension; locals resent it.' : 'Tension there eases and builds slowly from now on, but each recognised variant loosens the hold on the creed.'),
      );
    }
    if (kind === 'restate')
      fields.push(sub(`${councilCost(s)} coin. Pulls the teaching back toward the founding; purists are pleased, those who liked the new ways are not. A theologian argues the case.`));
    if (kind === 'embrace') fields.push(sub('Moves the teaching toward what the faithful already believe. Fervor rises; purists feel betrayed. Drift grows.'));
    if (kind === 'renewal') fields.push(sub(`${renewalCost(s)} coin for the whole flock.`));
    if (kind === 'build') {
      const C = loadContent();
      draft.inst ??= 'meetingHouse';
      fields.push(select(INSTITUTION_TYPES.map((t) => ({ value: t, label: `${C.institutions[t].label} (${C.institutions[t].cost}, upkeep ${C.institutions[t].upkeep})` })), draft.inst, (v) => (draft.inst = v)));
      const regions = s.regions.filter((r) => regionFollowers(s, r.id, faith.id) >= 1);
      draft.regionId ??= regions[0]?.id ?? '';
      fields.push(select(regions.map((r) => ({ value: r.id, label: r.name })), draft.regionId, (v) => (draft.regionId = v)));
      fields.push(sub(INSTITUTION_HELP[draft.inst as InstitutionType] + ` Needs ${MIN_FOLLOWERS_TO_BUILD} followers in the region (a meeting house only ${MISSION_HOUSE_FOLLOWERS} where a missionary of ours has worked two years), and a member living there to run it. Each healthy one also raises new trained members from the region's faithful: ${Object.keys(TRAINS[draft.inst as InstitutionType]).join(', ')}.`));
      const err = draft.regionId ? buildError(s, C, faith.id, draft.inst as InstitutionType, draft.regionId) : null;
      if (err) fields.push(sub(err));
    }
    if (kind === 'court') {
      draft.realmId ??= s.realms[0].id;
      fields.push(select(s.realms.map((r) => ({ value: r.id, label: `${r.name} (favour ${Math.round(r.favour[faith.id] ?? 0)}; ${courtCost(s, r.id)} coin)` })), draft.realmId, (v) => (draft.realmId = v)));
    }
    if (kind === 'divine') {
      const open = s.realms.filter((r) => !divineError(s, faith, r.id));
      const pool = open.length ? open : s.realms.filter((r) => !r.stub && r.rulerId);
      draft.realmId = pool.some((r) => r.id === draft.realmId) ? draft.realmId : pool[0]?.id;
      fields.push(
        select(
          pool.map((r) => {
            const { mod, dc } = divineChance(s, faith, r);
            return { value: r.id, label: `${r.name} (favour ${Math.round(r.favour[faith.id] ?? 0)}; ${Math.max(5, Math.min(95, Math.round(((21 - (dc - mod)) / 20) * 100)))}% to succeed)` };
          }),
          draft.realmId,
          (v) => (draft.realmId = v),
        ),
      );
      fields.push(
        sub(
          `${DIVINE.cost} coin. Needs ${DIVINE.minFollowers} followers in the realm and the ruler's favour at ${DIVINE.minFavour}+. Success lifts favour and trust and the ruler's favour is topped up each year, but the devout lose fervor, strain builds, the old church resents us and the creed bends toward the crown. A new ruler ends it. A failure is taken for blasphemy: favour and trust fall and Heat rises.`,
        ),
      );
      const err = draft.realmId ? divineError(s, faith, draft.realmId) : 'No ruler to proclaim.';
      if (err) fields.push(sub(err));
    }
    if (kind === 'front') {
      const near = new Set<string>();
      for (const r of s.regions) if (regionFollowers(s, r.id, faith.id) >= 1) [r.id, ...r.trade].forEach((x) => near.add(x));
      const rows = s.regions.filter((r) => near.has(r.id) && !hasFront(faith, r.id));
      draft.frontRegion ??= rows[0]?.id ?? '';
      fields.push(
        select(rows.map((r) => ({ value: r.id, label: `${r.name} (${frontCost(s, r.id)} coin, then ${frontUpkeep(s, r.id)} a year)` })), draft.frontRegion, (v) => (draft.frontRegion = v)),
        sub(`A charity, study circle or business that recruits for us under another name. It adds steady recruiting and charity in its region, and people there meet the friendly front, not the group, so our control and notoriety put off only half as many. Each year it may be exposed as deceptive recruitment: closed, with notoriety and Heat. At most ${FRONTS.max}.`),
      );
    }
    if (kind === 'closeFront') {
      const rows = s.regions.filter((r) => hasFront(faith, r.id));
      draft.frontRegion ??= rows[0]?.id ?? '';
      fields.push(rows.length ? select(rows.map((r) => ({ value: r.id, label: `${r.name} (${faith.frontKinds?.[r.id] ?? 'a front'}; ${frontUpkeep(s, r.id)} a year)` })), draft.frontRegion, (v) => (draft.frontRegion = v)) : sub('We run no fronts.'));
    }
    if (kind === 'collection') {
      fields.push(
        sub(
          `Pass the plate at the gatherings: about ${Math.round(collectionYield(s))} coin now, more with higher fervor and a bigger flock. It costs goodwill (fervor falls a little), and a second collection within ${COLLECTION.cooldown} years yields about a third as much and costs more. Your leader's Charisma decides how well it goes.`,
        ),
      );
    }
    if (kind === 'fees') {
      draft.ceremony ||= 'marriage';
      draft.level ||= feeOf(faith, draft.ceremony as Ceremony);
      fields.push(select(CEREMONIES.map((c) => ({ value: c, label: `${CEREMONY_LABEL[c][0]} (now ${LEVEL_LABEL[feeOf(faith, c)]})` })), draft.ceremony, (v) => ((draft.ceremony = v), (draft.level = feeOf(faith, v as Ceremony)), redraw())));
      fields.push(select(FEE_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] })), draft.level, (v) => (draft.level = v)));
      const gross = ritesGross(s, faith);
      fields.push(
        sub(`${CEREMONY_LABEL[draft.ceremony as Ceremony][0]}: ${CEREMONY_LABEL[draft.ceremony as Ceremony][1]}. Members hold about ${Math.round(riteCounts(s, faith)[draft.ceremony as Ceremony])} a year. A fee is paid by those who use the faith's rites, more by the better off, and it is limited by how many organisers and halls can collect it. A fixed or premium fee is felt by the poor: fervor falls where they live, strain and notoriety rise, and at premium prices the poorest drift to the old church. Free rites earn goodwill. Rites bring in about ${Math.round(Object.values(gross).reduce((a, b) => a + b, 0) * collection(s))} coin a year now.`),
      );
    }
    if (kind === 'decree') {
      draft.decree ||= 'earlyMarriage';
      fields.push(select(DECREES.map((d) => ({ value: d, label: `${DECREE_LABEL[d][0]} (${decreeOn(faith, d) ? 'in force' : 'not in force'})` })), draft.decree, (v) => ((draft.decree = v), (draft.decreeOn = decreeOn(faith, v as Decree) ? 'off' : 'on'), redraw())));
      draft.decreeOn ||= decreeOn(faith, draft.decree as Decree) ? 'off' : 'on';
      fields.push(sub(`${decreeOn(faith, draft.decree as Decree) ? 'Lift this decree.' : 'Make this a decree.'} ${DECREE_LABEL[draft.decree as Decree][1]}`));
    }
    if (kind === 'path') {
      const opts = VICTORY_PATHS.filter((x) => x !== s.settings.victory);
      draft.path = opts.includes(draft.path as VictoryPath) ? draft.path : opts[0];
      fields.push(select(opts.map((x) => ({ value: x, label: PATH_LABEL[x] })), draft.path, (v) => ((draft.path = v), redraw())));
      fields.push(sub(`${REORIENT.cost} coin, and the faithful are unsettled (fervor falls a little, strain rises). Allowed once only, and the new aim starts from whatever the faith has already built. Our aim now: ${PATH_LABEL[s.settings.victory]}.`));
      const err = pathError(s, draft.path as VictoryPath);
      if (err) fields.push(sub(err));
    }
    if (kind === 'degree') {
      const n = faith.degrees ?? 0;
      fields.push(sub(`${degreeCost(faith)} coin. Needs the Initiation grades practice and ${DEGREES.perDegreeFollowers * (n + 1)} followers. Members who pay climb the ladder: the devout and the well-off ascend (each later degree brings less), and they feel chosen. The poor are left outside and resent it, and every degree is another secret to keep (strain). We have ${n} of ${DEGREES.max} degrees open and members pay about ${Math.round(degreeGross(s, faith) * collection(s))} coin a year for them.`));
      const err = degreeError(s, faith);
      if (err) fields.push(sub(err));
    }
    if (kind === 'festival') {
      const here = s.regions.filter((r) => s.nodes.some((n) => n.regionId === r.id && (n.members[faith.id] ?? []).some((x) => x > 0)));
      draft.regionId = here.some((r) => r.id === draft.regionId) ? draft.regionId : here[0]?.id ?? '';
      fields.push(
        here.length
          ? select(here.map((r) => { const b = belongingRows(s, faith, r); return { value: r.id, label: `${r.name} (loneliness ${b.need >= 0.5 ? 'high' : b.need >= 0.35 ? 'some' : 'low'}; our fellowship ${b.offer >= 0.5 ? 'strong' : b.offer >= 0.3 ? 'fair' : 'thin'})` }; }), draft.regionId, (v) => (draft.regionId = v))
          : sub('We have no one anywhere to gather.'),
        sub(`${HOUSE.festivalCost} coin. A feast and gathering where families and the unattached meet. For ${HOUSE.festivalYears} years people there who lack a circle find one with us (belonging is met, which draws the lonely: young people in towns and quarters most), fervor rises a little, and a few members are matched.`),
      );
      const err = draft.regionId ? festivalError(s, faith, draft.regionId) : null;
      if (err) fields.push(sub(err));
    }
    if (kind === 'disown') {
      fields.push(sub('Free. We tell the courts the hardliners act without our leave. It halves the exposure that links their work to us, weakens the wing, and a wing that feels betrayed may split away.'));
    }
    if (kind === 'strike') {
      const rivals = s.faiths.filter((x) => x.kind === 'movement' && !x.isPlayer && followers(s, x.id) >= 1);
      draft.faithId = rivals.some((x) => x.id === draft.faithId) ? draft.faithId : rivals[0]?.id ?? '';
      const target = s.faiths.find((x) => x.id === draft.faithId);
      const places = target ? s.regions.filter((r) => !strikeError(s, faith, target.id, r.id)) : [];
      draft.strikeRegion = places.some((r) => r.id === draft.strikeRegion) ? draft.strikeRegion : places[0]?.id ?? '';
      draft.aim ||= 'raid';
      const lead = charById(s, faith.wing?.leaderId);
      const exp = exposureBand(faith.wing?.exposure ?? 0);
      if (!rivals.length) fields.push(sub('No rival faith has followers to strike at.'));
      else {
        fields.push(select(rivals.map((x) => ({ value: x.id, label: x.name })), draft.faithId, (v) => ((draft.faithId = v), redraw())));
        fields.push(select(places.length ? places.map((r) => ({ value: r.id, label: `${r.name}` })) : [{ value: '', label: 'nowhere they can be reached' }], draft.strikeRegion, (v) => (draft.strikeRegion = v)));
        fields.push(
          select(
            (['raid', 'leader'] as const).map((x) => ({ value: x, label: `${x === 'raid' ? 'Break up their gathering' : 'Strike at their leader'} (${Math.round(strikeOdds(s, faith, x).chance * 100)}% to go cleanly)` })),
            draft.aim,
            (v) => ((draft.aim = v), redraw()),
          ),
        );
        const err = draft.strikeRegion ? strikeError(s, faith, draft.faithId, draft.strikeRegion) : strikeError(s, faith, draft.faithId, places[0]?.id ?? '');
        fields.push(
          sub(
            `${STRIKE.cost} coin. ${lead ? `${lead.name}, who leads the wing, acts` : 'The wing acts'} without our name on it. A raid thins their congregation and shakes their fervor; a blow at their leader removes them and turns the rival into an enemy for good. Either risks making a martyr, and each adds to a hidden exposure that links the wing's work to us (now: ${exp}). A clumsy attempt costs the wing's man his freedom and us the court's trust. Violence also feeds the wing, strains us and troubles the devout. A cunning go-between keeps the trail short${strikeOdds(s, faith, draft.aim as StrikeAim).go ? `: ${strikeOdds(s, faith, draft.aim as StrikeAim).go!.name}` : ''}.`,
          ),
        );
        if (err) fields.push(sub(err));
      }
    }
    if (kind === 'denounce' || kind === 'slander') {
      const mode: SmearMode = kind;
      const rivals = s.faiths.filter((x) => x.kind === 'movement' && !x.isPlayer && s.realms.some((r) => !r.stub && realmFollowersPop(s, r, x.id).followers >= SMEAR.minPresence));
      draft.faithId = rivals.some((x) => x.id === draft.faithId) ? draft.faithId : rivals[0]?.id ?? '';
      const target = s.faiths.find((x) => x.id === draft.faithId);
      const there = target ? s.realms.filter((r) => !r.stub && realmFollowersPop(s, r, target.id).followers >= SMEAR.minPresence) : [];
      draft.smearRealm = there.some((r) => r.id === draft.smearRealm) ? draft.smearRealm : there[0]?.id ?? '';
      if (!rivals.length) fields.push(sub('No rival faith has a foothold at a court we can reach.'));
      else {
        fields.push(select(rivals.map((x) => ({ value: x.id, label: x.name })), draft.faithId, (v) => ((draft.faithId = v), redraw())));
        fields.push(
          select(
            there.map((r) => {
              const o = smearOdds(s, mode, target!, r);
              const err = smearError(s, mode, target!.id, r.id);
              return { value: r.id, label: `${r.name} (${err ? 'not possible' : `${Math.round(o.chance * 100)}% to succeed`}; ruler's trust in them ${Math.round(rel(r, target!.id).trust)})` };
            }),
            draft.smearRealm,
            (v) => ((draft.smearRealm = v), redraw()),
          ),
        );
        const err = smearError(s, mode, draft.faithId, draft.smearRealm);
        fields.push(
          sub(
            mode === 'denounce'
              ? `${SMEAR.cost} coin. We report what is true about them: their Heat, notoriety and strain. It needs something real to report, and is safe for us. Success raises their Heat, cuts the ruler's trust and favour, and sours them toward us.`
              : `${SMEAR.cost} coin. We invent or inflate a charge. It works against anyone and bites harder, but may be traced home: then our own Heat, notoriety and strain rise, honest members lose heart, the target turns on us, and the envoy may be arrested.`,
          ),
        );
        if (err) fields.push(sub(err));
      }
    }
    if (kind === 'tractFocus') {
      draft.tractTarget ??= faith.tractTarget ?? '';
      draft.tractAim ??= faith.tractAim ?? '';
      const rivals = s.faiths.filter((x) => x.kind === 'movement' && !x.isPlayer && followers(s, x.id) >= 1);
      fields.push(
        select([{ value: '', label: 'No rival (recruit among the unconvinced)' }, ...rivals.map((x) => ({ value: x.id, label: `${x.name} (${Math.round(followers(s, x.id)).toLocaleString()} followers${x.parentId === faith.id ? ', our breakaway' : ''})` }))], draft.tractTarget, (v) => (draft.tractTarget = v)),
        select([{ value: '', label: 'No aim for our own flock' }, ...AIMS.map((x) => ({ value: x, label: `${AIM_LABEL[x][0]}: ${AIM_LABEL[x][1]}` }))], draft.tractAim, (v) => (draft.tractAim = v)),
        sub('Few people here can read, so a tract does most when a town crier or street preacher reads it aloud (give someone that role); other carriers (preachers, missionaries, recruiters) hand them to the lettered few, mostly the better off. Where the chosen rival has followers, the tracts shake their commitment, so they are easier to win, and a breakaway of ours grows more hostile. Elsewhere they recruit as usual. An aim for our own flock leans on our members by how many tracts reach them: the campaign works, but it adds strain and notoriety, and sceptics in the flock resent being managed.'),
      );
    }
    if (kind === 'staff') {
      const mine = s.institutions.filter((i) => i.faithId === faith.id);
      draft.instId = mine.some((i) => i.id === draft.instId) ? draft.instId : mine[0]?.id ?? '';
      const C = loadContent();
      fields.push(mine.length ? select(mine.map((i) => ({ value: i.id, label: `${C.institutions[i.type].label} in ${regionById(s, i.regionId).name} (run by ${charById(s, i.staffId)?.name ?? 'no one'}, stability ${Math.round(i.stability)})` })), draft.instId, (v) => ((draft.instId = v), redraw())) : sub('No institutions yet.'));
      const inst = mine.find((i) => i.id === draft.instId);
      if (inst) {
        const spec = C.institutions[inst.type];
        const pool = members.filter((c) => c.status === 'free' && c.regionId === inst.regionId);
        draft.charId = pool.some((c) => c.id === draft.charId) ? draft.charId : pool[0]?.id ?? '';
        fields.push(pool.length ? select(pool.map((c) => ({ value: c.id, label: `${c.name}${c.role === spec.staffRole ? ' (' + spec.staffRole + ': ideal)' : c.role ? ' (' + c.role + ')' : ''}, Intellect ${c.stats.int}` })), draft.charId, (v) => (draft.charId = v)) : sub('No free member lives in that region.'));
        fields.push(sub(`Needs a free member living in the region. The best choice is a ${spec.staffRole}. Without staff the building decays and loses its use. A seminary or school with staff also writes tracts, more with a theologian of high Intellect.`));
        const err = draft.charId ? staffError(s, inst.id, draft.charId) : null;
        if (err) fields.push(sub(err));
      }
    }
    if (kind === 'merge') {
      const opts = mergeable(s);
      draft.faithId = opts.some((x) => x.id === draft.faithId) ? draft.faithId : opts[0]?.id ?? '';
      fields.push(
        opts.length ? select(opts.map((x) => ({ value: x.id, label: `${x.name} (${Math.round(followers(s, x.id))} followers)` })), draft.faithId, (v) => (draft.faithId = v)) : sub('No friendly breakaway is large enough to join us.'),
        sub(`${MERGER.cost} coin. Their people and leaders become ours, and our teaching moves a quarter of the way toward theirs. Absorbing a church is a strain.`),
      );
      const err = draft.faithId ? mergerError(s, draft.faithId) : null;
      if (err) fields.push(sub(err));
    }
    if (kind === 'peace') {
      const kin = s.faiths.filter((x) => x.kind === 'movement' && x.parentId === faith.id && followers(s, x.id) >= 1 && (x.hostility ?? KIN.defaultStart) > KIN.sisterAt);
      draft.faithId ??= kin.sort((a, b) => (b.hostility ?? 0) - (a.hostility ?? 0))[0]?.id ?? '';
      fields.push(
        kin.length
          ? select(kin.map((x) => ({ value: x.id, label: `${x.name} (${disposition(x)}, hostility ${Math.round(x.hostility ?? KIN.defaultStart)}; ${peaceCost(s, x.id)} coin)` })), draft.faithId, (v) => (draft.faithId = v))
          : sub('No breakaway holds a grudge against us.'),
        sub('Our most charming envoy brings gifts and old ties. Success cools hostility; enough of it makes them a sister church that stops poaching and draws off the ruler\'s attention.'),
      );
    }
    if (kind === 'envoy') {
      const es = members.filter((c) => c.role === 'envoy' && c.status === 'free');
      draft.charId = es.some((c) => c.id === draft.charId) ? draft.charId : es[0]?.id ?? '';
      fields.push(es.length ? select(es.map((c) => ({ value: c.id, label: `${c.name} (${c.mission?.envoy ? `bound for ${regionById(s, c.mission.regionId).name}` : `in ${regionById(s, c.regionId).name}`})` })), draft.charId, (v) => (draft.charId = v)) : sub('No one holds the envoy role. Give it to someone in the People tab.'));
      if (es.length) {
        const c = charById(s, draft.charId)!;
        const rows = s.realms.filter((r) => !r.stub).map((r) => ({ r, to: courtRegion(s, r.id) })).map((x) => ({ ...x, path: tradePath(s, c.regionId, x.to.id) })).filter((x) => x.path);
        draft.realmId = rows.some((x) => x.r.id === draft.realmId) ? draft.realmId : rows[0]?.r.id ?? '';
        fields.push(
          select(rows.map(({ r, path }) => ({ value: r.id, label: `${r.name} (${path!.length} year${path!.length === 1 ? '' : 's'} away; favour ${Math.round(r.favour[faith.id] ?? 0)}; envoys there: ${s.characters.filter((e) => e.faithId === faith.id && e.role === 'envoy' && e.status === 'free' && s.regions.find((g) => g.id === e.regionId)?.realmId === r.id).length})` })), draft.realmId, (v) => (draft.realmId = v)),
          sub(`${ENVOY.cost} coin for gifts and the road. The envoy travels one region a year, then works that court: each year they win the ruler's favour (more with cunning and charm, and more for the rich and high-born) and build our grip on the court. They are safe unless our Heat there is high.`),
        );
      }
    }
    if (kind === 'mission' || kind === 'recall') {
      const ms = members.filter((c) => c.role === 'missionary' && c.status === 'free' && (kind === 'mission' || c.mission));
      draft.charId = ms.some((c) => c.id === draft.charId) ? draft.charId : ms[0]?.id ?? '';
      fields.push(ms.length ? select(ms.map((c) => ({ value: c.id, label: `${c.name}${c.mission ? ` (bound for ${regionById(s, c.mission.regionId).name})` : ` (in ${regionById(s, c.regionId).name})`}` })), draft.charId, (v) => (draft.charId = v)) : sub('No one holds the missionary role. Give it to someone in the People tab.'));
      if (kind === 'mission' && ms.length) {
        const c = charById(s, draft.charId)!;
        const rows = s.regions
          .map((r) => ({ r, path: tradePath(s, c.regionId, r.id) }))
          .filter((x) => x.path && x.path.length > 0)
          .sort((a, b) => a.path!.length - b.path!.length);
        draft.missionRegion = rows.some((x) => x.r.id === draft.missionRegion) ? draft.missionRegion : rows[0]?.r.id ?? '';
        fields.push(
          select(rows.map(({ r, path }) => ({ value: r.id, label: `${r.name} (${s.realms.find((x) => x.id === r.realmId)!.name}; ${path!.length} year${path!.length === 1 ? '' : 's'} away; ${Math.round((regionFollowers(s, r.id, faith.id) / Math.max(1, r.pop)) * 100)}% ours)` })), draft.missionRegion, (v) => (draft.missionRegion = v)),
          sub('A missionary travels one region a year along trade links, then seeds followers in the largest town each year. Resolve, Charisma and Health decide how well. They may be arrested or martyred, foreign rulers resent it, and after years among strangers they may go native.'),
        );
      }
    }
    if (kind === 'uplift') {
      const C = loadContent();
      const rows = groupRows(s, C, faith).filter((r) => r.status <= 0.5 && r.members >= 30);
      draft.groupId ??= rows[0]?.id ?? '';
      fields.push(
        rows.length
          ? select(rows.map((r) => ({ value: r.id, label: `${r.label} (${Math.round(r.share * 100)}% of them ours, mood ${Math.round(r.mood)}${r.offered ? `, promises kept ${Math.round(r.delivered)}%` : ''})` })), draft.groupId, (v) => (draft.groupId = v))
          : sub('No low-status group has enough of us to raise up yet.'),
        sub(`${GROUPS.upliftCost} coin. Equal standing, schooling, a place in the circle and mutual aid. It deepens commitment and wins the group, but the powerful see a threat (Heat) and the creed grows flatter. Promises kept by schools, granaries and meeting houses; broken ones breed disillusion.`),
      );
    }
    if (kind === 'woo') {
      const near = reachableNotables(s, faith);
      draft.notableId ??= near[0]?.id ?? '';
      draft.offer ??= 'title';
      fields.push(
        near.length
          ? select(near.map((c) => ({ value: c.id, label: `${c.name}, ${c.title} (${regionById(s, c.regionId).name}; ${Math.round(blockNodes(s, c.nodeId).reduce((a, n) => a + n.pop, 0)).toLocaleString()} in their orbit)` })), draft.notableId, (v) => (draft.notableId = v))
          : sub('No notable is within reach: we need followers in their region or on a trade route to it.'),
        select((Object.keys(OFFERS) as Offer[]).map((o) => ({ value: o, label: `Offer ${OFFERS[o].label}` })), draft.offer, (v) => (draft.offer = v)),
        sub(`${GROUPS.wooCost} coin. If they come, their dependents follow as a block, but as nominal converts with little fervor, and they leave with their leader if he dies or is offended. Special status angers purists in a flat faith, and rulers dislike a risen leader.`),
      );
    }
    if (kind === 'seize') {
      const rows = s.realms.filter((r) => !believerRules(s, faith, r));
      draft.realmId ??= [...rows].sort((a, b) => (faith.capture?.[b.id] ?? 0) - (faith.capture?.[a.id] ?? 0))[0]?.id ?? '';
      fields.push(
        select(
          rows.map((r) => ({ value: r.id, label: `${r.name} (grip ${Math.round(faith.capture?.[r.id] ?? 0)}; ${claimant(s, faith, r)?.name ?? 'no one at court'}; ${seizeCost(s, r.id)} coin)` })),
          draft.realmId,
          (v) => (draft.realmId = v),
        ),
        sub(`Needs a grip of ${CAPTURE.seizeAt} on the court. Success crowns our claimant and alarms every other court; failure costs the claimant's life, the envoys' freedom and the whole grip.`),
      );
    }
    if (kind === 'lieLow') {
      draft.realmId ??= s.realms[0].id;
      fields.push(select(s.realms.map((r) => ({ value: r.id, label: `${r.name} (Heat ${Math.round(r.heat[faith.id] ?? 0)})` })), draft.realmId, (v) => (draft.realmId = v)));
    }
    fields.push(
      h(
        'button',
        {
          disabled: used >= ACTIONS_PER_YEAR,
          onclick: () => {
            const a = build();
            if (!a) return;
            const err = actionError(s, a);
            if (err) {
              error.textContent = err;
              return;
            }
            pending.push(a);
            onChange();
          },
        },
        'Add',
      ),
    );
    builder.replaceChildren(...fields);
  };
  redraw();

  return h(
    'section',
    { class: 'choices' },
    h('h3', {}, `Year ${s.year + 1}: what will you do? (${used}/${ACTIONS_PER_YEAR})`),
    h(
      'ul',
      { class: 'pending' },
      ...pending.map((a, i) =>
        h('li', {}, describeAction(s, a), ' ', h('button', { class: 'link', onclick: () => (pending.splice(i, 1), onChange()) }, 'remove')),
      ),
    ),
    renderSplit(s, pending, onChange),
    renderEventCard(s, pending, onChange),
    renderVision(s, pending, onChange),
    used < ACTIONS_PER_YEAR ? builder : null,
    error,
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'primary', onclick: onEndYear }, 'End the year'),
      h(
        'button',
        {
          onclick: () => {
            pending.splice(0, pending.length, ...autoplay(s).filter((a) => !isFree(a)));
            onChange();
          },
        },
        'Suggest',
      ),
    ),
  );
}
