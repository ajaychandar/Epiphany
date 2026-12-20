// Headless runner: play N seeded games with the autoplayer and report
// balance and emergence statistics.
//
//   npm run headless -- --runs 1000 --years 40
//   npm run headless -- --runs 1 --seed abc --verbose     (one run, full log)

import { autoplay, type ControlStyle } from '../src/ai/autoplayer';
import { controlProfile } from '../src/engine/control';
import { loadContent } from '../src/engine/content';
import { newGame, playYear } from '../src/engine/loop';
import { AXES, charById, drift, followers, playerFaith, PERSONAS, VICTORY_PATHS, type GameState, type SimEvent } from '../src/engine/state';
import { renderEvent } from '../src/text/templates';

function arg(name: string, dflt: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const RUNS = Number(arg('runs', '1000'));
const YEARS = Number(arg('years', '40'));
const SEED = arg('seed', 'epiphany');
const VERBOSE = process.argv.includes('--verbose');
const LENGTH = arg('length', 'campaign1') as 'campaign1' | 'long';
const PATH = arg('path', 'mixed');
const CONTROL = arg('control', 'mixed');
const STYLES: ControlStyle[] = ['open', 'moderate', 'high'];

interface RunReport {
  seed: string;
  endYear: number;
  startYear: number;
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
  peakDrift: number;
  /** Axis that moved furthest from the founding, with direction. */
  topShift: string;
  councils: number;
  visions: Record<string, number>;
  prophetHeresies: number;
  variantsFormed: number;
  variantSchisms: number;
  capture: Record<string, number>;
  kin: Record<string, number>;
  evDealt: string[];
  evAnswered: { id: string; pick: number; band: string; lapsed: boolean }[];
  goals: string[];
  grp: Record<string, number>;
  coded: string;
  forms: string[];
  wingPeak: number;
  wingEvents: Record<string, number>;
  mis: Record<string, number>;
  div: Record<string, number>;
  spl: Record<string, number>;
  smr: Record<string, number>;
  hse: Record<string, number>;
  rt: Record<string, number>;
  regsEnd: number;
  visits: number;
  recognitions: number;
  blessings: number;
  dominantPersona: string;
  dominantRegion: string;
  finalFollowers: number;
  peakFollowers: number;
  path: string;
  schisms: { year: number; cause: string; who: string }[];
  poachedLost: number;
  poachedWon: number;
  rivalFinal: number;
  institutionsBuilt: number;
  institutionsLost: number;
  agentsExposed: number;
  wrongAccusations: number;
  clues: number;
  interregnums: number;
  contested: number;
  stanceYears: Record<string, number>;
  firstCrackdown: { year: number; why: string } | null;
  churchMoves: Record<string, number>;
  control: ControlStyle;
  peakControl: number;
  peakStrain: number;
  testimonies: number;
  exoduses: number;
  exodusLost: number;
  zeal: number;
  finalNotoriety: number;
  finalFervor: number;
  finalCoin: number;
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

function runOne(seed: string, i: number): RunReport {
  const path = PATH === 'mixed' ? VICTORY_PATHS[i % VICTORY_PATHS.length] : (PATH as (typeof VICTORY_PATHS)[number]);
  const s = newGame({ seed, length: LENGTH, victory: path });
  const stanceYears: Record<string, number> = {};
  const churchMoves: Record<string, number> = {};
  let firstCrackdown: RunReport['firstCrackdown'] = null;
  const extra = { schisms: [] as RunReport['schisms'], poachedLost: 0, poachedWon: 0, institutionsBuilt: 0, institutionsLost: 0, agentsExposed: 0, wrongAccusations: 0, clues: 0, interregnums: 0, contested: 0 };
  const fid = s.playerFaithId;
  const followersByYear = [Math.round(followers(s, fid))];
  let heat70Year: number | null = null;
  let heat90Year: number | null = null;
  const betrayals: RunReport['betrayals'] = [];
  let firstHeresy: RunReport['firstHeresy'] = null;
  let martyrs = 0;
  let peakDrift = 0;
  let arrests = 0;
  let wingPeak = 0;
  const control: ControlStyle = CONTROL === 'mixed' ? STYLES[Math.floor(i / VICTORY_PATHS.length) % 3] : (CONTROL as ControlStyle);
  const ctl = { peakControl: 0, peakStrain: 0, testimonies: 0, exoduses: 0, exodusLost: 0, zeal: 0 };
  const boldness = (Number.parseInt(seed.replace(/\D/g, '') || '0', 10) % 5) / 4; // vary play style across seeds
  for (let y = 0; y < Math.max(YEARS, 0) && !s.outcome; y++) {
    const events = playYear(s, autoplay(s, { boldness, control }));
    const pf = playerFaith(s);
    ctl.peakControl = Math.max(ctl.peakControl, controlProfile(s, loadContent(), pf).total);
    ctl.peakStrain = Math.max(ctl.peakStrain, pf.strain);
    peakDrift = Math.max(peakDrift, drift(pf.doctrine, pf.founding));
    wingPeak = Math.max(wingPeak, pf.wing?.strength ?? 0);
    const h = s.history.at(-1)!;
    const vr = s.realms[0].relations[s.playerFaithId];
    stanceYears[vr.stance] = (stanceYears[vr.stance] ?? 0) + 1;
    churchMoves[vr.churchMove] = (churchMoves[vr.churchMove] ?? 0) + 1;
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
      if (ev.kind === 'policy' && ev.data.stance === 'crackdown' && !firstCrackdown) {
        const ruler = charById(s, ev.refs?.by);
        firstCrackdown = { year: ev.year, why: `threat ${ev.data.threat}, church lobby ${ev.data.lobby}, unrest cost ${ev.data.unrest}, ruler ruth ${ruler?.dark.ruth ?? '?'} dev ${ruler?.stats.dev ?? '?'}` };
      }
      if (ev.kind === 'schism') extra.schisms.push({ year: ev.year, cause: String(ev.data.cause), who: charById(s, ev.refs?.who)?.name ?? '?' });
      if (ev.kind === 'poach') ev.data.dir === 'lost' ? (extra.poachedLost += Number(ev.data.count)) : (extra.poachedWon += Number(ev.data.count));
      if (ev.kind === 'institution' && ev.data.event === 'built') extra.institutionsBuilt++;
      if (ev.kind === 'institution' && (ev.data.event === 'seized' || ev.data.event === 'abandoned')) extra.institutionsLost++;
      if (ev.kind === 'exposed') extra.agentsExposed++;
      if (ev.kind === 'accused') extra.wrongAccusations++;
      if (ev.kind === 'clue') extra.clues++;
      if (ev.kind === 'interregnum') extra.interregnums++;
      if (ev.kind === 'contested') extra.contested++;
      if (ev.kind === 'arrest') arrests++;
      if (ev.kind === 'testimony') ctl.testimonies++;
      if (ev.kind === 'exodus') (ctl.exoduses++, (ctl.exodusLost += Number(ev.data.count)));
      if (ev.kind === 'zeal') ctl.zeal++;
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
    startYear: s.startYear,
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
    peakDrift,
    topShift: (() => {
      const ax = AXES.slice().sort((a, b) => Math.abs(f.doctrine[b] - f.founding[b]) - Math.abs(f.doctrine[a] - f.founding[a]))[0];
      const g = f.doctrine[ax] - f.founding[ax];
      return Math.abs(g) < 1 ? 'none' : `${ax}${g > 0 ? '+' : '-'}`;
    })(),
    visions: s.log.filter((e) => e.kind === 'vision').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    variantsFormed: s.log.filter((e) => e.kind === 'variant' && e.data.event === 'formed').length,
    variantSchisms: s.log.filter((e) => e.kind === 'schism' && e.data.cause === 'variant').length,
    kin: {
      ...Object.fromEntries(['sister', 'rival', 'hostile'].map((k) => [`split-${k}`, s.log.filter((e) => e.kind === 'variant' && e.data.event === `split-${k}`).length])),
      ...Object.fromEntries(['denounce', 'claim', 'zealots', 'sours', 'warms', 'independent'].map((k) => [k, s.log.filter((e) => e.kind === 'rival' && e.data.move === k).length])),
      peace: s.log.filter((e) => e.kind === 'action' && e.data.action === 'peace').length,
      frontsFounded: s.log.filter((e) => e.kind === 'front' && e.data.event === 'founded').length,
      frontsExposed: s.log.filter((e) => e.kind === 'front' && e.data.event === 'exposed').length,
      hostileAtEnd: s.faiths.filter((f) => f.parentId === s.playerFaithId && followers(s, f.id) >= 1 && (f.hostility ?? 45) >= 65).length,
      sisterAtEnd: s.faiths.filter((f) => f.parentId === s.playerFaithId && followers(s, f.id) >= 1 && (f.hostility ?? 45) <= 30).length,
    },
    evDealt: s.log.filter((e) => e.kind === 'event' && e.data.dealt).map((e) => String(e.data.id)),
    evAnswered: s.log.filter((e) => e.kind === 'event' && !e.data.dealt).map((e) => ({ id: String(e.data.id), pick: Number(e.data.pick), band: String(e.data.band), lapsed: !!e.data.lapsed })),
    goals: s.log.filter((e) => e.kind === 'goal').map((e) => String(e.data.event)),
    grp: s.log.filter((e) => e.kind === 'group').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    coded: playerFaith(s).groups?.coded ?? 'none',
    forms: Object.entries(playerFaith(s).formations ?? {}).map(([k, v]) => `${k}:${v.state}`),
    wingPeak,
    regsEnd: s.history.at(-1)?.regionsPresent ?? 0,
    mis: s.log.filter((e) => e.kind === 'mission').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    rt: { rites: s.history.reduce((a, h) => a + (h.accounts?.rites ?? 0), 0), degrees: s.history.reduce((a, h) => a + (h.accounts?.degrees ?? 0), 0), tithes: s.history.reduce((a, h) => a + (h.accounts?.tithes ?? 0), 0), offerings: s.history.reduce((a, h) => a + (h.accounts?.offerings ?? 0), 0), degreesOpen: playerFaith(s).degrees ?? 0 },
    hse: s.log.filter((e) => e.kind === 'household').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    smr: s.log.filter((e) => e.kind === 'smear').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    spl: s.log.filter((e) => e.kind === 'split').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    div: s.log.filter((e) => e.kind === 'divine').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    wingEvents: s.log.filter((e) => e.kind === 'wing').reduce((a, e) => ((a[String(e.data.event)] = (a[String(e.data.event)] ?? 0) + 1), a), {} as Record<string, number>),
    capture: Object.fromEntries(['faction', 'exposed', 'heir', 'seized', 'failed', 'overthrown'].map((k) => [k, s.log.filter((e) => e.kind === 'capture' && e.data.event === k).length])),
    visits: s.log.filter((e) => e.kind === 'action' && e.data.action === 'unify').length,
    recognitions: s.log.filter((e) => e.kind === 'action' && e.data.action === 'recognise').length,
    prophetHeresies: s.log.filter((e) => e.kind === 'schism' && e.data.cause === 'revelation').length,
    councils: s.log.filter((e) => e.kind === 'action' && e.data.action === 'restate').length,
    blessings: s.log.filter((e) => e.kind === 'action' && e.data.action === 'embrace').length,
    dominantPersona,
    dominantRegion,
    finalFollowers: followersByYear.at(-1)!,
    peakFollowers: Math.max(...followersByYear),
    path,
    stanceYears,
    churchMoves,
    firstCrackdown,
    ...extra,
    control,
    ...ctl,
    finalNotoriety: f.notoriety,
    finalFervor: Math.round(s.history.at(-1)!.fervor),
    finalCoin: s.coin,
    rivalFinal: Math.round(s.faiths.filter((x) => x.kind === 'movement' && !x.isPlayer).reduce((a, x) => a + followers(s, x.id), 0)),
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
for (let i = 0; i < RUNS; i++) reports.push(runOne(RUNS === 1 ? SEED : `${SEED}-${i}`, i));
const ms = Date.now() - t0;

console.log(`\nEpiphany headless (${LENGTH}, path ${PATH}): ${RUNS} runs x up to ${YEARS} years  (${ms} ms, ${(ms / RUNS).toFixed(1)} ms/run)\n`);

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
console.log(`Doctrine drift: final mean ${mean(reports.map((r) => r.drift)).toFixed(1)}%, peak mean ${mean(reports.map((r) => r.peakDrift)).toFixed(1)}%; over 30% at the end ${pct(reports.filter((r) => r.drift >= 30).length / RUNS)}`);
console.log('  axis moved furthest: ' + tally(reports.map((r) => r.topShift)).slice(0, 6).map(([k, n]) => `${k} ${pct(n / RUNS)}`).join(', '));
{
  const v: Record<string, number> = {};
  for (const x of reports) for (const [k, n] of Object.entries(x.visions)) v[k] = (v[k] ?? 0) + n;
  console.log(`Visions per run: ${(((v.tenet ?? 0) + (v.practice ?? 0)) / RUNS).toFixed(2)} (tenet ${((v.tenet ?? 0) / RUNS).toFixed(2)}, practice ${((v.practice ?? 0) / RUNS).toFixed(2)}); answered: ${['endorse', 'optional', 'suppress', 'ignored'].map((k) => `${k} ${((v[k] ?? 0) / RUNS).toFixed(2)}`).join(', ')}; schisms led by silenced prophets ${(reports.reduce((a, x) => a + x.prophetHeresies, 0) / RUNS).toFixed(2)}`);
}
{
  const cap = (k: string, rs = reports) => mean(rs.map((r) => r.capture[k] ?? 0)).toFixed(2);
  const cp = reports.filter((r) => r.path === 'capture');
  console.log(`State capture (all runs): factions ${cap('faction')}/run, exposed ${cap('exposed')}, heirs crowned ${cap('heir')}, seized ${cap('seized')}, failed ${cap('failed')}, overthrown ${cap('overthrown')}`);
  if (cp.length) console.log(`  aiming for it (${cp.length} runs): factions ${cap('faction', cp)}, exposed ${cap('exposed', cp)}, heirs ${cap('heir', cp)}, seized ${cap('seized', cp)}, failed ${cap('failed', cp)}, overthrown ${cap('overthrown', cp)}`);
}
{
  const k = (key: string, rs = reports) => mean(rs.map((r) => r.kin[key] ?? 0)).toFixed(2);
  console.log(`Kin faiths: regional splits as sister ${k('split-sister')}, rival ${k('split-rival')}, hostile ${k('split-hostile')} per run; at the end sister ${k('sisterAtEnd')}, hostile ${k('hostileAtEnd')}`);
  console.log(`  hostile moves per run: denounce ${k('denounce')}, claim ${k('claim')}, zealots ${k('zealots')} | soured ${k('sours')}, warmed ${k('warms')}, peace missions ${k('peace')} | became independent religions ${k('independent')}`);
  for (const st of STYLES) { const rs = reports.filter((r) => r.control === st); if (rs.length) console.log(`  ${st.padEnd(8)} fronts founded ${k('frontsFounded', rs)}, exposed ${k('frontsExposed', rs)}`); }
  for (const st of STYLES) { const rs = reports.filter((r) => r.control === st); if (rs.length) console.log(`  ${st.padEnd(8)} splits sister/rival/hostile ${k('split-sister', rs)}/${k('split-rival', rs)}/${k('split-hostile', rs)}, denounce ${k('denounce', rs)}, zealots ${k('zealots', rs)}, peace ${k('peace', rs)}`); }
}
console.log(`Regional variants: formed ${mean(reports.map((r) => r.variantsFormed)).toFixed(2)}/run, regional schisms ${mean(reports.map((r) => r.variantSchisms)).toFixed(2)}/run (in ${pct(reports.filter((r) => r.variantSchisms > 0).length / RUNS)} of runs); visits ${mean(reports.map((r) => r.visits)).toFixed(2)}, recognitions ${mean(reports.map((r) => r.recognitions)).toFixed(2)}`);
console.log(`  councils to restate the creed ${mean(reports.map((r) => r.councils)).toFixed(2)}/run, blessings of the new ways ${mean(reports.map((r) => r.blessings)).toFixed(2)}/run`);
{
  const dealt = tally(reports.flatMap((r) => r.evDealt));
  const ans = reports.flatMap((r) => r.evAnswered);
  const total = dealt.reduce((a, [, n]) => a + n, 0);
  console.log(`\nEvents: ${(total / RUNS).toFixed(1)} dealt per run, ${pct(ans.filter((a) => a.lapsed).length / Math.max(1, ans.length))} lapsed unanswered; distinct events seen ${dealt.length} of ${Object.keys(loadContent().events).length}`);
  for (const [id, n] of dealt) {
    const mine = ans.filter((a) => a.id === id);
    const picks = tally(mine.map((a) => `#${a.pick}`)).map(([k, c]) => `${k}:${c}`).join(' ');
    const bands = tally(mine.filter((a) => a.band !== 'none').map((a) => a.band)).map(([k, c]) => `${k[0]}${c}`).join(' ');
    console.log(`  ${id.padEnd(16)} dealt ${String(n).padStart(4)}  picks ${picks.padEnd(18)} bands ${bands}`);
  }
  const g = tally(reports.flatMap((r) => r.goals));
  console.log('  scenario goals: ' + (g.map(([k, n]) => `${k} ${n}`).join(', ') || 'none'));
  const never = Object.keys(loadContent().events).filter((id) => !dealt.some(([d]) => d === id));
  if (never.length) console.log('  never dealt: ' + never.join(', '));
}
{
  const g = (k: string) => (reports.reduce((a, r) => a + (r.grp[k] ?? 0), 0) / RUNS).toFixed(2);
  console.log(`\nGroups per run: converted ${g('converted')}, coded ${g('coded')}, counter-mobilised church ${g('counter-church')} / radicalise ${g('counter-radicalise')} / rival ${g('counter-rival')}; uplifts ${g('uplift')}, disillusion ${g('disillusion')}`);
  console.log(`  leader conversions: won ${(reports.reduce((a, r) => a + (r.grp.woo ?? 0) + (r.grp['woo-triumph'] ?? 0), 0) / RUNS).toFixed(2)}/run (triumph ${g('woo-triumph')}), wavered ${g('woo-wavers')}, failed ${g('woo-failed')}, blocks lost ${g('block-leaves')}`);
  console.log('  faith seen as at the end: ' + tally(reports.map((r) => r.coded)).map(([k, n]) => `${k} ${pct(n / RUNS)}`).join(', '));
}
{
  const forms = tally(reports.flatMap((r) => r.forms));
  const per = (k: string) => (reports.reduce((a, r) => a + (r.wingEvents[k] ?? 0), 0) / RUNS).toFixed(2);
  const formed = (id: string) => pct(reports.filter((r) => r.forms.some((x) => x.startsWith(id + ':'))).length / RUNS);
  console.log(`\nFormations (share of runs where it formed): holy guard ${formed('holyGuard')}, monastic ${formed('monastic')}, underground ${formed('underground')}, messianic ${formed('messianic')}`);
  console.log('  answers at the end: ' + (forms.map(([k, n]) => `${k} ${n}`).join(', ') || 'none'));
  console.log(`  extremist wing: peak strength mean ${mean(reports.map((r) => r.wingPeak)).toFixed(0)}, declared (>=25) in ${pct(reports.filter((r) => r.wingPeak >= 25).length / RUNS)}, attacks ${per('attack')}/run, split ${per('splits')}/run, expelled ${per('expelled')}/run`);
}
{
  const m = (k: string) => (reports.reduce((a, r) => a + (r.mis[k] ?? 0), 0) / RUNS).toFixed(2);
  const dv = (k: string) => (reports.reduce((a, r) => a + (r.div[k] ?? 0), 0) / RUNS).toFixed(2);
  console.log(`\nDivine king per run: proclaimed ${dv('proclaimed')}, grudging ${dv('grudging')}, scorned ${dv('scorned')}, lapsed ${dv('lapsed')}`);
  const sp = (k: string) => (reports.reduce((a, r) => a + (r.spl[k] ?? 0), 0) / RUNS).toFixed(2);
  console.log(`\nSchism choices per run: stayed ${sp('stayed')}, followed ${sp('followed')}`);
  const sm = (k: string) => (reports.reduce((a, r) => a + (r.smr[k] ?? 0), 0) / RUNS).toFixed(2);
  console.log(`\nDenounce/slander per run: denounced ${sm('denounce-landed')} (failed ${sm('denounce-failed')}); slandered ${sm('slander-landed')} (failed ${sm('slander-failed')}, exposed ${sm('slander-exposed')})`);
  const hs = (k: string) => (reports.reduce((a, r) => a + (r.hse[k] ?? 0), 0) / RUNS).toFixed(2);
  console.log(`\nHouseholds per run: weddings ${hs('wed')} (out ${hs('wedOut')}), births ${hs('birth')} (+${hs('birthLeader')} leader's), came of age ${hs('grown')} (to the church ${hs('grownAway')}), festivals ${hs('festival')}`);
  const rr = (k: string) => (reports.reduce((a, r) => a + (r.rt[k] ?? 0), 0) / RUNS).toFixed(0);
  console.log(`\nCoin raised per run over the game: tithes ${rr('tithes')}, offerings ${rr('offerings')}, rites ${rr('rites')}, degrees ${rr('degrees')}; degrees open at end ${(reports.reduce((a, r) => a + (r.rt.degreesOpen ?? 0), 0) / RUNS).toFixed(1)}`);
  console.log(`\nMissions per run: sent ${m('sent')}, arrived ${m('arrived')}, welcomed ${m('welcomed')}, rebuffed ${m('rebuffed')}, went native ${m('native')}, recalled ${m('recalled')}; foreign church missions noticed ${m('foreign')}; regions with followers at the end ${mean(reports.map((r) => r.regsEnd)).toFixed(1)}`);
}
console.log(`Successions per run: ${mean(reports.map((r) => r.successions)).toFixed(2)}`);

const sumRec = (k: 'stanceYears' | 'churchMoves') => {
  const t: Record<string, number> = {};
  for (const r of reports) for (const [x, n] of Object.entries(r[k])) t[x] = (t[x] ?? 0) + n;
  const total = Object.values(t).reduce((a, b) => a + b, 0);
  return Object.entries(t).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${x} ${pct(n / total)}`).join(', ');
};
console.log(`\nVael's ruler, share of years in each stance: ${sumRec('stanceYears')}`);
console.log(`Vael's church, share of years per move:      ${sumRec('churchMoves')}`);
const fc = reports.filter((r) => r.firstCrackdown);
console.log(`First crackdown in Vael: ${pct(fc.length / RUNS)} of runs, median year ${quant(fc.map((r) => r.firstCrackdown!.year), 0.5)}`);
for (const r of fc.slice(0, 3)) console.log(`  e.g. ${r.seed}: year ${r.firstCrackdown!.year} (${r.firstCrackdown!.why})`);
const sch = reports.filter((r) => r.schisms.length);
console.log(`\nSchisms (breakaway faiths): ${pct(sch.length / RUNS)} of runs; causes: ` + tally(reports.flatMap((r) => r.schisms.map((x) => x.cause))).map(([k, n]) => `${k} ${n}`).join(', ') + `; median first year ${quant(sch.map((r) => r.schisms[0].year), 0.5)}`);
console.log(`Rival movements: poached from us ${Math.round(mean(reports.map((r) => r.poachedLost)))} / we poached ${Math.round(mean(reports.map((r) => r.poachedWon)))} per run; rival followers at end ${Math.round(mean(reports.map((r) => r.rivalFinal)))}`);
console.log(`Successions: contested ${mean(reports.map((r) => r.contested)).toFixed(2)}/run, failed (interregnum years) ${mean(reports.map((r) => r.interregnums)).toFixed(2)}/run`);
console.log(`Institutions: built ${mean(reports.map((r) => r.institutionsBuilt)).toFixed(2)}/run, lost ${mean(reports.map((r) => r.institutionsLost)).toFixed(2)}/run`);
console.log(`Saboteurs: clues ${mean(reports.map((r) => r.clues)).toFixed(2)}/run, agents exposed ${mean(reports.map((r) => r.agentsExposed)).toFixed(2)}/run, wrong accusations ${mean(reports.map((r) => r.wrongAccusations)).toFixed(2)}/run`);
console.log('Outcome by chosen path:');
for (const p of [...new Set(reports.map((r) => r.path))]) {
  const rs = reports.filter((r) => r.path === p);
  console.log(`  ${p.padEnd(10)} ` + tally(rs.map((r) => r.outcome)).map(([k, n]) => `${k} ${pct(n / rs.length)}`).join(', '));
}

console.log('\nControl (after Lalich), by leadership style:');
for (const st of STYLES) {
  const rs = reports.filter((r) => r.control === st);
  if (!rs.length) continue;
  const dead = rs.filter((r) => r.outcome === 'crushed' || r.outcome === 'dissolved').length;
  console.log(
    `  ${st.padEnd(8)} n=${rs.length}  peak control ${mean(rs.map((r) => r.peakControl)).toFixed(0)}, peak strain ${mean(rs.map((r) => r.peakStrain)).toFixed(0)} | ` +
      `followers peak ${Math.round(mean(rs.map((r) => r.peakFollowers)))} final ${Math.round(mean(rs.map((r) => r.finalFollowers)))} | heat70 ${pct(rs.filter((r) => r.heat70Year !== null).length / rs.length)} | ` +
      `testimonies ${mean(rs.map((r) => r.testimonies)).toFixed(2)}, exoduses ${mean(rs.map((r) => r.exoduses)).toFixed(2)} (lost ${Math.round(mean(rs.map((r) => r.exodusLost)))}), zeal ${mean(rs.map((r) => r.zeal)).toFixed(2)}, notoriety ${mean(rs.map((r) => r.finalNotoriety)).toFixed(0)} | ` +
      `betrayals ${mean(rs.map((r) => r.betrayals.length)).toFixed(2)}, schisms ${mean(rs.map((r) => r.schisms.length)).toFixed(2)}, died ${pct(dead / rs.length)}`,
  );
  const wins = rs.filter((r) => r.outcome === r.path).length;
  console.log(
    `           variants ${mean(rs.map((r) => r.variantsFormed)).toFixed(1)}, regional schisms ${mean(rs.map((r) => r.variantSchisms)).toFixed(2)} | drift ${mean(rs.map((r) => r.drift)).toFixed(0)}% (peak ${mean(rs.map((r) => r.peakDrift)).toFixed(0)}%), councils ${mean(rs.map((r) => r.councils)).toFixed(1)} | fervor ${mean(rs.map((r) => r.finalFervor)).toFixed(0)}, coin ${Math.round(mean(rs.map((r) => r.finalCoin)))} | won own path ${pct(wins / rs.length)}: ` +
      [...new Set(rs.map((r) => r.path))].map((p) => { const x = rs.filter((r) => r.path === p); return `${p} ${x.filter((r) => r.outcome === p).length}/${x.length}`; }).join(', '),
  );
}

console.log('\nHow games ended: ' + tally(reports.map((r) => r.outcome)).map(([k, n]) => `${k} ${pct(n / RUNS)}`).join(', '));
console.log('Median year of victory: ' + VICTORY_PATHS.map((p) => { const w = reports.filter((r) => r.outcome === p); return w.length ? `${p} ${quant(w.map((r) => r.endYear - r.startYear), 0.5)}` : ''; }).filter(Boolean).join(', '));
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
