// State capture: the faith takes a realm's state from within. Instead of winning
// the people (Dominance) or the ruler's favour (Patronage), it fills the court
// with its own: officials, envoys and, in the end, the one on the throne.
//
//  Grip on the court (0..100, per realm) settles toward a level set by how many
//  of the realm's elite belong, the envoys placed at court, and how disciplined
//  and secret the faith is. A faction at court can be found out: Heat, an arrested
//  envoy and half the grip lost.
//  Two roads to the throne: when a ruler dies, a strong grip can crown one of our
//  own; or the faith can try to seize the throne, a gamble that ends in a crown
//  or the scaffold. Then it must keep it: the church plots against a believing
//  ruler, and every other court takes alarm.
//  Victory: a believer rules a realm and the faith holds its court for N years.

import { arrest, martyr, realmFollowersPop } from './actors';
import { controlProfile } from './control';
import type { Ctx } from './ctx';
import { contest, statMod, type CheckResult } from './dice';
import { crown } from './generations';
import {
  CLASSES,
  activeMembers,
  charById,
  clamp,
  coinFlow,
  nodeById,
  nodeShare,
  playerFaith,
  realmOfNode,
  type Character,
  type Faith,
  type GameState,
  type Realm,
} from './state';
import type { Content } from './content';

export const CAPTURE = {
  /** Grip from the share of the realm's elite and wealthy who belong. */
  elite: 200,
  /** ...but believers in office only vote as a bloc so far: past this, grip needs organisation. */
  eliteCap: 20,
  /** Grip per envoy at court, before their wits: (cha + cun - 14) / 2 + this. */
  envoy: 4,
  envoyCap: 50,
  /** A believer on the throne holds the court by itself. */
  throne: 35,
  pace: 0.15,
  /** A faction is noticed once grip passes this. */
  noticeAt: 20,
  detectBase: 0.02,
  detectGrip: 0.08,
  /** Grip at which a dead ruler's heir may be one of ours, and the odds rise to certainty at 100. */
  heirAt: 50,
  seizeAt: 60,
  /** Grip a believing ruler needs for the years to count. */
  holdAt: 60,
  /** The church's plotting against a believing ruler. */
  plotBase: 0.03,
  plotGrudge: 0.15,
};

/** The faith's discipline and secrecy: how well its people at court keep their counsel. */
export function discipline(s: GameState, content: Content, f: Faith): { strength: number; secrecy: number } {
  const ctl = controlProfile(s, content, f);
  const secrecy = clamp(Math.max(0, f.doctrine.secrecy) / 10 * 0.6 + ctl.surveillance * 0.3, 0, 0.8);
  return { strength: 1 + Math.max(0, f.doctrine.secrecy) / 20 + ctl.total / 200 + Math.max(0, f.doctrine.state) / 40, secrecy };
}

export function envoysAt(s: GameState, f: Faith, realm: Realm): Character[] {
  return activeMembers(s, f.id).filter((c) => c.role === 'envoy' && c.status === 'free' && realmOfNode(s, nodeById(s, c.nodeId)).id === realm.id);
}

export function believerRules(s: GameState, f: Faith, realm: Realm): boolean {
  const r = charById(s, realm.rulerId);
  return !!r && r.status === 'free' && r.faithId === f.id;
}

/** Where grip on a realm's court is heading, and why. */
export function gripTarget(s: GameState, content: Content, f: Faith, realm: Realm) {
  let rich = 0;
  let richMembers = 0;
  for (const r of s.regions)
    if (r.realmId === realm.id)
      for (const id of r.nodeIds) {
        const n = nodeById(s, id);
        const top = n.classMix[CLASSES.indexOf('wealthy')] + n.classMix[CLASSES.indexOf('elite')];
        rich += top * n.pop;
        richMembers += top * n.pop * nodeShare(n, f.id);
      }
  const officials = Math.min(CAPTURE.eliteCap, (richMembers / Math.max(1, rich)) * CAPTURE.elite);
  const envoys = Math.min(
    CAPTURE.envoyCap,
    envoysAt(s, f, realm).reduce((a, c) => a + Math.max(0, (c.stats.cha + c.stats.cun - 14) / 2) + CAPTURE.envoy + (c.cls === 'elite' || c.cls === 'wealthy' ? 3 : 0), 0),
  );
  const d = discipline(s, content, f);
  const heat = realm.heat[f.id] ?? 0;
  const throne = believerRules(s, f, realm) ? CAPTURE.throne : 0;
  return { officials, envoys, strength: d.strength, throne, target: clamp((officials + envoys) * d.strength + throne - Math.max(0, heat - 50) / 2, 0, 100) };
}

export function captureYearsNeeded(s: GameState): number {
  return s.settings.captureYears ?? 3;
}

/** Grip moves each year; factions are found out; believing rulers are plotted against. */
export function captureStep(ctx: Ctx) {
  const { s, rng, content } = ctx;
  const f = playerFaith(s);
  const grip = (f.capture ??= {});
  const held = (f.heldYears ??= {});
  const d = discipline(s, content, f);
  for (const realm of s.realms) {
    const before = grip[realm.id] ?? 0;
    const { target } = gripTarget(s, content, f, realm);
    let g = before + (target - before) * CAPTURE.pace;
    const ours = believerRules(s, f, realm);
    // Only an organised faction, with envoys working the court, can be found out as one.
    const organised = envoysAt(s, f, realm).length > 0;
    if (before < 40 && g >= 40 && !ours && organised) ctx.emit('capture', { event: 'faction' }, { realm: realm.id });
    const rel = realm.relations[f.id];
    if (!ours && organised && g > CAPTURE.noticeAt) {
      // The court finds a faction in its midst.
      const ruler = charById(s, realm.rulerId);
      const sharp = ruler ? 1 + (statMod(ruler.stats.cun) + statMod(ruler.stats.int)) * 0.1 : 1;
      const p = (CAPTURE.detectBase + (g / 100) * CAPTURE.detectGrip) * (1 - d.secrecy) * sharp;
      if (rng.chance(p)) {
        g *= 0.5;
        realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 20, 0, 100);
        if (rel) {
          rel.trust = clamp(rel.trust - 15, -50, 60);
          rel.churchGrudge = clamp(rel.churchGrudge + 10, 0, 100);
        }
        const at = envoysAt(s, f, realm);
        const caught = at.length ? rng.pick(at) : undefined;
        if (caught) arrest(ctx, caught, realm, rng.int(2, 5));
        ctx.emit('capture', { event: 'exposed' }, { realm: realm.id, ...(caught ? { who: caught.id } : {}) });
      }
    }
    if (ours) {
      realm.favour[f.id] = 100;
      if (rel) rel.churchGrudge = clamp(rel.churchGrudge + 4, 0, 100);
      // The church plots to put its own on the throne.
      const grudge = rel?.churchGrudge ?? 0;
      const p = clamp((CAPTURE.plotBase + (grudge / 100) * CAPTURE.plotGrudge) * (1.2 - g / 100), 0, 0.3);
      if (rng.chance(p)) {
        const king = charById(s, realm.rulerId)!;
        king.status = 'departed';
        const heir = crown(ctx, realm, king, realm.churchId);
        g *= 0.4;
        realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 25, 0, 100);
        held[realm.id] = 0;
        ctx.emit('capture', { event: 'overthrown' }, { realm: realm.id, who: heir.id, prev: king.id });
      }
    }
    grip[realm.id] = clamp(g, 0, 100);
    const still = believerRules(s, f, realm);
    held[realm.id] = still && grip[realm.id] >= CAPTURE.holdAt ? (held[realm.id] ?? 0) + 1 : still ? Math.max(0, (held[realm.id] ?? 0) - 1) : 0;
  }
}

/** When a ruler dies: if the faith holds the court, the heir may be one of ours. */
export function capturedHeirFaith(ctx: Ctx, realm: Realm): string | null {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const g = f.capture?.[realm.id] ?? 0;
  if (g < CAPTURE.heirAt) return null;
  return rng.chance((g - CAPTURE.heirAt + 10) / (100 - CAPTURE.heirAt + 10)) ? f.id : null;
}

export function seizeCost(s: GameState, realmId: string): number {
  const realm = s.realms.find((r) => r.id === realmId)!;
  const { pop } = realmFollowersPop(s, realm, playerFaith(s).id);
  return Math.round(25 + pop / 4000);
}

/** Who would take the throne: the ablest of ours at court (envoys first). */
export function claimant(s: GameState, f: Faith, realm: Realm): Character | undefined {
  const here = activeMembers(s, f.id).filter((c) => c.status === 'free' && realmOfNode(s, nodeById(s, c.nodeId)).id === realm.id && c.id !== f.leaderId);
  const score = (c: Character) => c.stats.cha + c.stats.cun + (c.role === 'envoy' ? 6 : 0) + (c.cls === 'elite' ? 4 : c.cls === 'wealthy' ? 2 : 0);
  return here.sort((a, b) => score(b) - score(a))[0];
}

export function seizeError(s: GameState, realmId: string): string | null {
  const f = playerFaith(s);
  const realm = s.realms.find((r) => r.id === realmId);
  if (!realm) return 'No such realm.';
  if (believerRules(s, f, realm)) return 'One of ours already rules there.';
  if ((f.capture?.[realmId] ?? 0) < CAPTURE.seizeAt) return `Our grip on the court must be at least ${CAPTURE.seizeAt}.`;
  if (!claimant(s, f, realm)) return 'We have no one at court to put on the throne.';
  if (s.coin < seizeCost(s, realmId)) return `Bribes and blades cost ${seizeCost(s, realmId)} coin.`;
  return null;
}

/** Seize the throne: our claimant against the ruler and their guard. */
export function seize(ctx: Ctx, realmId: string): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const realm = s.realms.find((r) => r.id === realmId)!;
  const who = claimant(s, f, realm)!;
  const ruler = charById(s, realm.rulerId);
  const g = f.capture![realmId];
  const cost = seizeCost(s, realmId);
  coinFlow(s, 'court', -cost);
  const trust = realm.relations[f.id]?.trust ?? 0;
  const r = contest(
    rng,
    statMod(who.stats.cun) + statMod(who.stats.cha) + Math.floor((g - 50) / 10),
    (ruler ? statMod(ruler.stats.res) + statMod(ruler.stats.cun) : 0) + 3 - Math.floor(trust / 20),
  );
  const rel = realm.relations[f.id];
  if (r.band === 'success' || r.band === 'triumph') {
    if (ruler) ruler.status = 'departed';
    const king = crown(ctx, realm, ruler ?? who, f.id, who);
    king.role = null;
    f.capture![realmId] = Math.max(g, 70);
    if (rel) rel.churchGrudge = clamp(rel.churchGrudge + 25, 0, 100);
    // Every other court takes alarm.
    for (const other of s.realms) if (other !== realm) other.heat[f.id] = clamp((other.heat[f.id] ?? 0) + 10, 0, 100);
    ctx.emit('capture', { event: 'seized', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, cost }, { realm: realm.id, who: king.id, ...(ruler ? { prev: ruler.id } : {}) });
  } else {
    f.capture![realmId] = 0;
    realm.heat[f.id] = clamp((realm.heat[f.id] ?? 0) + 30, 0, 100);
    if (rel) {
      rel.churchGrudge = clamp(rel.churchGrudge + 30, 0, 100);
      rel.trust = -50;
    }
    for (const e of envoysAt(s, f, realm)) if (e !== who) arrest(ctx, e, realm, rng.int(3, 8));
    ctx.emit('capture', { event: 'failed', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, cost }, { realm: realm.id, who: who.id, ...(ruler ? { by: ruler.id } : {}) });
    martyr(ctx, who);
  }
  return r;
}

/** Ledger rows: grip, the road to the throne, and years held, per realm. */
export function captureRows(s: GameState, content: Content) {
  const f = playerFaith(s);
  return s.realms.map((realm) => {
    const t = gripTarget(s, content, f, realm);
    return {
      realm,
      grip: f.capture?.[realm.id] ?? 0,
      target: t.target,
      officials: t.officials,
      envoys: envoysAt(s, f, realm).length,
      ours: believerRules(s, f, realm),
      held: f.heldYears?.[realm.id] ?? 0,
    };
  });
}
