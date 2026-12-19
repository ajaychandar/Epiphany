// Headless runner: play N seeded games with the autoplayer and report
// balance and emergence statistics.
//
//   npm run headless -- --runs 1000 --years 40
//   npm run headless -- --runs 1 --seed abc --verbose     (one run, full log)

import { autoplay } from '../src/ai/autoplayer';
import { newGame, playYear } from '../src/engine/loop';
import { charById, drift, followers, playerFaith, PERSONAS, type GameState, type SimEvent } from '../src/engine/state';
import { renderEvent } from '../src/text/templates';

function arg(name: string, dflt: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const RUNS = Number(arg('runs', '1000'));
const YEARS = Number(arg('years', '40'));
const SEED = arg('seed', 'epiphany');
const VERBOSE = process.argv.includes('--verbose');

interface RunReport {
  seed: string;
  endYear: number;
  outcome: string;
  outcomeReason: string;
  followersByYear: number[];
  heat70Year: number | null;
  heat90Year: number | null;
  betrayals: { year: number; kind: string; who: string; whoName: string; opening: string }[];
  firstHeresy: { year: number; who: string; cause: string } | null;
  successions: number;
  martyrs: number;
  arrests: number;
  drift: number;
  dominantPersona: string;
  dominantRegion: string;
  finalFollowers: number;
  peakFollowers: number;
}

function causeOf(s: GameState, ev: SimEvent): string {
  const c = charById(s, ev.refs?.who);
  if (!c) return String(ev.data.opening);
  const reasons: string[] = [`opening: ${ev.data.opening}`];
  const g = c.memory.filter((m) => ['grudge', 'slighted', 'betrayed', 'persecuted'].includes(m.kind));
  if (g.length) reasons.push(`grievances: ${[...new Set(g.map((m) => m.kind))].join('/')}`);
  if (c.loyalty.offers > 3) reasons.push('outside offer');
  if (c.motives.includes('power')) reasons.push('power motive');
  return reasons.join(', ');
}

function runOne(seed: string): RunReport {
  const s = newGame({ seed });
  const fid = s.playerFaithId;
  const followersByYear = [Math.round(followers(s, fid))];
  let heat70Year: number | null = null;
  let heat90Year: number | null = null;
  const betrayals: RunReport['betrayals'] = [];
  let firstHeresy: RunReport['firstHeresy'] = null;
  let martyrs = 0;
  let arrests = 0;
  const boldness = (Number.parseInt(seed.replace(/\D/g, '') || '0', 10) % 5) / 4; // vary play style across seeds
  for (let y = 0; y < YEARS && !s.outcome; y++) {
    const events = playYear(s, autoplay(s, { boldness }));
    const h = s.history.at(-1)!;
    followersByYear.push(h.followers);
    if (heat70Year === null && h.maxHeat >= 70) heat70Year = y + 1;
    if (heat90Year === null && h.maxHeat >= 90) heat90Year = y + 1;
    for (const ev of events) {
      if (VERBOSE) console.log(`  Y${ev.year} ${renderEvent(s, ev).replace(/\[\[[^|]*\|([^\]]*)\]\]/g, '$1')}`);
      if (ev.kind === 'betrayal') {
        const c = charById(s, ev.refs?.who);
        betrayals.push({ year: ev.year, kind: String(ev.data.kind), who: c?.id ?? '?', whoName: c?.name ?? 'unknown', opening: String(ev.data.opening) });
        if (ev.data.kind === 'heresy' && !firstHeresy) firstHeresy = { year: ev.year, who: c?.name ?? '?', cause: causeOf(s, ev) };
      }
      if (ev.kind === 'martyr') martyrs++;
      if (ev.kind === 'arrest') arrests++;
    }
  }
  const f = playerFaith(s);
  // Dominant persona and region among members.
  const byPersona = PERSONAS.map(() => 0);
  const byRegion: Record<string, number> = {};
  for (const n of s.nodes) {
    const m = n.members[fid] ?? [];
    m.forEach((x, i) => (byPersona[i] += x * n.personaMix[i] * n.pop));
    byRegion[n.regionId] = (byRegion[n.regionId] ?? 0) + m.reduce((a, x, i) => a + x * n.personaMix[i] * n.pop, 0);
  }
  const dominantPersona = PERSONAS[byPersona.indexOf(Math.max(...byPersona))];
  const dominantRegion = Object.entries(byRegion).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '-';
  return {
    seed,
    endYear: s.year,
    outcome: s.outcome?.kind ?? 'timeout',
    outcomeReason: s.outcome?.reason ?? `Still standing after ${YEARS} years.`,
    followersByYear,
    heat70Year,
    heat90Year,
    betrayals,
    firstHeresy,
    successions: f.successions,
    martyrs,
    arrests,
    drift: drift(f.doctrine, f.founding),
    dominantPersona,
    dominantRegion,
    finalFollowers: followersByYear.at(-1)!,
    peakFollowers: Math.max(...followersByYear),
  };
}

// ---------------------------------------------------------------- aggregate
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const quant = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
};
function tally<T extends string>(xs: T[]): [T, number][] {
  const m = new Map<T, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
const bucket = (n: number) => (n < 100 ? '<100' : n < 1000 ? '<1k' : n < 5000 ? '<5k' : n < 20000 ? '<20k' : n < 60000 ? '<60k' : '60k+');

const t0 = Date.now();
const reports: RunReport[] = [];
for (let i = 0; i < RUNS; i++) reports.push(runOne(RUNS === 1 ? SEED : `${SEED}-${i}`));
const ms = Date.now() - t0;

console.log(`\nEpiphany headless: ${RUNS} runs x up to ${YEARS} years  (${ms} ms, ${(ms / RUNS).toFixed(1)} ms/run)\n`);

console.log('Followers by year (mean / median / p10-p90, alive runs carry last value)');
for (let y = 0; y <= YEARS; y += 5) {
  const xs = reports.map((r) => r.followersByYear[Math.min(y, r.followersByYear.length - 1)]);
  console.log(`  year ${String(y).padStart(2)}: ${Math.round(mean(xs)).toString().padStart(7)} / ${String(quant(xs, 0.5)).padStart(7)} / ${quant(xs, 0.1)}-${quant(xs, 0.9)}`);
}

const h70 = reports.filter((r) => r.heat70Year !== null);
const h90 = reports.filter((r) => r.heat90Year !== null);
console.log(`\nHeat hit 70 in ${pct(h70.length / RUNS)} of runs (median year ${quant(h70.map((r) => r.heat70Year!), 0.5)}); hit 90 in ${pct(h90.length / RUNS)}`);
console.log(`Arrests per run: ${mean(reports.map((r) => r.arrests)).toFixed(1)}   martyrs per run: ${mean(reports.map((r) => r.martyrs)).toFixed(2)}`);

const allB = reports.flatMap((r) => r.betrayals);
console.log(`\nBetrayals per run: ${mean(reports.map((r) => r.betrayals.length)).toFixed(2)}  (runs with none: ${pct(reports.filter((r) => !r.betrayals.length).length / RUNS)})`);
console.log('  by type:    ' + tally(allB.map((b) => b.kind)).map(([k, n]) => `${k} ${n}`).join(', '));
console.log('  by opening: ' + tally(allB.map((b) => b.opening)).map(([k, n]) => `${k} ${n}`).join(', '));
console.log('  by whom:    ' + tally(allB.map((b) => (b.who === '?' ? '(unknown embezzler)' : /^c\d/.test(b.who) ? '(generated convert)' : b.whoName))).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(', '));
console.log(`  median year of first betrayal: ${quant(reports.filter((r) => r.betrayals.length).map((r) => r.betrayals[0].year), 0.5)}`);

const her = reports.filter((r) => r.firstHeresy);
console.log(`\nFirst heresy (proto-schism) in ${pct(her.length / RUNS)} of runs, median year ${quant(her.map((r) => r.firstHeresy!.year), 0.5)}`);
for (const r of her.slice(0, 3)) console.log(`  e.g. ${r.seed}: year ${r.firstHeresy!.year}, ${r.firstHeresy!.who} (${r.firstHeresy!.cause})`);

console.log('\nDominant persona among members: ' + tally(reports.map((r) => r.dominantPersona)).map(([k, n]) => `${k} ${pct(n / RUNS)}`).join(', '));
console.log('Dominant region:                ' + tally(reports.map((r) => r.dominantRegion)).map(([k, n]) => `${k} ${pct(n / RUNS)}`).join(', '));
console.log(`Doctrine drift: mean ${mean(reports.map((r) => r.drift)).toFixed(1)}%  (doctrine morphing not built yet)`);
console.log(`Successions per run: ${mean(reports.map((r) => r.successions)).toFixed(2)}`);

console.log('\nHow games ended: ' + tally(reports.map((r) => r.outcome)).map(([k, n]) => `${k} ${pct(n / RUNS)}`).join(', '));
const died = reports.filter((r) => r.outcome === 'crushed' || r.outcome === 'dissolved');
console.log(`Faith died in ${pct(died.length / RUNS)} of runs` + (died.length ? `, median year ${quant(died.map((r) => r.endYear), 0.5)}` : ''));

// ---------------------------------------------------------------- emergence check
// A story signature: how it ended, size class, whether/when betrayal and heresy came, where it was strong.
const sig = (r: RunReport) =>
  [r.outcome, bucket(r.peakFollowers), r.betrayals.length ? `b${Math.min(3, r.betrayals.length)}:${r.betrayals[0].kind}` : 'loyal', r.firstHeresy ? 'heresy' : '-', r.heat90Year ? 'purged' : r.heat70Year ? 'crackdown' : 'quiet', r.dominantRegion].join('|');
const sigs = tally(reports.map(sig));
const top = sigs[0];
console.log(`\nStory signatures: ${sigs.length} distinct across ${RUNS} runs; most common covers ${pct(top[1] / RUNS)}:\n  ${top[0]}`);
const finals = reports.map((r) => r.peakFollowers);
const cv = Math.sqrt(mean(finals.map((x) => (x - mean(finals)) ** 2))) / Math.max(1, mean(finals));
console.log(`Peak followers coefficient of variation: ${cv.toFixed(2)}`);
// Traceability: do causes predict outcomes? Compare runs with/without early betrayal, high vs low heat.
const early = reports.filter((r) => r.betrayals.some((b) => b.year <= 15));
const notEarly = reports.filter((r) => !r.betrayals.some((b) => b.year <= 15));
console.log(`Traceability: mean peak followers with an early betrayal ${Math.round(mean(early.map((r) => r.peakFollowers)))} vs without ${Math.round(mean(notEarly.map((r) => r.peakFollowers)))}`);
const flags: string[] = [];
if (RUNS >= 50) {
  if (top[1] / RUNS > 0.3) flags.push('TOO DETERMINISTIC: one story signature covers over 30% of runs.');
  if (sigs.length > RUNS * 0.9) flags.push('POSSIBLE NOISE: nearly every run has a unique signature; check that causes are traceable.');
  if (cv < 0.15) flags.push('LOW SPREAD: peak followers barely vary between seeds.');
}
console.log(flags.length ? '\n' + flags.map((f) => 'FLAG ' + f).join('\n') : '\nNo emergence flags.');

if (RUNS === 1) {
  const r = reports[0];
  console.log(`\nRun ${r.seed}: ${r.outcome} in year ${r.endYear}. ${r.outcomeReason}`);
}
