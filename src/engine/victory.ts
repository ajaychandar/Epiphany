// Victory paths and losses. The player picks one path at the start; only that
// path wins, but progress on all five is tracked and shown.
//  Dominance: majority in 60% of regions.
//  Patronage: a ruler adopts the faith as state religion, after staying won over
//    (favour 95+ and a quarter of the realm) for N consecutive years.
//  Endurance: come through N successions whole (fervor holds, few faithful lost).
//  Influence: tenets enter law or custom in 3 realms, even as a minority. Influence
//    settles toward a level set by how much of the elite belongs to the faith.
//  Fidelity: reach 20% of the world while drift stays under 20%.
//  State capture: a believer rules a realm and the faith holds its court for N years.

import type { Ctx } from './ctx';
import { realmFollowersPop } from './actors';
import { regionEffects } from './institutions';
import {
  CLASSES,
  activeMembers,
  charById,
  clamp,
  drift,
  fervor,
  followers,
  nodeById,
  nodeShare,
  playerFaith,
  realmOfNode,
  type Faith,
  type GameState,
  type Realm,
  type Outcome,
  type VictoryPath,
} from './state';
import { loadContent } from './content';
import { cohesion } from './control';
import { CAPTURE, believerRules, captureYearsNeeded } from './capture';

export const LOSS = { dissolvedYears: 8, dissolvedFervor: 20 };

/** How far a ruler can be won over: one devout in the established church never fully. */
export function favourCeiling(s: GameState, realm: Realm): number {
  const ruler = charById(s, realm.rulerId);
  return ruler ? clamp(100 - Math.max(0, ruler.stats.dev - 8) * 5, 40, 100) : 100;
}

/**
 * After a change of leader: did the faith come through it whole? Counts toward
 * Endurance only for a clean handover (accepted, no interregnum, not a coup)
 * that kept fervor and most of the faithful.
 */
export function noteSuccession(s: GameState, f: Faith, clean: boolean): boolean {
  if (!f.isPlayer || !clean) return false;
  const vp = loadContent().campaign.victoryPaths;
  const past = s.history.find((h) => h.year === s.year - 5) ?? s.history[0];
  const whole = fervor(s, f.id) >= vp.enduranceFervor && followers(s, f.id) >= vp.enduranceKeep * (past?.followers ?? 0);
  if (whole) f.endured = (f.endured ?? 0) + 1;
  return whole;
}

/** Influence settles toward this: the elite who belong, schools, tenets, and a visible presence; Heat pushes it back. */
export const INFLUENCE = { elite: 160, school: 4, tenet: 2, tenetCap: 10, presence: 10, pace: 0.1 };

/** Ruler favour and cultural influence move each year in proportion to what the faith is doing. */
export function favourInfluenceStep(ctx: Ctx) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  // A disciplined bloc is weighed as if it were larger (see cohesion in control.ts).
  const coh = cohesion(s, content, f);
  for (const realm of s.realms) {
    const { followers: fol, pop } = realmFollowersPop(s, realm, f.id);
    const share = fol / Math.max(1, pop);
    const bloc = share * coh;
    const heat = realm.heat[f.id] ?? 0;
    // Favour: a big, quiet, throne-friendly faith with envoys at court wins the ruler over.
    const envoys = activeMembers(s, f.id).filter((c) => c.role === 'envoy' && realmOfNode(s, nodeById(s, c.nodeId)).id === realm.id);
    const envoyPull = envoys.reduce((a, c) => a + (c.stats.cha + c.stats.cun - 16) / 4 + (c.cls === 'elite' || c.cls === 'wealthy' ? 2 : 0), 0);
    const before = realm.favour[f.id] ?? 0;
    // The church lobbies against a rival at court once it has a grudge, hardest while a courtship is under way.
    const grudge = realm.relations[f.id]?.churchGrudge ?? 0;
    const courting = (f.patronYears?.[realm.id] ?? 0) > 0;
    const dFav = (bloc * 100 - 8) * 0.25 + f.doctrine.state * 0.3 + envoyPull - Math.max(0, heat - 30) / 6 - (courting ? grudge / 8 : 0);
    realm.favour[f.id] = clamp(before + dFav, 0, favourCeiling(s, realm));
    if (before < 50 && realm.favour[f.id] >= 50) ctx.emit('favour', { level: 50 }, { realm: realm.id });
    // Courtship: a ruler adopts a faith only after staying won over for years, while the church fights it.
    const py = (f.patronYears ??= {});
    const won = realm.favour[f.id] >= 95 && bloc >= content.campaign.victoryPaths.patronageShare;
    const was = py[realm.id] ?? 0;
    py[realm.id] = won ? was + 1 : realm.favour[f.id] < 80 ? 0 : Math.max(0, was - 1);
    if (won && was === 0) ctx.emit('favour', { level: 95 }, { realm: realm.id });
    if (won) {
      const r = realm.relations[f.id];
      if (r) r.churchGrudge = clamp(r.churchGrudge + 3, 0, 100); // the church will not give up its throne quietly
    }
    // Influence: elite and merchant converts and schools carry tenets into law and custom.
    let rich = 0;
    let richMembers = 0;
    for (const r of s.regions)
      if (r.realmId === realm.id)
        for (const id of r.nodeIds) {
          const n = nodeById(s, id);
          const top = n.classMix[CLASSES.indexOf('wealthy')] + n.classMix[CLASSES.indexOf('elite')];
          rich += top * n.pop;
          richMembers += top * n.pop * nodeShare(n, f.id) * 1.3 * coh; // elites who join are vocal, and a disciplined elite votes as one
        }
    let schools = 0;
    for (const r of s.regions) if (r.realmId === realm.id) schools += regionEffects(s, content, r.id, f.id).influence;
    const ib = realm.influence[f.id] ?? 0;
    const tenets = Math.min(INFLUENCE.tenetCap, f.tenets.filter((t) => !t.optional).length * INFLUENCE.tenet);
    const target = clamp(
      (richMembers / Math.max(1, rich)) * INFLUENCE.elite + schools * INFLUENCE.school + (share > 0.05 ? INFLUENCE.presence + tenets : 0) - Math.max(0, heat - 60) / 3,
      0,
      120,
    );
    realm.influence[f.id] = clamp(ib + (target - ib) * INFLUENCE.pace, 0, 100);
    if (ib < 99.5 && realm.influence[f.id] >= 99.5) ctx.emit('influence', {}, { realm: realm.id });
  }
}

export interface PathProgress {
  path: VictoryPath;
  label: string;
  progress: number; // 0..1
  detail: string;
}

/** A region is held with a majority, or with a disciplined bloc of at least this share that runs it. */
export const HOLD = { majority: 0.5, blocFloor: 0.3 };
export function holdsRegion(share: number, coh: number): boolean {
  return share > HOLD.majority || (share >= HOLD.blocFloor && share * coh > HOLD.majority);
}

export function victoryProgress(s: GameState): PathProgress[] {
  const content = loadContent();
  const vp = content.campaign.victoryPaths;
  const f = playerFaith(s);
  const coh = cohesion(s, content, f);
  let majority = 0;
  for (const r of s.regions) {
    let fol = 0;
    let pop = 0;
    for (const id of r.nodeIds) {
      const n = nodeById(s, id);
      fol += nodeShare(n, f.id) * n.pop;
      pop += n.pop;
    }
    if (holdsRegion(fol / pop, coh)) majority++;
  }
  const needRegions = Math.ceil(vp.dominance * s.regions.length);
  const worldPop = s.nodes.reduce((a, n) => a + n.pop, 0);
  const worldShare = followers(s, f.id) / worldPop;
  const d = drift(f.doctrine, f.founding);
  // Patronage: half the way is winning the ruler over; the rest is keeping them won for the years required.
  const need = s.settings.patronageYears ?? 1;
  let bestRealm = '';
  let bestYears = 0;
  const bestPatron = Math.max(
    ...s.realms.map((r) => {
      const { followers: fol, pop } = realmFollowersPop(s, r, f.id);
      const years = f.patronYears?.[r.id] ?? 0;
      const p = years > 0 ? 0.5 + 0.5 * (years / need) : 0.5 * Math.min((r.favour[f.id] ?? 0) / 95, (fol / pop) * coh / vp.patronageShare, 1) * (favourCeiling(s, r) >= 95 ? 1 : 0.6);
      if (years > bestYears) ((bestYears = years), (bestRealm = r.name));
      return p;
    }),
  );
  const infl = s.realms.filter((r) => (r.influence[f.id] ?? 0) >= 99.5).length;
  const inflProgress = [...s.realms].map((r) => Math.min(1, (r.influence[f.id] ?? 0) / 99.5)).sort((a, b) => b - a).slice(0, vp.influenceRealms).reduce((a, b) => a + b, 0) / vp.influenceRealms;
  const endured = f.endured ?? 0;
  // State capture: grip on a court takes the first half; a believer on the throne holding it, the rest.
  const capNeed = captureYearsNeeded(s);
  let capBest = 0;
  let capDetail = `Hold a court (grip ${CAPTURE.seizeAt}+), put a believer on its throne, and keep it for ${capNeed} years`;
  for (const r of s.realms) {
    const g = f.capture?.[r.id] ?? 0;
    const held = f.heldYears?.[r.id] ?? 0;
    const ours = believerRules(s, f, r);
    const p = ours ? 0.5 + 0.5 * Math.min(1, held / capNeed) : 0.45 * Math.min(1, g / CAPTURE.seizeAt);
    if (p > capBest) {
      capBest = p;
      capDetail = ours ? `A believer rules ${r.name}; the court held for ${held} of ${capNeed} years` : `Grip on the court of ${r.name}: ${Math.round(g)} (${CAPTURE.seizeAt} to reach for the throne)`;
    }
  }
  return [
    { path: 'dominance', label: 'Dominance', progress: majority / needRegions, detail: `Holding ${majority} of ${needRegions} regions needed (a majority${coh > 1.05 ? `, or ${Math.round(HOLD.blocFloor * 100)}%+ as a disciplined bloc: cohesion ×${coh.toFixed(1)}` : ''})` },
    {
      path: 'patronage',
      label: 'Patronage',
      progress: bestPatron,
      detail: bestYears ? `The ruler of ${bestRealm} has stayed won over for ${bestYears} of ${need} years` : `Win a ruler's favour with ${Math.round(vp.patronageShare * 100)}% of the realm${coh > 1.05 ? ` (a disciplined bloc counts ×${coh.toFixed(1)})` : ''}, then keep it for ${need} years`,
    },
    {
      path: 'endurance',
      label: 'Endurance',
      progress: endured / s.settings.enduranceTarget,
      detail: `${endured} of ${s.settings.enduranceTarget} successions weathered whole (fervor ${vp.enduranceFervor}+, ${Math.round(vp.enduranceKeep * 100)}% of the faithful kept); ${f.successions} in all`,
    },
    { path: 'influence', label: 'Influence', progress: inflProgress, detail: `Tenets in the law of ${infl} of ${vp.influenceRealms} realms` },
    {
      path: 'fidelity',
      label: 'Fidelity',
      progress: d < vp.fidelityDrift ? worldShare / vp.fidelityShare : 0,
      detail: `${(worldShare * 100).toFixed(1)}% of the world (need ${vp.fidelityShare * 100}%), drift ${d.toFixed(0)}% (must stay under ${vp.fidelityDrift}%)`,
    },
    { path: 'capture', label: 'State capture', progress: capBest, detail: capDetail },
  ];
}

export function checkOutcome(s: GameState): Outcome | null {
  const f = playerFaith(s);
  if (followers(s, f.id) < 1) return { kind: 'crushed', reason: 'The last of the faithful are gone.' };
  const fv = fervor(s, f.id);
  s.counters.lowFervorYears = fv < LOSS.dissolvedFervor ? s.counters.lowFervorYears + 1 : 0;
  if (s.counters.lowFervorYears >= LOSS.dissolvedYears)
    return { kind: 'dissolved', reason: `Fervor stayed under ${LOSS.dissolvedFervor} for ${LOSS.dissolvedYears} years; the faith faded into folk custom.` };
  // Fractured: a breakaway descended from this faith is now larger.
  const mine = followers(s, f.id);
  const bigger = s.faiths.find((x) => x.parentId === f.id && followers(s, x.id) > mine);
  if (bigger) return { kind: 'fractured', reason: `${bigger.name} has grown larger than the faith it split from.` };
  const p = victoryProgress(s).find((x) => x.path === s.settings.victory)!;
  if (p.progress >= 1) {
    if (p.path === 'patronage') {
      const realm = s.realms.find((r) => (f.patronYears?.[r.id] ?? 0) >= s.settings.patronageYears);
      return { kind: 'patronage', reason: `${realm?.name ?? 'A realm'} adopts ${f.name} as its state religion.` };
    }
    if (p.path === 'capture') {
      const realm = s.realms.find((r) => (f.heldYears?.[r.id] ?? 0) >= captureYearsNeeded(s));
      const king = realm ? s.characters.find((c) => c.id === realm.rulerId) : undefined;
      return { kind: 'capture', reason: `${realm?.name ?? 'A realm'} is ours: ${king ? `${king.name} rules it` : 'a believer rules it'}, and the court answers to ${f.name}.` };
    }
    return { kind: p.path, reason: `${p.label}: ${p.detail}.` } as Outcome;
  }
  if (s.year - s.startYear >= s.settings.maxYears)
    return { kind: 'timeout', reason: `${s.settings.maxYears} years have passed and ${f.name} endures, its goal unmet.` };
  return null;
}



export interface Danger {
  label: string;
  level: 'safe' | 'watch' | 'danger';
  detail: string;
}

/** The ways the chronicle can end in defeat, with how close each one is now. */
export function dangers(s: GameState): Danger[] {
  const f = playerFaith(s);
  const mine = followers(s, f.id);
  const fv = fervor(s, f.id);
  const low = s.counters.lowFervorYears;
  const leader = charById(s, f.leaderId);
  const heirs = s.characters.filter((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId && c.rank >= 1).length;
  const bigger = s.faiths.filter((x) => x.parentId === f.id).sort((a, b) => followers(s, b.id) - followers(s, a.id))[0];
  const ratio = bigger ? followers(s, bigger.id) / Math.max(1, mine) : 0;
  return [
    {
      label: 'Crushed: every follower lost',
      level: mine < 50 ? 'danger' : mine < 300 ? 'watch' : 'safe',
      detail: `${Math.round(mine).toLocaleString()} followers now. At zero, the chronicle ends.`,
    },
    {
      label: 'Leaderless: no one left to lead',
      level: !leader || leader.status !== 'free' ? 'danger' : heirs === 0 ? 'watch' : 'safe',
      detail: heirs === 0 ? 'No free member of the circle could succeed the leader. If the leader is lost, the chronicle ends.' : `${heirs} possible successor${heirs === 1 ? '' : 's'}. If the leader is lost with none, the chronicle ends.`,
    },
    {
      label: 'Dissolved: the faith fades into custom',
      level: low >= LOSS.dissolvedYears - 3 ? 'danger' : low > 0 || fv < LOSS.dissolvedFervor + 10 ? 'watch' : 'safe',
      detail: `Average fervor ${Math.round(fv)}. Under ${LOSS.dissolvedFervor} for ${LOSS.dissolvedYears} years in a row ends it (${low} so far).`,
    },
    {
      label: 'Fractured: a breakaway outgrows us',
      level: ratio >= 1 ? 'danger' : ratio >= 0.6 ? 'watch' : 'safe',
      detail: bigger ? `${bigger.name} has ${Math.round(ratio * 100)}% of our followers. At more than 100%, we are the lesser church and the chronicle ends.` : 'No breakaway yet. If one grows larger than us, the chronicle ends.',
    },
    {
      label: 'Persecution: a court set against us',
      level: Math.max(0, ...s.realms.map((r) => r.wary?.[f.id] ?? 0)) >= 85 ? 'danger' : Math.max(0, ...s.realms.map((r) => r.wary?.[f.id] ?? 0)) >= 60 ? 'watch' : 'safe',
      detail: 'The larger and louder we grow, the more a court fears us, whatever we do. Past 35 it taxes us, past 60 it seizes our houses, past 85 it moves against our leaders. Ease it with the ruler\'s favour, envoys at court, lying low, or a believer on the throne.',
    },
    {
      label: 'Timeout: the years run out',
      level: s.settings.maxYears - (s.year - s.startYear) <= 15 ? 'watch' : 'safe',
      detail: `${Math.max(0, s.settings.maxYears - (s.year - s.startYear))} years remain to reach the aim.`,
    },
  ];
}
