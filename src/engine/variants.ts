// Regional variants (design doc: syncretism). In each region the faith is
// practised a little differently: local members pull the teaching toward what
// they want, and it absorbs the customs and saints of the local church. Far
// from the leader's seat, and with little to hold it, the local version drifts
// from the faith's doctrine until it is a variant ("the Hollin Waking").
//
// A variant is good for local growth (the teaching fits the place) but builds
// tension. Past a threshold, warning signs appear (a local synod, its own
// titles); if tension keeps building and a charismatic local member is there to
// lead, the region breaks away as its own faith.
//
// The leadership can send a visitor to bring a region back into line (costly,
// resented locally) or recognise the variant (tension eases, but each
// recognised variant loosens the centre's hold on the creed).
//
// Small, tightly held faiths have few regions and strong hold, so few
// variants. Sprawling faiths fragment: this is their brake.

import { KIN, addGrievance, disposition, grievanceStep, startingHostility } from './kin';
import { bandScale, check, statMod, type CheckResult } from './dice';
import type { Content } from './content';
import type { Ctx } from './ctx';
import { holdingPower, memberWish } from './doctrine';
import { breakaway } from './schism';
import {
  AXES,
  activeMembers,
  charById,
  clamp,
  coinFlow,
  drift,
  followers,
  nodeById,
  playerFaith,
  regionById,
  regionFollowers,
  type Axis,
  type Doctrine,
  type Faith,
  type GameState,
} from './state';

export const VARIANTS = {
  /** Yearly approach of the local version toward its target, before hold and distance. */
  rate: 0.08,
  /** How much the local target leans toward the local church's teaching (syncretism). */
  syncretism: 0.3,
  /** Gap (drift %) between local and faith doctrine at which a region counts as a variant. */
  variantAt: 12,
  /** Tension gained per year per point of gap above variantAt, at full weight. */
  tensionRate: 0.8,
  warnAt: 60,
  splitAt: 100,
  /** Recognised variants build tension at this fraction of the usual rate. */
  recognisedTension: 0.5,
  /** Yearly pull of a recognised variant on the whole faith's doctrine, scaled by its share of the faithful. */
  recognisedPull: 0.08,
  /** Each recognised variant takes this much from the hold on the creed (up to 3). */
  recognisedHold: 0.04,
  /** Minimum followers in a region before its local version matters. */
  minFollowers: 200,
};

/** The faith's teaching as practised in a region. */
export function localDoctrine(f: Faith, regionId: string): Doctrine {
  const off = f.local?.[regionId];
  if (!off) return f.doctrine;
  const d = { ...f.doctrine };
  for (const ax of AXES) d[ax] = clamp(d[ax] + (off[ax] ?? 0), -10, 10);
  return d;
}

/** Gap between the local version and the faith's doctrine, as drift %. */
export function variantGap(f: Faith, regionId: string): number {
  return f.local?.[regionId] ? drift(localDoctrine(f, regionId), f.doctrine) : 0;
}

export function variantName(s: GameState, f: Faith, regionId: string): string {
  return `the ${regionById(s, regionId).name} ${f.name.replace(/^the /i, '')}`;
}

/** Trade-route hops from the leader's region (the seat), capped at 4. */
function hopsFromSeat(s: GameState, f: Faith): Map<string, number> {
  const leader = charById(s, f.leaderId);
  const start = leader?.regionId ?? s.regions[0].id;
  const dist = new Map<string, number>([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const r = queue.shift()!;
    for (const t of regionById(s, r).trade)
      if (!dist.has(t)) {
        dist.set(t, dist.get(r)! + 1);
        queue.push(t);
      }
  }
  for (const r of s.regions) if (!dist.has(r.id)) dist.set(r.id, 4);
  return dist;
}

/** What keeps a region close to the centre: the creed's hold, nearness to the seat, members on the ground. */
export function regionalHold(s: GameState, content: Content, f: Faith, regionId: string, hops?: number): number {
  const base = holdingPower(s, content, f).total; // already lowered by recognised variants
  const h = hops ?? hopsFromSeat(s, f).get(regionId) ?? 4;
  const near = h === 0 ? 0.5 : h === 1 ? 0.2 : 0;
  // Named members working in the region (preachers, theologians) keep it in touch.
  const workers = activeMembers(s, f.id).filter((c) => c.regionId === regionId && (c.role === 'preacher' || c.role === 'theologian' || c.rank >= 2)).length;
  return clamp(base + near + Math.min(0.2, workers * 0.07), 0, 0.9);
}

/** Yearly: local versions drift; variants form; tension builds; regions may break away. */
export function variantsStep(ctx: Ctx) {
  const { s, content, rng } = ctx;
  const f = playerFaith(s);
  if (followers(s, f.id) < 1) return;
  const local = (f.local ??= {});
  const tension = (f.variantTension ??= {});
  const noted = (f.variantNoted ??= {});
  grievanceStep(s, f, VARIANTS.warnAt);
  const hops = hopsFromSeat(s, f);
  const total = followers(s, f.id);
  for (const region of s.regions) {
    const fol = regionFollowers(s, region.id, f.id);
    if (fol < VARIANTS.minFollowers) {
      // Where the faith is gone, its local version fades.
      delete local[region.id];
      tension[region.id] = 0;
      continue;
    }
    const wish = memberWish(s, content, f, region.id);
    const church = s.faiths.find((x) => x.id === s.realms.find((r) => r.id === region.realmId)!.churchId)!;
    const hold = regionalHold(s, content, f, region.id, hops.get(region.id));
    const distance = 0.5 + 0.25 * Math.min(4, hops.get(region.id) ?? 4);
    const off = (local[region.id] ??= {});
    for (const ax of AXES) {
      const target = (1 - VARIANTS.syncretism) * wish.target[ax] + VARIANTS.syncretism * church.doctrine[ax];
      const cur = f.doctrine[ax] + (off[ax] ?? 0);
      const k = VARIANTS.rate * distance * (1 - hold) ** 2 * Math.min(1.5, 0.4 + wish.strength[ax] * 3);
      off[ax] = clamp((off[ax] ?? 0) + (target - cur) * k, -10, 10);
    }
    // Tension: a gap that matters, weighted by how much of the faith lives here.
    const gap = variantGap(f, region.id);
    const weight = Math.min(1, (fol / Math.max(1, total)) * 4);
    const recognised = f.recognised?.includes(region.id);
    // A recognised branch pulls the whole faith its way: the centre bends to its federation.
    if (recognised) {
      const k = VARIANTS.recognisedPull * (fol / Math.max(1, total));
      for (const ax of AXES) {
        const shift = (off[ax] ?? 0) * k;
        f.doctrine[ax] = clamp(f.doctrine[ax] + shift, -10, 10);
        off[ax] = (off[ax] ?? 0) - shift;
      }
    }
    const before = tension[region.id] ?? 0;
    const gain = Math.max(0, gap - VARIANTS.variantAt) * VARIANTS.tensionRate * weight * (recognised ? VARIANTS.recognisedTension : 1);
    tension[region.id] = clamp(gap < VARIANTS.variantAt ? before - 4 : before + gain - 1, 0, 120);
    const t = tension[region.id];
    // Chronicle: a variant is named; warning signs appear.
    const was = noted[region.id] ?? 0;
    const level = t >= VARIANTS.warnAt ? 2 : gap >= VARIANTS.variantAt ? 1 : 0;
    if (level > was) {
      const biggest = AXES.slice().sort((a, b) => Math.abs(off[b] ?? 0) - Math.abs(off[a] ?? 0))[0];
      ctx.emit('variant', { event: level === 2 ? 'warning' : 'formed', name: variantName(s, f, region.id), shift: content.drift[biggest][(off[biggest] ?? 0) > 0 ? 'up' : 'down'] }, { region: region.id });
    }
    noted[region.id] = level > was ? level : gap < VARIANTS.variantAt - 3 && t < 30 ? level : was;
    // The split: tension past the line and someone local to lead it.
    if (t >= VARIANTS.splitAt) {
      const leaderC = activeMembers(s, f.id)
        .filter((c) => c.regionId === region.id && c.id !== f.leaderId && c.id !== f.heirId && c.stats.cha >= 11)
        .sort((a, b) => b.stats.cha + b.rank * 2 - (a.stats.cha + a.rank * 2))[0];
      if (leaderC && rng.chance(0.35)) {
        const name = variantName(s, f, region.id);
        const doctrine = localDoctrine(f, region.id);
        const hostility = startingHostility(f, 'variant', region.id, leaderC.dark.ruth, !!recognised);
        tension[region.id] = 0;
        delete local[region.id];
        f.recognised = (f.recognised ?? []).filter((r) => r !== region.id);
        noted[region.id] = 0;
        const kin = breakaway(ctx, leaderC, f, clamp(0.45 + statMod(leaderC.stats.cha) * 0.04, 0.3, 0.7), 'variant', { doctrine, regionWide: true, name: name.replace(/^the /, 'The ').replace(/^The /, 'the '), hostility });
        delete f.grievance?.[region.id];
        ctx.emit('variant', { event: `split-${disposition(kin)}`, name: kin.name }, { region: region.id, rival: kin.id, who: leaderC.id });
        return; // one split a year
      }
    }
  }
}

// ---------------------------------------------------------------- leadership acts

export function visitCost(s: GameState, regionId: string): number {
  return Math.round(10 + regionFollowers(s, regionId, s.playerFaithId) / 1500);
}

/** Send a visitor to bring a region's practice back into line. */
export function unify(ctx: Ctx, regionId: string): CheckResult {
  const { s, rng } = ctx;
  const f = playerFaith(s);
  const cost = visitCost(s, regionId);
  coinFlow(s, 'visits', -cost);
  // The best theologian or preacher goes; failing that, the leader.
  const envoy =
    activeMembers(s, f.id)
      .filter((c) => c.role === 'theologian' || c.role === 'preacher')
      .sort((a, b) => b.stats.int + b.stats.cha - (a.stats.int + a.stats.cha))[0] ?? charById(s, f.leaderId);
  const gap = variantGap(f, regionId);
  const r = check(rng, envoy ? Math.floor((statMod(envoy.stats.int) + statMod(envoy.stats.cha)) / 2) + 1 : -2, 10 + Math.floor(gap / 4));
  const k = Math.max(0.25, bandScale(r.band));
  const off = f.local?.[regionId];
  if (off) for (const ax of AXES) off[ax] = (off[ax] ?? 0) * (1 - 0.5 * k);
  const tension = (f.variantTension ??= {});
  tension[regionId] = clamp((tension[regionId] ?? 0) - 45 * k, 0, 120);
  // Locals resent being corrected, and remember it.
  addGrievance(f, regionId, r.band === 'failure' ? KIN.visitFailed : KIN.visit);
  for (const id of regionById(s, regionId).nodeIds) {
    const n = nodeById(s, id);
    if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] - (r.band === 'failure' ? 6 : 3), 0, 100);
  }
  ctx.emit('action', { action: 'unify', band: r.band, roll: r.roll, total: r.total, dc: r.difficulty, cost, name: variantName(s, f, regionId) }, { region: regionId, ...(envoy ? { who: envoy.id } : {}) });
  return r;
}

/** Recognise a region's variant as a legitimate way of keeping the faith. */
export function recognise(ctx: Ctx, regionId: string) {
  const { s } = ctx;
  const f = playerFaith(s);
  f.recognised = [...new Set([...(f.recognised ?? []), regionId])];
  const tension = (f.variantTension ??= {});
  tension[regionId] = clamp((tension[regionId] ?? 0) - 50, 0, 120);
  for (const id of regionById(s, regionId).nodeIds) {
    const n = nodeById(s, id);
    if (n.fervor[f.id]) n.fervor[f.id] = clamp(n.fervor[f.id] + 5, 0, 100);
  }
  // Purists elsewhere see the centre giving way.
  for (const c of activeMembers(s, f.id))
    if (c.regionId !== regionId && c.stats.dev >= 13 && c.id !== f.leaderId) c.loyalty.gratitude -= 3;
  ctx.emit('action', { action: 'recognise', band: 'success', name: variantName(s, f, regionId) }, { region: regionId });
}

/** For the Ledger: each region where the faith has a local version worth showing. */
export function variantRows(s: GameState, content: Content, f: Faith): { regionId: string; name: string; gap: number; tension: number; recognised: boolean; shift: string; fol: number }[] {
  const rows = [];
  for (const r of s.regions) {
    const fol = regionFollowers(s, r.id, f.id);
    if (fol < VARIANTS.minFollowers || !f.local?.[r.id]) continue;
    const off = f.local[r.id];
    const ax = AXES.slice().sort((a, b) => Math.abs(off[b] ?? 0) - Math.abs(off[a] ?? 0))[0] as Axis;
    rows.push({
      regionId: r.id,
      name: variantName(s, f, r.id),
      gap: variantGap(f, r.id),
      tension: f.variantTension?.[r.id] ?? 0,
      recognised: !!f.recognised?.includes(r.id),
      shift: Math.abs(off[ax] ?? 0) >= 1 ? content.drift[ax][(off[ax] ?? 0) > 0 ? 'up' : 'down'] : '',
      fol,
    });
  }
  return rows.sort((a, b) => b.gap - a.gap);
}
