// Victory paths and losses. The player picks one path at the start; only that
// path wins, but progress on all five is tracked and shown.
//  Dominance: majority in 60% of regions.
//  Patronage: a ruler adopts the faith as state religion (favour 100 with enough followers).
//  Endurance: survive N successions of leadership.
//  Influence: tenets enter law or custom in 3 realms, even as a minority.
//  Fidelity: reach 25% of the world while drift stays under 30%.

import type { Ctx } from './ctx';
import { realmFollowersPop } from './actors';
import { regionEffects } from './institutions';
import {
  CLASSES,
  activeMembers,
  clamp,
  drift,
  fervor,
  followers,
  nodeById,
  nodeShare,
  playerFaith,
  realmOfNode,
  type GameState,
  type Outcome,
  type VictoryPath,
} from './state';
import { loadContent } from './content';

export const LOSS = { dissolvedYears: 8, dissolvedFervor: 20 };

/** Ruler favour and cultural influence move each year in proportion to what the faith is doing. */
export function favourInfluenceStep(ctx: Ctx) {
  const { s, content } = ctx;
  const f = playerFaith(s);
  for (const realm of s.realms) {
    const { followers: fol, pop } = realmFollowersPop(s, realm, f.id);
    const share = fol / Math.max(1, pop);
    const heat = realm.heat[f.id] ?? 0;
    // Favour: a big, quiet, throne-friendly faith with envoys at court wins the ruler over.
    const envoys = activeMembers(s, f.id).filter((c) => c.role === 'envoy' && realmOfNode(s, nodeById(s, c.nodeId)).id === realm.id);
    const envoyPull = envoys.reduce((a, c) => a + (c.stats.cha + c.stats.cun - 16) / 4 + (c.cls === 'elite' || c.cls === 'wealthy' ? 2 : 0), 0);
    const before = realm.favour[f.id] ?? 0;
    const dFav = (share * 100 - 8) * 0.25 + f.doctrine.state * 0.3 + envoyPull - Math.max(0, heat - 30) / 6;
    realm.favour[f.id] = clamp(before + dFav, 0, 100);
    if (before < 50 && realm.favour[f.id] >= 50) ctx.emit('favour', { level: 50 }, { realm: realm.id });
    // Influence: elite and merchant converts and schools carry tenets into law and custom.
    let rich = 0;
    let richMembers = 0;
    for (const r of s.regions)
      if (r.realmId === realm.id)
        for (const id of r.nodeIds) {
          const n = nodeById(s, id);
          const top = n.classMix[CLASSES.indexOf('wealthy')] + n.classMix[CLASSES.indexOf('elite')];
          rich += top * n.pop;
          richMembers += top * n.pop * nodeShare(n, f.id) * 1.3; // elites who join are vocal
        }
    let schools = 0;
    for (const r of s.regions) if (r.realmId === realm.id) schools += regionEffects(s, content, r.id, f.id).influence;
    const ib = realm.influence[f.id] ?? 0;
    const dInf = (richMembers / Math.max(1, rich)) * 60 + schools + (share > 0.05 ? 1 : 0) - (ib > 0 && share < 0.01 ? 2 : 0);
    realm.influence[f.id] = clamp(ib + dInf, 0, 100);
    if (ib < 100 && realm.influence[f.id] >= 100) ctx.emit('influence', {}, { realm: realm.id });
  }
}

export interface PathProgress {
  path: VictoryPath;
  label: string;
  progress: number; // 0..1
  detail: string;
}

export function victoryProgress(s: GameState): PathProgress[] {
  const vp = loadContent().campaign.victoryPaths;
  const f = playerFaith(s);
  let majority = 0;
  for (const r of s.regions) {
    let fol = 0;
    let pop = 0;
    for (const id of r.nodeIds) {
      const n = nodeById(s, id);
      fol += nodeShare(n, f.id) * n.pop;
      pop += n.pop;
    }
    if (fol / pop > 0.5) majority++;
  }
  const needRegions = Math.ceil(vp.dominance * s.regions.length);
  const worldPop = s.nodes.reduce((a, n) => a + n.pop, 0);
  const worldShare = followers(s, f.id) / worldPop;
  const d = drift(f.doctrine, f.founding);
  const bestPatron = Math.max(
    ...s.realms.map((r) => {
      const { followers: fol, pop } = realmFollowersPop(s, r, f.id);
      return Math.min((r.favour[f.id] ?? 0) / 100, fol / pop / vp.patronageShare);
    }),
  );
  const infl = s.realms.filter((r) => (r.influence[f.id] ?? 0) >= 100).length;
  const inflProgress = [...s.realms].map((r) => (r.influence[f.id] ?? 0) / 100).sort((a, b) => b - a).slice(0, vp.influenceRealms).reduce((a, b) => a + b, 0) / vp.influenceRealms;
  return [
    { path: 'dominance', label: 'Dominance', progress: majority / needRegions, detail: `Majority in ${majority} of ${needRegions} regions needed` },
    { path: 'patronage', label: 'Patronage', progress: bestPatron, detail: `Best realm: favour and ${Math.round(vp.patronageShare * 100)}% of its people` },
    { path: 'endurance', label: 'Endurance', progress: f.successions / s.settings.enduranceTarget, detail: `${f.successions} of ${s.settings.enduranceTarget} successions survived` },
    { path: 'influence', label: 'Influence', progress: inflProgress, detail: `Tenets in the law of ${infl} of ${vp.influenceRealms} realms` },
    {
      path: 'fidelity',
      label: 'Fidelity',
      progress: d < vp.fidelityDrift ? worldShare / vp.fidelityShare : 0,
      detail: `${(worldShare * 100).toFixed(1)}% of the world (need ${vp.fidelityShare * 100}%), drift ${d.toFixed(0)}% (must stay under ${vp.fidelityDrift}%)`,
    },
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
      const realm = s.realms.find((r) => (r.favour[f.id] ?? 0) >= 100)!;
      return { kind: 'patronage', reason: `${realm?.name ?? 'A realm'} adopts ${f.name} as its state religion.` };
    }
    return { kind: p.path, reason: `${p.label}: ${p.detail}.` } as Outcome;
  }
  if (s.year - s.startYear >= s.settings.maxYears)
    return { kind: 'timeout', reason: `${s.settings.maxYears} years have passed and ${f.name} endures, its goal unmet.` };
  return null;
}


