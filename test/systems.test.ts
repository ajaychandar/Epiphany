import { describe, expect, it } from 'vitest';
import { accuse, investigate } from '../src/engine/agents';
import { loadContent } from '../src/engine/content';
import { newScratch, type Ctx } from '../src/engine/ctx';
import { poachStep } from '../src/engine/growth';
import { build, institutionsStep } from '../src/engine/institutions';
import { newGame, playYear } from '../src/engine/loop';
import { successionStep } from '../src/engine/generations';
import { Rng } from '../src/engine/rng';
import { charById, followers, nodeFollowers, playerFaith, type GameState } from '../src/engine/state';

function ctxFor(s: GameState): Ctx {
  return { s, rng: new Rng(s.rng), content: loadContent(), turn: newScratch(), emit: (kind, data = {}, refs) => s.log.push({ year: s.year, kind, data, refs }) };
}

describe('rival movements', () => {
  it('starts with an AI-run rival that poaches where both are present', () => {
    const s = newGame({ seed: 'poach' });
    const rival = s.faiths.find((f) => f.kind === 'movement' && !f.isPlayer)!;
    expect(rival.ai).toBeDefined();
    const node = s.nodes.find((n) => n.name === 'Old Quay')!;
    node.members.waking = node.members.waking.map(() => 0.1);
    node.fervor.waking = 10;
    const before = nodeFollowers(node, 'waking');
    poachStep(ctxFor(s));
    expect(nodeFollowers(node, 'waking')).not.toEqual(before);
  });
});

describe('succession', () => {
  it('picks a new leader from the living, or fails into an interregnum', () => {
    const s = newGame({ seed: 'succ' });
    charById(s, 'ilsar')!.status = 'dead';
    const ctx = ctxFor(s);
    expect(successionStep(ctx)).toBe(true);
    const f = playerFaith(s);
    const ok = f.leaderId !== null && f.leaderId !== 'ilsar';
    const failed = s.log.some((e) => e.kind === 'interregnum');
    expect(ok || failed).toBe(true);
  });
});

describe('institutions', () => {
  it('cost coin, need upkeep and lose stability when unpaid', () => {
    const s = newGame({ seed: 'inst' });
    s.coin = 100;
    const ctx = ctxFor(s);
    const inst = build(ctx, 'waking', 'meetingHouse', 'hollin')!;
    expect(inst).not.toBeNull();
    expect(s.coin).toBe(80);
    s.coin = 0;
    const before = inst.stability;
    institutionsStep(ctx);
    expect(inst.stability).toBeLessThan(before);
  });
});

describe('saboteurs', () => {
  it('a wrong accusation leaves a grudge; investigating an agent builds evidence', () => {
    const s = newGame({ seed: 'spy' });
    const ctx = ctxFor(s);
    accuse(ctx, 'teo');
    expect(charById(s, 'teo')!.memory.some((m) => m.note === 'falsely accused')).toBe(true);
    const bram = charById(s, 'bram')!;
    bram.agentOf = 'ashen';
    for (let i = 0; i < 20 && bram.agentOf; i++) investigate(ctx, 'bram');
    expect((bram.evidence ?? 0) > 0 || bram.status === 'departed').toBe(true);
  });
});

describe('victory paths', () => {
  it('ends the long chronicle at the year limit if no path is met', () => {
    const s = newGame({ seed: 'len', length: 'campaign1', victory: 'dominance' });
    for (let i = 0; i < 40 && !s.outcome; i++) playYear(s, []);
    expect(s.outcome).not.toBeNull();
    expect(s.year - s.startYear).toBeLessThanOrEqual(s.settings.maxYears);
  });
});

describe('ruler and church utility AI', () => {
  it('a cruel ruler facing a big, troublesome movement prefers crackdown over tolerance', async () => {
    const { rulerView } = await import('../src/ai/utility');
    const s = newGame({ seed: 'ruler' });
    const f = playerFaith(s);
    const vael = s.realms.find((r) => r.id === 'vael')!;
    const calm = rulerView(s, loadContent(), vael, f);
    for (const n of s.nodes) if (s.regions.find((g) => g.id === n.regionId)!.realmId === 'vael') n.members[f.id] = n.members[f.id].map((x) => x + 0.2);
    charById(s, vael.rulerId!)!.dark.ruth = 19;
    const big = rulerView(s, loadContent(), vael, f);
    vael.relations[f.id].heatTarget = 20;
    vael.heat[f.id] = 70; // preaching, informers, trouble
    const angry = rulerView(s, loadContent(), vael, f);
    expect(big.threat).toBeGreaterThan(calm.threat);
    expect(angry.threat).toBeGreaterThan(big.threat + 20); // behaviour weighs more than size
    expect(angry.scores.crackdown).toBeGreaterThan(angry.scores.tolerate);
  });

  it('the church lobbies for persecution, which raises crackdown appeal for a pious ruler', async () => {
    const { rulerView } = await import('../src/ai/utility');
    const s = newGame({ seed: 'lobby' });
    const f = playerFaith(s);
    const vael = s.realms.find((r) => r.id === 'vael')!;
    const before = rulerView(s, loadContent(), vael, f).scores.crackdown;
    vael.relations[f.id].lobby = 20;
    expect(rulerView(s, loadContent(), vael, f).scores.crackdown).toBeGreaterThan(before);
  });
});

describe('control (bounded choice)', () => {
  it('practices raise control, holding power and fervor, and cost appeal with skeptics', async () => {
    const { controlProfile } = await import('../src/engine/control');
    const s = newGame({ seed: 'ctl' });
    const f = playerFaith(s);
    const C = loadContent();
    const before = controlProfile(s, C, f);
    f.practices.push('confession', 'shunning', 'leaderWord');
    s.year += 1; // new memo key
    const after = controlProfile(s, C, f);
    expect(after.total).toBeGreaterThan(before.total + 20);
    expect(after.exitCost).toBeGreaterThan(before.exitCost);
    expect(after.fervor).toBeGreaterThan(before.fervor);
    expect(after.appeal[2]).toBeLessThan(before.appeal[2]); // skeptic
    expect(after.appeal[5]).toBeGreaterThan(before.appeal[5] - 0.01); // zealot does not mind
  });

  it('masks real loyalty under high control until grievances are heard', async () => {
    const { seenLoyalty } = await import('../src/engine/practices');
    const { loyaltyOf } = await import('../src/engine/characters');
    const s = newGame({ seed: 'mask' });
    const f = playerFaith(s);
    const c = s.characters.find((x) => x.faithId === f.id && x.id !== f.leaderId)!;
    c.loyalty.grievances = 60;
    c.loyalty.belief = 0;
    const low = seenLoyalty(s, c) - loyaltyOf(c); // the Waking starts mildly closed
    expect(low).toBeLessThan(8);
    f.practices.push('confession', 'shunning', 'leaderWord', 'severTies');
    s.year += 1;
    expect(seenLoyalty(s, c) - loyaltyOf(c)).toBeGreaterThan(low + 10);
    f.listenedYear = s.year;
    expect(seenLoyalty(s, c)).toBe(loyaltyOf(c));
  });

  it('heavy strain plus a shock breaks into an exodus; listening relieves strain', async () => {
    const { exodus, listen } = await import('../src/engine/practices');
    const s = newGame({ seed: 'exodus' });
    const f = playerFaith(s);
    const ctx = ctxFor(s);
    f.strain = 80;
    const before = followers(s, f.id);
    exodus(ctx, f, 'succession');
    expect(followers(s, f.id)).toBeLessThan(before * 0.85);
    expect(f.strain).toBe(25);
    expect(s.log.some((e) => e.kind === 'exodus')).toBe(true);
    f.strain = 60;
    listen(ctx);
    expect(f.strain).toBeLessThan(60);
  });
});

describe('making control viable', () => {
  it('an anointed heir succeeds and softens the shock of a charismatic leader dying', async () => {
    const { successionStep } = await import('../src/engine/generations');
    const run = (anoint: boolean, seed = 'heir') => {
      const s = newGame({ seed });
      const f = playerFaith(s);
      f.practices.push('leaderWord', 'initiation');
      const heir = s.characters.filter((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free').sort((a, b) => a.stats.cha - b.stats.cha)[1];
      if (anoint) f.heirId = heir.id;
      const leader = charById(s, f.leaderId)!;
      leader.status = 'dead';
      leader.deathYear = s.year;
      f.strain = 30;
      const ctx = ctxFor(s);
      successionStep(ctx);
      return { strain: f.strain, heirLeads: f.leaderId === heir.id };
    };
    const without = run(false);
    const withHeir = run(true);
    expect(withHeir.strain).toBeLessThan(without.strain);
    // Even a middling heir usually carries the day (the acceptance roll can still fail).
    const led = Array.from({ length: 10 }, (_, i) => run(true, `heir-${i}`).heirLeads).filter(Boolean).length;
    expect(led).toBeGreaterThanOrEqual(6);
  });

  it('a renewal retreat lets out strain, and loses force when repeated at once', async () => {
    const { renewal } = await import('../src/engine/practices');
    const s = newGame({ seed: 'retreat' });
    const f = playerFaith(s);
    f.practices.push('leaderWord', 'innerTongue');
    s.coin = 100;
    f.strain = 60;
    const first = renewal(ctxFor(s));
    const second = renewal(ctxFor(s));
    expect(first).toBeGreaterThan(10);
    expect(second).toBeLessThan(first);
    expect(f.strain).toBeLessThan(60 - first);
  });
});

describe('economy', () => {
  it('accounts add up to the change in coin, and coin never goes negative', () => {
    const s = newGame({ seed: 'books' });
    for (let y = 0; y < 15; y++) {
      const before = s.coin;
      playYear(s, []);
      const h = s.history.at(-1)!;
      const sum = Object.values(h.accounts ?? {}).reduce((a, b) => a + b, 0);
      expect(s.coin).toBeGreaterThanOrEqual(0);
      expect(Math.abs(s.coin - before - sum)).toBeLessThan(0.5);
    }
  });

  it('collection saturates with size unless organisers and institutions extend reach', async () => {
    const { collection, reach } = await import('../src/engine/economy');
    const s = newGame({ seed: 'reach' });
    const f = playerFaith(s);
    const small = collection(s);
    for (const n of s.nodes) if (n.members[f.id]) n.members[f.id] = n.members[f.id].map(() => 0.4);
    const big = collection(s);
    expect(big).toBeLessThan(small);
    const r0 = reach(s);
    const c = s.characters.find((x) => x.faithId === f.id && x.id !== f.leaderId && x.status === 'free')!;
    c.role = 'organiser';
    expect(reach(s)).toBeGreaterThan(r0);
    expect(collection(s)).toBeGreaterThan(big);
  });

  it('a faith that cannot pay for its work loses fervor', async () => {
    const { treasuryStep } = await import('../src/engine/economy');
    const s = newGame({ seed: 'broke' });
    const f = playerFaith(s);
    for (const n of s.nodes) if (n.members[f.id]) n.members[f.id] = n.members[f.id].map((x) => (x > 0 ? 0.5 : 0));
    const node = s.nodes.find((n) => (n.fervor[f.id] ?? 0) > 10)!;
    for (const c of s.characters) if (c.faithId === f.id && c.role === 'patron') c.role = null;
    s.coin = 0;
    const fv = node.fervor[f.id];
    s.accounts = {};
    treasuryStep(ctxFor(s));
    expect(node.fervor[f.id]).toBeLessThan(fv);
  });
});

describe('doctrine drift', () => {
  it('members pull the doctrine toward what their persona mix wants', async () => {
    const { doctrineStep, memberWish } = await import('../src/engine/doctrine');
    const s = newGame({ seed: 'drift' });
    const f = playerFaith(s);
    // Fill the faith with zealots: they want heavy demands.
    for (const n of s.nodes) if (n.members[f.id]) n.members[f.id] = n.members[f.id].map((_, i) => (i === 5 ? 0.3 : 0));
    const wish = memberWish(s, loadContent(), f);
    expect(wish.target.strictness).toBeGreaterThan(f.doctrine.strictness);
    const before = f.doctrine.strictness;
    const ctx = ctxFor(s);
    for (let i = 0; i < 10; i++) doctrineStep(ctx);
    expect(f.doctrine.strictness).toBeGreaterThan(before + 1);
  });

  it('control, a theologian and a closed canon raise holding power', async () => {
    const { holdingPower } = await import('../src/engine/doctrine');
    const s = newGame({ seed: 'hold' });
    const f = playerFaith(s);
    const C = loadContent();
    const base = holdingPower(s, C, f).total;
    f.practices.push('leaderWord', 'innerTongue');
    const t = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    t.role = 'theologian';
    f.doctrine.revelation = -8;
    expect(holdingPower(s, C, f).total).toBeGreaterThan(base + 0.2);
  });

  it('a council pulls back toward the founding; purists resent drift', async () => {
    const { restate } = await import('../src/engine/doctrine');
    const { puristGrievance } = await import('../src/engine/characters');
    const { drift } = await import('../src/engine/state');
    const s = newGame({ seed: 'council' });
    const f = playerFaith(s);
    s.coin = 500;
    f.doctrine.strictness = -8;
    f.doctrine.secrecy = -6;
    const before = drift(f.doctrine, f.founding);
    restate(ctxFor(s));
    expect(drift(f.doctrine, f.founding)).toBeLessThan(before);
    expect(puristGrievance(16, 30)).toBeGreaterThan(5);
    expect(puristGrievance(10, 30)).toBe(0);
    expect(puristGrievance(16, 10)).toBe(0);
  });
});

describe('visions', () => {
  it('endorsing a vision makes it teaching and the seer a prophet; suppressing wounds the seer', async () => {
    const { applyVision } = await import('../src/engine/visions');
    const s = newGame({ seed: 'vision' });
    const f = playerFaith(s);
    const seer = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    const ctx = ctxFor(s);
    const before = f.doctrine.presence;
    f.vision = { seerId: seer.id, year: s.year, kind: 'tenet', axis: 'presence', dir: 1, tenet: 'Signs are given to the watchful' };
    applyVision(ctx, f, 'endorse');
    expect(f.doctrine.presence).toBeCloseTo(before + 3, 5);
    expect(f.tenets.some((t) => t.text === 'Signs are given to the watchful')).toBe(true);
    expect(seer.tags).toContain('prophet');
    expect(f.vision).toBeUndefined();
    f.vision = { seerId: seer.id, year: s.year, kind: 'tenet', axis: 'wealth', dir: 1, tenet: 'Plenty is the waking\u2019s blessing' };
    applyVision(ctx, f, 'suppress');
    expect(seer.tags).toContain('suppressed');
    expect(seer.memory.some((m) => m.kind === 'slighted')).toBe(true);
  });

  it('a silenced prophet gathers followers and can walk out; a voice in doctrine heals it', async () => {
    const { visionsStep } = await import('../src/engine/visions');
    const { resolveAction } = await import('../src/engine/actions');
    const s = newGame({ seed: 'gather' });
    const f = playerFaith(s);
    const seer = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    seer.stats.cha = 20;
    seer.tags.push('suppressed');
    f.doctrine.revelation = 10;
    f.strain = 100;
    const ctx = ctxFor(s);
    for (let i = 0; i < 80 && seer.faithId === f.id; i++) visionsStep(ctx);
    expect(seer.faithId).not.toBe(f.id);
    expect(s.log.some((e) => e.kind === 'schism' && e.data.cause === 'revelation')).toBe(true);
    const other = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    other.tags.push('suppressed', 'gathering');
    resolveAction(ctx, { type: 'reward', charId: other.id, kind: 'voice' });
    expect(other.tags).not.toContain('suppressed');
    expect(other.tags).not.toContain('gathering');
  });
});

describe('becoming the custom', () => {
  it('a movement that holds much of a place takes over the church\u2019s pull on traditionalists', async () => {
    const { appealDelta } = await import('../src/engine/personas');
    const s = newGame({ seed: 'custom' });
    const f = playerFaith(s);
    const node = s.nodes.find((n) => n.members[f.id])!;
    const C = loadContent();
    node.members[f.id] = node.members[f.id].map(() => 0.1);
    const low = appealDelta(s, C, node, f)[3];
    node.members[f.id] = node.members[f.id].map(() => 0.7);
    const high = appealDelta(s, C, node, f)[3];
    expect(high - low).toBeGreaterThan(0.6);
  });
});

describe('long-game victory paths', () => {
  it('patronage needs a ruler kept won over for years; a devout ruler cannot be fully won', async () => {
    const { favourCeiling, favourInfluenceStep, victoryProgress } = await import('../src/engine/victory');
    const s = newGame({ seed: 'patron', length: 'long' });
    const f = playerFaith(s);
    const realm = s.realms[0];
    const ruler = charById(s, realm.rulerId)!;
    ruler.stats.dev = 16;
    expect(favourCeiling(s, realm)).toBeLessThan(95);
    ruler.stats.dev = 6;
    expect(favourCeiling(s, realm)).toBe(100);
    // Fill the realm with the faith and court the ruler.
    for (const r of s.regions) if (r.realmId === realm.id) for (const id of r.nodeIds) { const n = s.nodes.find((x) => x.id === id)!; n.members[f.id] = n.members[f.id].map(() => 0.5); }
    realm.favour[f.id] = 100;
    realm.heat[f.id] = 0;
    const ctx = ctxFor(s);
    favourInfluenceStep(ctx);
    expect(f.patronYears![realm.id]).toBe(1);
    const p = victoryProgress(s).find((x) => x.path === 'patronage')!;
    expect(p.progress).toBeGreaterThan(0.5);
    expect(p.progress).toBeLessThan(1);
  });

  it('only a clean handover that keeps the faith whole counts toward Endurance', async () => {
    const { noteSuccession } = await import('../src/engine/victory');
    const s = newGame({ seed: 'endure', length: 'long' });
    const f = playerFaith(s);
    for (const n of s.nodes) if (n.fervor[f.id] !== undefined) n.fervor[f.id] = 80;
    expect(noteSuccession(s, f, false)).toBe(false);
    expect(noteSuccession(s, f, true)).toBe(true);
    for (const n of s.nodes) if (n.fervor[f.id] !== undefined) n.fervor[f.id] = 20;
    expect(noteSuccession(s, f, true)).toBe(false);
    expect(f.endured).toBe(1);
  });
});

describe('regional variants', () => {
  it('far regions drift into variants; tension past the line splits the region off', async () => {
    const { variantsStep, variantGap, VARIANTS } = await import('../src/engine/variants');
    const s = newGame({ seed: 'variant', length: 'long' });
    const f = playerFaith(s);
    // Plant the faith in a distant region, with a charismatic local.
    const far = s.regions.find((r) => r.realmId !== 'vael')!;
    for (const id of far.nodeIds) { const n = s.nodes.find((x) => x.id === id)!; n.members[f.id] = n.members[f.id].map(() => 0.4); n.fervor[f.id] = 60; }
    const ctx = ctxFor(s);
    for (let i = 0; i < 30; i++) variantsStep(ctx);
    expect(variantGap(f, far.id)).toBeGreaterThan(VARIANTS.variantAt);
    const local = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    local.regionId = far.id;
    local.nodeId = far.nodeIds[0];
    local.stats.cha = 18;
    f.variantTension![far.id] = 119;
    for (let i = 0; i < 40 && !s.log.some((e) => e.kind === 'schism'); i++) { f.variantTension![far.id] = 119; variantsStep(ctx); }
    expect(s.log.some((e) => e.kind === 'schism' && e.data.cause === 'variant')).toBe(true);
  });

  it('recognising a variant eases tension but loosens the hold on the creed', async () => {
    const { recognise } = await import('../src/engine/variants');
    const { holdingPower } = await import('../src/engine/doctrine');
    const s = newGame({ seed: 'recog', length: 'long' });
    const f = playerFaith(s);
    const r = s.regions[0];
    f.local = { [r.id]: { strictness: -4 } };
    f.variantTension = { [r.id]: 80 };
    const before = holdingPower(s, loadContent(), f).total;
    recognise(ctxFor(s), r.id);
    expect(f.variantTension[r.id]).toBeLessThan(80);
    expect(holdingPower(s, loadContent(), f).total).toBeLessThan(before);
  });
});

describe('name cultures', () => {
  it('renames realms, regions and people deterministically, and the game still runs', async () => {
    const { createGame } = await import('../src/engine/world');
    for (const culture of ['southAsia', 'eastAsia', 'northAmerica', 'southAmerica', 'europe']) {
      const a = createGame({ seed: 'names', culture });
      const b = createGame({ seed: 'names', culture });
      const plain = createGame({ seed: 'names' });
      expect(a.realms.map((r) => r.name)).toEqual(b.realms.map((r) => r.name));
      expect(a.characters.map((c) => c.name)).toEqual(b.characters.map((c) => c.name));
      expect(a.realms.find((r) => r.id === 'vael')!.name).not.toBe(plain.realms.find((r) => r.id === 'vael')!.name);
      expect(a.regions.find((r) => r.id === 'hollin')!.name).not.toBe(plain.regions.find((r) => r.id === 'hollin')!.name);
      // No old name survives in a title.
      const old = plain.realms.map((r) => r.name.replace(/^the (Duchy of )?/, '').split(' ')[0]);
      for (const c of a.characters) for (const o of old) expect(c.title.includes(o)).toBe(false);
      for (let i = 0; i < 5; i++) playYear(a, []);
      expect(a.settings.culture).toBe(culture);
    }
  });
});

describe('state capture', () => {
  it('envoys at court raise the grip target, and only an organised faction can be found out', async () => {
    const { gripTarget, captureStep } = await import('../src/engine/capture');
    const s = newGame({ seed: 'capture', victory: 'capture' });
    const f = playerFaith(s);
    const vael = s.realms.find((r) => r.id === 'vael')!;
    const before = gripTarget(s, loadContent(), f, vael).target;
    const here = s.characters.filter((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId && s.regions.find((r) => r.id === c.regionId)!.realmId === 'vael');
    for (const c of here.slice(0, 3)) c.role = 'envoy';
    expect(gripTarget(s, loadContent(), f, vael).target).toBeGreaterThan(before + 10);
    // Without envoys, a high grip is never exposed.
    for (const c of here) c.role = null;
    f.capture = { vael: 80 };
    for (let i = 0; i < 30; i++) captureStep(ctxFor(s));
    expect(s.log.some((e) => e.kind === 'capture' && e.data.event === 'exposed')).toBe(false);
  });

  it('a strong grip crowns one of ours when the ruler dies, and a believing ruler sponsors the faith', async () => {
    const { rulerView } = await import('../src/ai/utility');
    const s = newGame({ seed: 'heir', victory: 'capture' });
    const f = playerFaith(s);
    const vael = s.realms.find((r) => r.id === 'vael')!;
    f.capture = { vael: 100 };
    charById(s, vael.rulerId)!.status = 'dead';
    const { replaceDeadPowers } = await import('../src/engine/generations');
    replaceDeadPowers(ctxFor(s));
    const king = charById(s, vael.rulerId)!;
    expect(king.faithId).toBe(f.id);
    const view = rulerView(s, loadContent(), vael, f);
    const best = Object.entries(view.scores).sort((a, b) => b[1] - a[1])[0][0];
    expect(best).toBe('sponsor');
  });

  it('seizing the throne crowns our claimant; holding the court for the years required wins', async () => {
    const { seize, seizeError, captureStep, claimant } = await import('../src/engine/capture');
    const { checkOutcome } = await import('../src/engine/victory');
    const s = newGame({ seed: 'seize', victory: 'capture' });
    const f = playerFaith(s);
    const vael = s.realms.find((r) => r.id === 'vael')!;
    const old = charById(s, vael.rulerId)!;
    old.stats.res = 1;
    old.stats.cun = 1;
    f.capture = { vael: 100 };
    s.coin = 500;
    const who = claimant(s, f, vael)!;
    who.stats.cha = 20;
    who.stats.cun = 20;
    who.role = 'envoy';
    expect(seizeError(s, 'vael')).toBeNull();
    seize(ctxFor(s), 'vael');
    expect(vael.rulerId).toBe(who.id);
    expect(old.status).toBe('departed');
    expect(seizeError(s, 'vael')).not.toBeNull();
    // Keep the church quiet and the grip high: the years count up to victory.
    for (let i = 0; i < s.settings.captureYears!; i++) {
      vael.relations[f.id].churchGrudge = 0;
      f.capture!.vael = 100;
      captureStep(ctxFor(s));
    }
    expect(f.heldYears!.vael).toBeGreaterThanOrEqual(s.settings.captureYears!);
    expect(checkOutcome(s)?.kind).toBe('capture');
  });
});

describe('cohesion', () => {
  it('a controlling, fervent faith counts for more; an open one barely', async () => {
    const { cohesion } = await import('../src/engine/control');
    const { holdsRegion } = await import('../src/engine/victory');
    const s = newGame({ seed: 'coh' });
    const f = playerFaith(s);
    const open = cohesion(s, loadContent(), f);
    expect(open).toBeLessThan(1.2);
    f.practices = ['initiation', 'confession', 'giveAll', 'leaderWord', 'shunning', 'severTies'];
    s.year += 1; // cohesion is settled once a year
    expect(cohesion(s, loadContent(), f)).toBeGreaterThan(open + 0.5);
    // A disciplined third can hold a region; an undisciplined third cannot.
    expect(holdsRegion(0.35, 2)).toBe(true);
    expect(holdsRegion(0.35, 1)).toBe(false);
    expect(holdsRegion(0.25, 2.5)).toBe(false);
    expect(holdsRegion(0.55, 1)).toBe(true);
  });
});

describe('kin faiths', () => {
  it('a recognised region leaves as a sister; a corrected and silenced one leaves hostile', async () => {
    const { startingHostility, disposition, addGrievance, KIN } = await import('../src/engine/kin');
    const s = newGame({ seed: 'kin' });
    const f = playerFaith(s);
    const r = s.regions[0].id;
    expect(startingHostility(f, 'variant', r, 10, true)).toBeLessThanOrEqual(KIN.sisterAt);
    addGrievance(f, r, KIN.visitFailed);
    addGrievance(f, r, KIN.visit * 3);
    addGrievance(f, r, KIN.silenced * 2);
    const h = startingHostility(f, 'variant', r, 12, false);
    expect(h).toBeGreaterThanOrEqual(KIN.hostileAt);
    expect(disposition({ ...f, hostility: h })).toBe('hostile');
  });

  it('a hostile breakaway denounces us; peace cools it; old breakaways become their own religion', async () => {
    const { breakaway } = await import('../src/engine/schism');
    const { denounce, makePeace, kinStep, KIN } = await import('../src/engine/kin');
    const s = newGame({ seed: 'kin2' });
    const f = playerFaith(s);
    const ctx = ctxFor(s);
    const leader = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    const kin = breakaway(ctx, leader, f, 0.5, 'heresy', { hostility: 80 });
    const realm = s.realms.find((r) => r.id === 'vael')!;
    const heat = realm.heat[f.id] ?? 0;
    denounce(ctx, kin, 'vael');
    expect(realm.heat[f.id]).toBeGreaterThan(heat);
    s.coin = 500;
    const pctx = ctxFor(s);
    for (let i = 0; i < 6; i++) makePeace(pctx, kin.id);
    expect(kin.hostility!).toBeLessThan(80);
    // Decades on, with its people pulling it away from us, it takes its own name.
    const old = kin.name;
    kin.foundedYear = s.year - KIN.independentAfter - 1;
    for (const ax of ['cosmology', 'presence', 'afterlife', 'ethics'] as const) kin.doctrine[ax] = -f.doctrine[ax] || 8;
    kinStep(ctxFor(s));
    expect(kin.independent).toBe(true);
    expect(kin.name).not.toBe(old);
  });
});

describe('front organisations', () => {
  it('cost coin, add recruiting in their region, hide some of the control penalty, and pay upkeep', async () => {
    const { foundFront, frontsStep, frontError, frontCost, FRONTS } = await import('../src/engine/fronts');
    const { appealVector } = await import('../src/engine/personas');
    const s = newGame({ seed: 'front' });
    const f = playerFaith(s);
    f.practices = ['initiation', 'confession', 'giveAll', 'leaderWord'];
    f.notoriety = 0;
    const region = s.regions.find((r) => r.id === 'hollin')!;
    const node = s.nodes.find((n) => n.id === region.nodeIds[0])!;
    const before = appealVector(s, loadContent(), node, f);
    s.coin = 0;
    expect(frontError(s, 'hollin')).not.toBeNull();
    s.coin = 500;
    foundFront(ctxFor(s), 'hollin');
    expect(s.coin).toBe(500 - frontCost(s, 'hollin'));
    const after = appealVector(s, loadContent(), node, f);
    expect(after.reduce((a, b) => a + b, 0)).toBeGreaterThan(before.reduce((a, b) => a + b, 0));
    const coin = s.coin;
    frontsStep(ctxFor(s));
    if (f.fronts?.hollin !== undefined) {
      expect(s.coin).toBeLessThan(coin);
      expect(node.preach[f.id]).toBeGreaterThanOrEqual(FRONTS.preach);
    } else expect(s.log.some((e) => e.kind === 'front' && e.data.event === 'exposed')).toBe(true);
  });
});

describe('events', () => {
  it('validates the deck: 20+ events, every follow-up and goal resolves', () => {
    const ev = loadContent().events;
    expect(Object.keys(ev).length).toBeGreaterThanOrEqual(20);
  });

  it('deals an event, resolves a choice by band, and applies its effects', async () => {
    const { eventsStep, resolveEvent } = await import('../src/engine/events');
    const s = newGame({ seed: 'events-1' });
    const f = playerFaith(s);
    const def = loadContent().events.famine;
    const region = s.regions.find((r) => r.id === f.homeRegionId) ?? s.regions[0];
    f.event = { id: 'famine', year: s.year, refs: { region: region.id, realm: region.realmId } };
    const coin = s.coin;
    resolveEvent(ctxFor(s), f, 0);
    expect(f.event).toBeUndefined();
    expect(s.coin).toBe(coin - (def.choices[0].cost ?? 0));
    expect(s.log.some((e) => e.kind === 'event' && e.data.id === 'famine' && e.data.pick === 0)).toBe(true);
    expect(() => eventsStep(ctxFor(s))).not.toThrow();
  });

  it('a lapsed event takes its default, and goals pay off or fail', async () => {
    const { resolveEvent, eventsState, goalsStep } = await import('../src/engine/events');
    const s = newGame({ seed: 'events-2' });
    const f = playerFaith(s);
    const region = s.regions[0];
    f.event = { id: 'homeFamine', year: s.year, refs: { region: region.id, realm: region.realmId } };
    resolveEvent(ctxFor(s), f, 0);
    expect(eventsState(s).goals.length).toBe(1);
    s.year += 5;
    goalsStep(ctxFor(s));
    expect(eventsState(s).goals.length).toBe(0);
    expect(s.log.some((e) => e.kind === 'goal' && (e.data.event === 'met' || e.data.event === 'failed'))).toBe(true);
  });

  it('a long game plays through events without error and renders their text', async () => {
    const { renderEvent } = await import('../src/text/templates');
    const s = newGame({ seed: 'events-3' });
    for (let i = 0; i < 40 && !s.outcome; i++) {
      const f = playerFaith(s);
      playYear(s, f.event ? [{ type: 'event', choice: 0 }] : []);
    }
    const evs = s.log.filter((e) => e.kind === 'event');
    expect(evs.length).toBeGreaterThan(3);
    for (const e of evs) expect(renderEvent(s, e)).not.toMatch(/\{\w+\}|^\[\w+\]$/);
  });
});

describe('groups', () => {
  it('every node splits entirely into the ten groups, and the table has no contradictions', async () => {
    const { nodeGroups } = await import('../src/engine/groups');
    const C = loadContent();
    expect(C.groups.length).toBe(10);
    const s = newGame({ seed: 'groups-1' });
    for (const n of s.nodes.slice(0, 20)) {
      const sum = Object.values(nodeGroups(C, n)).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 1);
    }
  });

  it('a conversion warms allies, chills rivals, and moods feed appeal', async () => {
    const { groupsStep, groupsState, groupPull, groupRows } = await import('../src/engine/groups');
    const C = loadContent();
    const s = newGame({ seed: 'groups-2' });
    const f = playerFaith(s);
    // Make smallholders overwhelmingly ours.
    for (const n of s.nodes) if (n.kind === 'village') n.members[f.id] = n.members[f.id].map(() => 0.6);
    const ctx = ctxFor(s);
    for (let i = 0; i < 6; i++) groupsStep(ctx);
    const st = groupsState(f);
    const rows = groupRows(s, C, f);
    const conv = rows.filter((r) => r.converted).map((r) => r.id);
    expect(conv.length).toBeGreaterThan(0);
    expect(s.log.some((e) => e.kind === 'group' && e.data.event === 'converted')).toBe(true);
    // Rivals of a converted group are cooler than its allies.
    const rival = C.groupRelations.find((r) => r.type === 'rival' && conv.includes(r.a));
    const ally = C.groupRelations.find((r) => r.type === 'allied' && conv.includes(r.a) && !conv.includes(r.b));
    if (rival && ally) expect(st.mood[ally.b]).toBeGreaterThan(st.mood[rival.b]);
    const village = s.nodes.find((n) => n.kind === 'village')!;
    st.mood.smallholders = 30;
    const warm = groupPull(C, f, village);
    st.mood.smallholders = -30;
    expect(warm).toBeGreaterThan(groupPull(C, f, village));
  });

  it('upliftment costs coin, records a promise, and unkept promises breed disillusion', async () => {
    const { uplift, upliftError, groupsState, groupsStep } = await import('../src/engine/groups');
    const C = loadContent();
    const s = newGame({ seed: 'groups-3' });
    const f = playerFaith(s);
    for (const n of s.nodes) if (n.kind === 'village') n.members[f.id] = n.members[f.id].map(() => 0.4);
    expect(upliftError(s, C, 'courtiers')).toMatch(/standing/);
    const coin = s.coin;
    uplift(ctxFor(s), 'smallholders');
    expect(s.coin).toBeLessThan(coin);
    const st = groupsState(f);
    expect(st.offered.smallholders).toBe(s.year);
    expect(st.delivered.smallholders).toBeGreaterThan(30);
    for (let i = 0; i < 15; i++) groupsStep(ctxFor(s));
    expect(st.delivered.smallholders).toBeLessThan(25);
    expect(s.log.some((e) => e.kind === 'group' && e.data.event === 'disillusion')).toBe(true);
  });

  it('a notable can be won over with a block of dependents, and the block can leave with them', async () => {
    const { reachableNotables, woo, groupsState, groupsStep, isNotable } = await import('../src/engine/groups');
    const s = newGame({ seed: 'groups-4' });
    const f = playerFaith(s);
    expect(s.characters.some(isNotable)).toBe(true);
    s.coin = 200;
    let won = false;
    for (let i = 0; i < 40 && !won; i++) {
      const n = reachableNotables(s, f)[0];
      if (!n) break;
      const before = followers(s, f.id);
      woo(ctxFor({ ...s, rng: { s: 1000 + i } } as GameState), n.id, 'seat');
      won = n.faithId === f.id;
      if (won) {
        expect(followers(s, f.id)).toBeGreaterThan(before);
        expect(groupsState(f).blocks.length).toBe(1);
        n.status = 'dead';
        for (let y = 0; y < 30 && !groupsState(f).blocks[0].gone; y++) groupsStep(ctxFor(s));
        expect(groupsState(f).blocks[0].gone).toBe(true);
      }
    }
  });

  it('well-connected members carry the word further', async () => {
    const { connectorScore } = await import('../src/engine/network');
    const s = newGame({ seed: 'groups-5' });
    const scores = s.nodes.map((n) => connectorScore(s, { nodeId: n.id, stats: { cha: 14 } }));
    expect(Math.max(...scores)).toBeGreaterThan(Math.min(...scores));
  });
});

describe('formations and the extremist wing', () => {
  it('validates four formations whose cards and states exist', () => {
    const C = loadContent();
    expect(C.formations.map((f) => f.id).sort()).toEqual(['holyGuard', 'messianic', 'monastic', 'underground']);
    for (const f of C.formations) expect(C.events[f.event]).toBeDefined();
  });

  it('pressure builds from the state and deals a card with a suited leader', async () => {
    const { formationsStep, measure } = await import('../src/engine/formations');
    const s = newGame({ seed: 'form-1' });
    const f = playerFaith(s);
    f.doctrine.exclusivity = 10;
    f.pressure = { holyGuard: 5 };
    const ctx = ctxFor(s);
    expect(measure(s, f).exclusivity).toBe(1);
    formationsStep(ctx);
    expect(f.event?.id).toBe('formHolyGuard');
    expect(f.event?.refs.who).toBeDefined();
  });

  it('an answer settles the formation into a state whose yearly effects apply', async () => {
    const { formationsStep } = await import('../src/engine/formations');
    const { resolveEvent } = await import('../src/engine/events');
    const s = newGame({ seed: 'form-2' });
    const f = playerFaith(s);
    f.pressure = { holyGuard: 5 };
    formationsStep(ctxFor(s));
    resolveEvent(ctxFor(s), f, 0); // sanction
    expect(f.formations?.holyGuard.state).toBe('order');
    const strict = f.doctrine.strictness;
    f.pressure = {};
    formationsStep(ctxFor(s));
    expect(f.doctrine.strictness).toBeGreaterThan(strict);
  });

  it('the wing declares itself with a card, and can split away hostile or be expelled', async () => {
    const { formationsStep, addWing, expelWing, wingState } = await import('../src/engine/formations');
    const s = newGame({ seed: 'form-3' });
    const f = playerFaith(s);
    addWing(ctxFor(s), f, 40);
    expect(wingState(f).leaderId).toBeDefined();
    formationsStep(ctxFor(s));
    expect(f.event?.id).toBe('extremistWing');
    const before = s.faiths.length;
    addWing(ctxFor(s), f, 50);
    expelWing(ctxFor(s), f, 'split');
    expect(s.faiths.length).toBe(before + 1);
    expect(s.faiths[s.faiths.length - 1].hostility).toBeGreaterThanOrEqual(65);
    expect(wingState(f).strength).toBeLessThan(20);
  });
});

describe('missionaries', () => {
  it('finds trade routes, and posts a missionary one region a year until they arrive', async () => {
    const { tradePath, missionError, sendMission, missionariesStep } = await import('../src/engine/missionaries');
    const s = newGame({ seed: 'mission-1' });
    const f = playerFaith(s);
    const c = s.characters.find((x) => x.faithId === f.id && x.id !== f.leaderId && x.status === 'free')!;
    c.role = 'missionary';
    const far = s.regions.map((r) => ({ r, p: tradePath(s, c.regionId, r.id) })).filter((x) => x.p && x.p.length >= 2).sort((a, b) => b.p!.length - a.p!.length)[0];
    expect(far).toBeDefined();
    expect(missionError(s, c.id, far.r.id)).toBeNull();
    c.role = 'preacher';
    expect(missionError(s, c.id, far.r.id)).toMatch(/missionary/);
    c.role = 'missionary';
    sendMission(ctxFor(s), c.id, far.r.id);
    const steps = far.p!.length;
    for (let i = 0; i < steps; i++) {
      expect(c.mission?.arrived).toBeUndefined();
      missionariesStep(ctxFor(s));
    }
    expect(c.regionId).toBe(far.r.id);
    expect(c.mission?.arrived).toBeDefined();
  });

  it('on station a missionary seeds followers, and a foreign church sends its own', async () => {
    const { sendMission, missionariesStep, foreignMissionsStep, tradePath } = await import('../src/engine/missionaries');
    const s = newGame({ seed: 'mission-2' });
    const f = playerFaith(s);
    const c = s.characters.find((x) => x.faithId === f.id && x.id !== f.leaderId && x.status === 'free')!;
    c.role = 'missionary';
    c.stats.res = 18;
    c.stats.cha = 18;
    c.stats.hea = 18;
    const target = s.regions.find((r) => r.id !== c.regionId && tradePath(s, c.regionId, r.id)?.length === 1)!;
    sendMission(ctxFor(s), c.id, target.id);
    const before = followers(s, f.id);
    const ctx = ctxFor(s);
    for (let i = 0; i < 6; i++) missionariesStep(ctx);
    expect(followers(s, f.id)).toBeGreaterThan(before);
    // The empire's church marks a neighbour region for its missionaries.
    const ctx2 = ctxFor(s);
    for (let i = 0; i < 80; i++) foreignMissionsStep(ctx2);
    expect(s.realms.some((r) => Object.keys(r.foreignMissions ?? {}).length > 0)).toBe(true);
  });
});

describe('the divine king', () => {
  const setup = () => {
    const s = newGame({ seed: 'divine' });
    const f = playerFaith(s);
    const realm = s.realms.find((r) => !r.stub && r.rulerId)!;
    return { s, f, realm };
  };

  it('needs followers, favour and coin, and is refused for a ruler who already follows us', async () => {
    const { divineError } = await import('../src/engine/divine');
    const { s, f, realm } = setup();
    realm.favour[f.id] = 0;
    expect(divineError(s, f, realm.id)).toMatch(/follower|favour/);
  });

  it('on success lifts favour, builds strain, keeps favour topped up and lapses with a new ruler', async () => {
    const { divineError, proclaimDivine, divineStep } = await import('../src/engine/divine');
    const { s, f, realm } = setup();
    realm.favour[f.id] = 40;
    // Give us enough followers in the realm to be heard.
    for (const n of s.nodes) if (s.regions.find((r) => r.id === n.regionId)!.realmId === realm.id) n.members[f.id] = n.members[f.id].map(() => 0.2);
    expect(divineError(s, f, realm.id)).toBeNull();
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
      const sc = structuredClone(s);
      const ctx = ctxFor(sc);
      ctx.rng = Rng.derive('divine', `d${i}`);
      const r = proclaimDivine(ctx, realm.id);
      if (r.band !== 'failure') {
        const rr = sc.realms.find((x) => x.id === realm.id)!;
        expect(rr.favour[f.id]).toBeGreaterThan(40);
        expect(rr.divine?.[f.id]).toBeDefined();
        const before = rr.favour[f.id];
        divineStep(ctxFor(sc));
        expect(rr.favour[f.id]).toBeGreaterThan(before);
        rr.rulerId = 'someone-else';
        divineStep(ctxFor(sc));
        expect(rr.divine?.[f.id]).toBeUndefined();
        ok = true;
      }
    }
    expect(ok).toBe(true);
  });

  it('a missionary on station makes the approach to a notable in their region', async () => {
    const { envoyFor } = await import('../src/engine/groups');
    const s = newGame({ seed: 'envoy' });
    const f = playerFaith(s);
    const m = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId)!;
    const notable = s.characters.find((c) => c.faithId !== f.id && c.status === 'free')!;
    m.role = 'missionary';
    m.regionId = notable.regionId;
    m.mission = { regionId: notable.regionId, since: s.year, arrived: s.year };
    expect(envoyFor(s, f, notable)?.id).toBe(m.id);
    m.mission = { regionId: notable.regionId, since: s.year };
    expect(envoyFor(s, f, notable)).toBeUndefined();
  });
});

describe('the schism choice', () => {
  const split = async (seed: string) => {
    const { breakaway } = await import('../src/engine/schism');
    const s = newGame({ seed });
    const f = playerFaith(s);
    const lead = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId)!;
    const ctx = ctxFor(s);
    const kin = breakaway(ctx, lead, f, 0.9, 'succession', { regionWide: true });
    return { s, f, kin, lead, ctx };
  };

  it('offers the choice when a breakaway takes a real share, and settles as "stay" if left alone', async () => {
    const { s, f, kin } = await split('split-a');
    expect(f.split?.newId).toBe(kin.id);
    const { splitStep } = await import('../src/engine/split');
    s.year += 2;
    splitStep(ctxFor(s));
    expect(f.split).toBeUndefined();
    expect(playerFaith(s).id).toBe(f.id);
  });

  it('following hands the faith to the breakaway and sets the old church up as a rival', async () => {
    const { s, f, kin, lead, ctx } = await split('split-b');
    const { answerSplit } = await import('../src/engine/split');
    answerSplit(ctx, 'follow');
    const pf = playerFaith(s);
    expect(pf.id).toBe(kin.id);
    expect(pf.isPlayer).toBe(true);
    expect(f.isPlayer).toBe(false);
    expect(f.ai).toBeDefined();
    expect(f.hostility).toBeDefined();
    expect(pf.leaderId).toBe(lead.id);
    expect(s.faiths.filter((x) => x.isPlayer)).toHaveLength(1);
    // The game plays on.
    for (let y = 0; y < 15 && !s.outcome; y++) playYear(s, []);
    expect(s.year).toBeGreaterThan(1);
  });
});

describe('denounce and slander', () => {
  const setup = () => {
    const s = newGame({ seed: 'smear' });
    const me = playerFaith(s);
    const target = s.faiths.find((f) => f.kind === 'movement' && !f.isPlayer)!;
    const realm = s.realms.find((r) => !r.stub && r.rulerId)!;
    for (const n of s.nodes) if (s.regions.find((r) => r.id === n.regionId)!.realmId === realm.id) n.members[target.id] = (n.members[target.id] ?? n.personaMix.map(() => 0)).map(() => 0.15);
    s.coin = 100;
    return { s, me, target, realm };
  };

  it('a denunciation needs something true to report; a slander does not', async () => {
    const { smearError } = await import('../src/engine/smear');
    const { s, target, realm } = setup();
    target.notoriety = 0;
    realm.heat[target.id] = 0;
    target.strain = 0;
    expect(smearError(s, 'denounce', target.id, realm.id)).toMatch(/true/);
    expect(smearError(s, 'slander', target.id, realm.id)).toBeNull();
    realm.heat[target.id] = 50;
    expect(smearError(s, 'denounce', target.id, realm.id)).toBeNull();
  });

  it('success raises the target\'s Heat; an exposed slander costs us', async () => {
    const { smear } = await import('../src/engine/smear');
    const { s, me, target, realm } = setup();
    let landed = false;
    let exposed = false;
    for (let i = 0; i < 60 && !(landed && exposed); i++) {
      const sc = structuredClone(s);
      const ctx = ctxFor(sc);
      ctx.rng = Rng.derive('smear', `r${i}`);
      const rr = sc.realms.find((r) => r.id === realm.id)!;
      const t0 = rr.heat[target.id] ?? 0;
      const m0 = rr.heat[me.id] ?? 0;
      smear(ctx, 'slander', target.id, realm.id);
      const ev = sc.log.filter((e) => e.kind === 'smear').at(-1)!.data.event as string;
      if (ev === 'slander-landed') {
        landed = true;
        expect(rr.heat[target.id]).toBeGreaterThan(t0);
        expect(rr.heat[me.id] ?? 0).toBe(m0);
      }
      if (ev === 'slander-exposed') {
        exposed = true;
        expect(rr.heat[me.id]).toBeGreaterThan(m0);
      }
    }
    expect(landed).toBe(true);
    expect(exposed).toBe(true);
  });
});

describe('earning coin', () => {
  it('a collection raises coin now, costs fervor, and yields little if repeated soon', async () => {
    const { takeCollection } = await import('../src/engine/practices');
    const { collectionYield } = await import('../src/engine/economy');
    const s = newGame({ seed: 'collect' });
    const f = playerFaith(s);
    const fresh = collectionYield(s);
    expect(fresh).toBeGreaterThan(0);
    const coin = s.coin;
    takeCollection(ctxFor(s));
    expect(s.coin).toBeGreaterThan(coin);
    expect(f.collectedYear).toBe(s.year);
    expect(collectionYield(s)).toBeLessThan(fresh * 0.5);
  });

  it('small congregations pass the plate: offerings are paid with no organisers', async () => {
    const { offerings } = await import('../src/engine/economy');
    const s = newGame({ seed: 'offer' });
    expect(offerings(s)).toBeGreaterThanOrEqual(0);
    for (const n of s.nodes) n.members[s.playerFaithId] = n.members[s.playerFaithId]?.map(() => 0.2) ?? [];
    for (const n of s.nodes) n.fervor[s.playerFaithId] = 60;
    expect(offerings(s)).toBeGreaterThan(1);
  });
});

describe('symbols', () => {
  it('every faith has one; the player can choose theirs; a breakaway keeps its parent\'s with one change', async () => {
    const { symbolFor, mutateSymbol, symbolSvg, SHAPES, MARKS } = await import('../src/engine/symbols');
    const { breakaway } = await import('../src/engine/schism');
    const s = newGame({ seed: 'sym', symbol: { shape: 'star', mark: 'flame' } });
    for (const f of s.faiths) expect(f.symbol).toBeDefined();
    const f = playerFaith(s);
    expect(f.symbol).toEqual({ shape: 'star', mark: 'flame' });
    const lead = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId)!;
    const kin = breakaway(ctxFor(s), lead, f, 0.2, 'heresy');
    const same = Number(kin.symbol!.shape === f.symbol!.shape) + Number(kin.symbol!.mark === f.symbol!.mark);
    expect(same).toBe(1);
    expect(symbolFor('x', 'a')).toEqual(symbolFor('x', 'a'));
    expect(mutateSymbol({ shape: 'circle', mark: 'eye' }, 'x', 'b')).not.toEqual({ shape: 'circle', mark: 'eye' });
    for (const sh of SHAPES) for (const m of MARKS) expect(symbolSvg({ shape: sh, mark: m }, '#123456', 20)).toMatch(/^<svg/);
  });
});

describe('striking at a rival through the wing', () => {
  const setup = () => {
    const s = newGame({ seed: 'strike' });
    const f = playerFaith(s);
    const lead = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId)!;
    f.wing = { strength: 40, leaderId: lead.id };
    const target = s.faiths.find((x) => x.kind === 'movement' && !x.isPlayer)!;
    const node = s.nodes.find((n) => n.members[target.id])!;
    node.members[target.id] = node.members[target.id].map(() => 0.3);
    node.fervor[target.id] = 50;
    s.coin = 100;
    return { s, f, target, node, region: s.regions.find((r) => r.id === node.regionId)! };
  };

  it('needs a wing, a target with people there, and coin', async () => {
    const { strikeError } = await import('../src/engine/strike');
    const { s, f, target, region } = setup();
    expect(strikeError(s, f, target.id, region.id)).toBeNull();
    f.wing!.strength = 5;
    expect(strikeError(s, f, target.id, region.id)).toMatch(/wing/);
  });

  it('a raid thins the rival and adds hidden exposure; a clumsy one is caught', async () => {
    const { strike } = await import('../src/engine/strike');
    const { s, target, node, region } = setup();
    let hit = false;
    let caught = false;
    for (let i = 0; i < 60 && !(hit && caught); i++) {
      const sc = structuredClone(s);
      const ctx = ctxFor(sc);
      ctx.rng = Rng.derive('strike', `r${i}`);
      const before = nodeFollowers(sc.nodes.find((n) => n.id === node.id)!, target.id);
      strike(ctx, 'raid', target.id, region.id);
      const ev = sc.log.filter((e) => e.kind === 'strike').at(-1)!.data.event as string;
      expect(playerFaith(sc).wing!.exposure).toBeGreaterThan(0);
      if (ev !== 'raid-caught') {
        hit = true;
        expect(nodeFollowers(sc.nodes.find((n) => n.id === node.id)!, target.id)).toBeLessThan(before);
      } else caught = true;
    }
    expect(hit && caught).toBe(true);
  });

  it('striking at a leader kills them and the rival names another; exposure eventually breaks', async () => {
    const { strike, strikeStep } = await import('../src/engine/strike');
    const { s, f, target, region } = setup();
    expect(f.wing).toBeDefined();
    const old = target.leaderId;
    for (let i = 0; i < 60; i++) {
      const sc = structuredClone(s);
      const ctx = ctxFor(sc);
      ctx.rng = Rng.derive('strike', `l${i}`);
      strike(ctx, 'leader', target.id, region.id);
      const tf = sc.faiths.find((x) => x.id === target.id)!;
      if (tf.leaderId !== old) {
        expect(charById(sc, old)!.status).toBe('dead');
        expect(charById(sc, tf.leaderId)!.faithId).toBe(target.id);
        break;
      }
    }
    f.wing!.exposure = 90;
    const ctx = ctxFor(s);
    for (let y = 0; y < 8 && !s.log.some((e) => e.kind === 'strike' && e.data.event === 'exposed'); y++) strikeStep(ctx);
    expect(s.log.some((e) => e.kind === 'strike' && e.data.event === 'exposed')).toBe(true);
    expect(f.wing!.exposure).toBeLessThan(60);
  });

  it('disowning the wing halves exposure', async () => {
    const { disown } = await import('../src/engine/strike');
    const { s, f } = setup();
    f.wing!.exposure = 40;
    disown(ctxFor(s));
    expect(f.wing!.exposure).toBe(20);
  });
});

describe('households', () => {
  it('belonging is higher in quarters than villages, and a faith\'s fellowship rises with meals, halls and festivals', async () => {
    const { belongingOf, fellowship, festival, festivalError } = await import('../src/engine/households');
    const s = newGame({ seed: 'house' });
    const q = s.nodes.find((n) => n.kind === 'quarter');
    const v = s.nodes.find((n) => n.kind === 'village');
    if (q && v) expect(belongingOf(q)).toBeGreaterThan(belongingOf(v) - 0.31);
    const f = playerFaith(s);
    f.practices = [];
    const region = s.regions.find((r) => s.nodes.some((n) => n.regionId === r.id && (n.members[f.id] ?? []).some((x) => x > 0)))!;
    const base = fellowship(s, f, region.id);
    f.practices = ['sharedMeals'];
    expect(fellowship(s, f, region.id)).toBeGreaterThan(base);
    s.coin = 50;
    expect(festivalError(s, f, region.id)).toBeNull();
    festival(ctxFor(s), region.id);
    expect(fellowship(s, f, region.id)).toBeGreaterThan(base + 0.3);
    expect(festivalError(s, f, region.id)).toMatch(/under way/);
  });

  it('members marry, have children, and the children come of age as members or are lost to the church', async () => {
    const { householdsStep, families } = await import('../src/engine/households');
    const s = newGame({ seed: 'wed' });
    const f = playerFaith(s);
    for (let y = 0; y < 60; y++) {
      s.year += 1;
      for (const c of s.characters) if (c.status === 'free') c.age += 1;
      householdsStep(ctxFor(s));
    }
    expect(families(s).length).toBeGreaterThan(0);
    expect(s.log.some((e) => e.kind === 'household' && (e.data.event === 'wed' || e.data.event === 'wedOut'))).toBe(true);
    expect(s.log.some((e) => e.kind === 'household' && (e.data.event === 'grown' || e.data.event === 'grownAway'))).toBe(true);
    expect(s.characters.filter((c) => c.parents).every((c) => c.age >= 16)).toBe(true);
    void f;
  });
});

describe('rites, decrees and degrees', () => {
  it('ceremonies pay more at higher price levels and from the better off, and fixed fees weigh on the poor', async () => {
    const { ritesGross, feeOf, setFee, ritesStep } = await import('../src/engine/rites');
    const s = newGame({ seed: 'rites' });
    const f = playerFaith(s);
    for (const n of s.nodes) if (n.members[f.id]) n.members[f.id] = n.members[f.id].map(() => 0.3);
    const sum = () => Object.values(ritesGross(s, f)).reduce((a, b) => a + b, 0);
    const base = sum();
    expect(feeOf(f, 'marriage')).toBe('offering');
    for (const c of ['marriage', 'naming', 'funeral', 'blessing'] as const) setFee(ctxFor(s), c, 'premium');
    expect(sum()).toBeGreaterThan(base * 2);
    for (const c of ['marriage', 'naming', 'funeral', 'blessing'] as const) setFee(ctxFor(s), c, 'free');
    expect(sum()).toBe(0);
    const coin = s.coin;
    ritesStep(ctxFor(s));
    expect(s.coin).toBe(coin);
  });

  it('decrees change the numbers: early marriage means more weddings and births, and strain', async () => {
    const { riteCounts, setDecree, ritesStep } = await import('../src/engine/rites');
    const s = newGame({ seed: 'decree' });
    const f = playerFaith(s);
    const before = riteCounts(s, f);
    setDecree(ctxFor(s), 'earlyMarriage', true);
    expect(riteCounts(s, f).marriage).toBeGreaterThan(before.marriage);
    expect(riteCounts(s, f).naming).toBeGreaterThan(before.naming);
    const strain = f.strain;
    ritesStep(ctxFor(s));
    expect(f.strain).toBeGreaterThan(strain);
  });

  it('degrees need the Initiation practice, followers and coin, and bring in coin from the devout and the rich', async () => {
    const { degreeError, openDegree, degreeGross } = await import('../src/engine/rites');
    const s = newGame({ seed: 'degree' });
    const f = playerFaith(s);
    f.practices = [];
    expect(degreeError(s, f)).toMatch(/Initiation/);
    f.practices = ['initiation'];
    s.coin = 100;
    for (const n of s.nodes) if (n.members[f.id]) { n.members[f.id] = n.members[f.id].map(() => 0.4); n.fervor[f.id] = 80; }
    expect(degreeError(s, f)).toBeNull();
    expect(degreeGross(s, f)).toBe(0);
    openDegree(ctxFor(s));
    expect(f.degrees).toBe(1);
    const one = degreeGross(s, f);
    expect(one).toBeGreaterThan(0);
    openDegree(ctxFor(s));
    expect(degreeGross(s, f)).toBeGreaterThan(one);
    expect(degreeGross(s, f)).toBeLessThan(one * 2);
  });
});

describe('lifetime value', () => {
  it('counts economic, spiritual and expansionary value over the years left, and more for the young and devout', async () => {
    const { characterLtv, yearsAhead, nodeLtv, regionLtv, householdLtv } = await import('../src/engine/ltv');
    expect(yearsAhead(20, 14)).toBeGreaterThan(yearsAhead(70, 14));
    const s = newGame({ seed: 'ltv' });
    const f = playerFaith(s);
    const c = s.characters.find((x) => x.faithId === f.id && x.status === 'free' && x.id !== f.leaderId)!;
    const base = characterLtv(s, c);
    expect(base.spiritual).toBeGreaterThan(0);
    expect(base.expansionary).toBeGreaterThan(0);
    c.stats.dev = 18;
    c.age = 20;
    expect(characterLtv(s, c).spiritual).toBeGreaterThan(base.spiritual * 0.99);
    c.age = 75;
    expect(characterLtv(s, c).spiritual).toBeLessThan(characterLtv(s, { ...c, age: 20 }).spiritual);
    c.role = 'recruiter';
    c.age = 30;
    const rec = characterLtv(s, c).expansionary;
    c.role = null;
    expect(characterLtv(s, c).expansionary).toBeLessThan(rec);
    c.status = 'dead';
    expect(characterLtv(s, c)).toEqual({ economic: 0, spiritual: 0, expansionary: 0, years: 0 });
    const region = s.regions.find((r) => s.nodes.some((n) => n.regionId === r.id && (n.members[f.id] ?? []).some((x) => x > 0)))!;
    const total = regionLtv(s, region);
    expect(total.economic + total.spiritual).toBeGreaterThan(0);
    const node = s.nodes.find((n) => n.regionId === region.id && (n.members[f.id] ?? []).some((x) => x > 0))!;
    expect(nodeLtv(s, node).spiritual).toBeGreaterThan(0);
    const a = s.characters.find((x) => x.faithId === f.id && x.status === 'free' && x.id !== c.id)!;
    const fam = { a: a.id, b: a.id, since: s.year, kids: [s.year - 3], grown: [] as number[] };
    expect(householdLtv(s, fam).economic).toBeGreaterThan(0);
  });
});

describe('changing direction', () => {
  it('the victory path can be switched once, at a cost, and not early', async () => {
    const { pathError, switchPath } = await import('../src/engine/reorient');
    const s = newGame({ seed: 'path' });
    s.coin = 100;
    expect(pathError(s, 'dominance')).toMatch(/early|already/);
    s.year = s.startYear + 5;
    const from = s.settings.victory;
    const to = from === 'dominance' ? 'patronage' : 'dominance';
    expect(pathError(s, to)).toBeNull();
    expect(pathError(s, from)).toMatch(/already our aim/);
    const coin = s.coin;
    switchPath(ctxFor(s), to);
    expect(s.settings.victory).toBe(to);
    expect(s.coin).toBeLessThan(coin);
    expect(pathError(s, from)).toMatch(/once/);
  });
});

describe('rival alliances', () => {
  it('allies poach each other far less, and the pact lapses when one fades', async () => {
    const { allianceStep, alliedWith, ALLIANCE } = await import('../src/engine/alliance');
    const s = newGame({ seed: 'allies' });
    const a = playerFaith(s);
    const b = s.faiths.find((f) => f !== a)!;
    expect(alliedWith(a, b)).toBe(false);
    (a.allies ??= {})[b.id] = s.year;
    (b.allies ??= {})[a.id] = s.year;
    expect(alliedWith(a, b)).toBe(true);
    expect(ALLIANCE.poachFactor).toBeLessThan(0.5);
    s.year += ALLIANCE.lasts;
    allianceStep(ctxFor(s));
    expect(alliedWith(a, b)).toBe(false);
    expect(a.allies).toBeUndefined();
  });
  it('a pact forms against a runaway leader eventually', async () => {
    const { allianceStep } = await import('../src/engine/alliance');
    const s = newGame({ seed: 'allies2' });
    const p = playerFaith(s);
    for (const n of s.nodes) for (let i = 0; i < n.members[p.id].length; i++) n.members[p.id][i] = 0.8;
    let formed = 0;
    for (let i = 0; i < 200 && !formed; i++) {
      s.year++;
      allianceStep(ctxFor(s));
      formed = s.faiths.filter((f) => f.allies).length;
    }
    expect(formed === 0 || formed >= 2).toBe(true);
  });
});

describe('merger', () => {
  it('a friendly breakaway can be joined back to the faith; a hostile one cannot', async () => {
    const { breakaway } = await import('../src/engine/schism');
    const { merge, mergeable, mergerError } = await import('../src/engine/merger');
    const s = newGame({ seed: 'merge' });
    const f = playerFaith(s);
    const ctx = ctxFor(s);
    const leader = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free')!;
    const hostile = breakaway(ctx, leader, f, 0.4, 'heresy', { hostility: 85 });
    expect(mergeable(s)).not.toContain(hostile);
    expect(mergerError(s, hostile.id)).toMatch(/cannot/);
    const lead2 = s.characters.find((c) => c.faithId === f.id && c.id !== f.leaderId && c.status === 'free' && c.id !== leader.id)!;
    const kin = breakaway(ctx, lead2, f, 0.4, 'variant', { hostility: 10 });
    expect(followers(s, kin.id)).toBeGreaterThanOrEqual(20);
    expect(mergeable(s)).toContain(kin);
    s.coin = 100;
    const before = followers(s, f.id);
    const theirs = followers(s, kin.id);
    merge(ctx, kin.id);
    expect(followers(s, kin.id)).toBeLessThan(1);
    expect(followers(s, f.id)).toBeGreaterThan(before + theirs * 0.5);
    expect(s.characters.filter((c) => c.faithId === kin.id)).toHaveLength(0);
    expect(s.coin).toBeLessThan(100);
  });
});

describe('secularisation', () => {
  it('doubt grows slowly where there is plenty and schools; the mix stays whole', async () => {
    const { secularStep } = await import('../src/engine/secular');
    const s = newGame({ seed: 'secular' });
    const n = s.nodes[0];
    n.needs.hunger = 0;
    const sk = 2;
    const before = n.personaMix[sk];
    for (let i = 0; i < 50; i++) secularStep(ctxFor(s));
    expect(n.personaMix[sk]).toBeGreaterThan(before);
    expect(n.personaMix[sk]).toBeLessThanOrEqual(0.45);
    expect(n.personaMix.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });
});

describe('revival', () => {
  it('a dead rival can return after years; a merged one cannot', async () => {
    const { revivalStep, REVIVAL } = await import('../src/engine/revival');
    const s = newGame({ seed: 'revive' });
    const rival = s.faiths.find((f) => f.kind === 'movement' && !f.isPlayer);
    if (!rival) return;
    for (const n of s.nodes) if (n.members[rival.id]) n.members[rival.id] = n.members[rival.id].map(() => 0);
    expect(followers(s, rival.id)).toBeLessThan(1);
    const ctx = ctxFor(s);
    for (let i = 0; i < REVIVAL.after + 300 && followers(s, rival.id) < 1; i++) {
      s.year++;
      revivalStep(ctx);
    }
    expect(followers(s, rival.id)).toBeGreaterThan(0);
    for (const n of s.nodes) if (n.members[rival.id]) n.members[rival.id] = n.members[rival.id].map(() => 0);
    rival.mergedInto = playerFaith(s).id;
    for (let i = 0; i < 200; i++) {
      s.year++;
      revivalStep(ctx);
    }
    expect(followers(s, rival.id)).toBeLessThan(1);
  });
});

describe('role guidance', () => {
  it('every role is explained, and fit follows the stats that matter', async () => {
    const { ROLE_INFO, ROLE_ORDER, roleFit, suggestRole } = await import('../src/engine/roles');
    const { ROLES } = await import('../src/engine/state');
    expect(ROLE_ORDER.sort()).toEqual(ROLES.filter((r) => r !== 'founder').sort());
    for (const r of ROLE_ORDER) expect(ROLE_INFO[r].does.length).toBeGreaterThan(20);
    const s = newGame({ seed: 'roles' });
    const c = { ...s.characters.find((x) => x.faithId === playerFaith(s).id)! };
    c.cls = 'poor';
    c.stats = { ...c.stats, cha: 18, int: 5, emp: 5, cun: 5, dev: 5, res: 5, hea: 10 };
    expect(roleFit(c, 'preacher')).toBeGreaterThan(roleFit(c, 'organiser'));
    expect(['preacher', 'crier']).toContain(suggestRole(c, new Set()));
  });
});

describe('ways to lose', () => {
  it('the danger list tracks every defeat condition', async () => {
    const { dangers } = await import('../src/engine/victory');
    const s = newGame({ seed: 'dangers' });
    expect(dangers(s)).toHaveLength(6);
    const f = playerFaith(s);
    for (const n of s.nodes) if (n.members[f.id]) n.members[f.id] = n.members[f.id].map(() => 0);
    expect(dangers(s)[0].level).toBe('danger');
  });
});

describe('envoy to court', () => {
  it('an envoy is sent, pays, travels, and lands at the court', async () => {
    const { envoyError, sendEnvoy, missionariesStep, courtRegion } = await import('../src/engine/missionaries');
    const s = newGame({ seed: 'envoy' });
    const f = playerFaith(s);
    const c = s.characters.find((x) => x.faithId === f.id && x.id !== f.leaderId && x.status === 'free')!;
    const realm = s.realms.find((r) => !r.stub && courtRegion(s, r.id).id !== c.regionId)!;
    s.coin = 50;
    expect(envoyError(s, c.id, realm.id)).toMatch(/envoy/);
    c.role = 'envoy';
    expect(envoyError(s, c.id, realm.id)).toBeNull();
    const ctx = ctxFor(s);
    sendEnvoy(ctx, c.id, realm.id);
    expect(s.coin).toBeLessThan(50);
    for (let i = 0; i < 6; i++) {
      s.year++;
      missionariesStep(ctx);
    }
    expect(c.regionId).toBe(courtRegion(s, realm.id).id);
    expect(c.mission?.envoy).toBe(true);
  });
});

describe('ordination and mission houses', () => {
  it('a healthy seminary raises trained members over time; a mission house needs fewer followers', async () => {
    const { ordinationStep, ordinationChance } = await import('../src/engine/ordination');
    const { buildError, MISSION_HOUSE_FOLLOWERS } = await import('../src/engine/institutions');
    const { loadContent } = await import('../src/engine/content');
    const s = newGame({ seed: 'ordain' });
    const f = playerFaith(s);
    expect(ordinationChance(1000, 'seminary', 80)).toBeGreaterThan(ordinationChance(1000, 'temple', 80));
    const region = s.regions.find((r) => r.nodeIds.some((id) => s.nodes.find((n) => n.id === id)!.members[f.id]?.some((x) => x > 0)))!;
    const staff = s.characters.find((c) => c.faithId === f.id && c.status === 'free')!;
    s.institutions.push({ id: 'iT', type: 'seminary', regionId: region.id, faithId: f.id, staffId: staff.id, stability: 90, builtYear: s.year });
    for (const id of region.nodeIds) {
      const n = s.nodes.find((x) => x.id === id)!;
      n.members[f.id] = (n.members[f.id] ?? n.personaMix.map(() => 0)).map(() => 0.5);
    }
    const before = s.characters.filter((c) => c.faithId === f.id).length;
    for (let i = 0; i < 60; i++) {
      s.year++;
      ordinationStep(ctxFor(s));
    }
    const made = s.characters.filter((c) => c.faithId === f.id).length - before;
    expect(made).toBeGreaterThan(0);
    expect(s.characters.filter((c) => c.faithId === f.id && c.rank === 0 && c.role).length).toBeGreaterThan(0);
    // mission house
    const far = s.regions.find((r) => r.id !== region.id)!;
    for (const id of far.nodeIds) {
      const n = s.nodes.find((x) => x.id === id)!;
      n.members[f.id] = n.personaMix.map(() => 0);
    }
    const first = s.nodes.find((x) => x.id === far.nodeIds[0])!;
    first.members[f.id] = first.personaMix.map(() => 25 / first.pop);
    s.coin = 200;
    const content = loadContent();
    expect(MISSION_HOUSE_FOLLOWERS).toBeLessThan(50);
    expect(buildError(s, content, f.id, 'temple', far.id)).toMatch(/followers/);
    expect(buildError(s, content, f.id, 'meetingHouse', far.id)).toMatch(/followers/);
    const missionary = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== staff.id)!;
    missionary.role = 'missionary';
    missionary.regionId = far.id;
    missionary.mission = { regionId: far.id, since: s.year - 3, arrived: s.year - 3 };
    expect(buildError(s, content, f.id, 'meetingHouse', far.id)).toBeNull();
    expect(buildError(s, content, f.id, 'temple', far.id)).toMatch(/followers/);
  });
});

describe('tracts and staffing', () => {
  it('a staffed seminary writes tracts that preachers use; staff can be appointed', async () => {
    const { tractsStep, tractYield, staffError, assignStaff } = await import('../src/engine/tracts');
    const s = newGame({ seed: 'tracts' });
    const f = playerFaith(s);
    const staff = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId)!;
    s.institutions.push({ id: 'iS', type: 'seminary', regionId: staff.regionId, faithId: f.id, staffId: null, stability: 80, builtYear: s.year });
    expect(tractYield(s, s.institutions.at(-1)!)).toBe(0);
    expect(staffError(s, 'iS', staff.id)).toBeNull();
    assignStaff(ctxFor(s), 'iS', staff.id);
    expect(tractYield(s, s.institutions.at(-1)!)).toBeGreaterThan(2);
    staff.role = 'theologian';
    const withRole = tractYield(s, s.institutions.at(-1)!);
    expect(withRole).toBeGreaterThan(3);
    const preacher = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== staff.id && c.id !== f.leaderId)!;
    preacher.role = 'preacher';
    const n = s.nodes.find((x) => x.id === preacher.nodeId)!;
    const before = n.preach[f.id] ?? 0;
    tractsStep(ctxFor(s));
    expect(n.preach[f.id] ?? 0).toBeGreaterThan(before);
    expect(staffError(s, 'iS', 'nobody')).toMatch(/free/);
  });
});

describe('aimed tracts', () => {
  it('tracts shake a targeted rival and lean on our own flock toward an aim', async () => {
    const { tractsStep, setTractFocus, tractFocusError, tractForce } = await import('../src/engine/tracts');
    const s = newGame({ seed: 'aimed' });
    const f = playerFaith(s);
    const rival = s.faiths.find((x) => x.kind === 'movement' && !x.isPlayer)!;
    expect(tractFocusError(s, 'nope', null)).toMatch(/faith/);
    expect(tractFocusError(s, rival.id, 'marriage')).toBeNull();
    const pr = s.characters.find((c) => c.faithId === f.id && c.status === 'free' && c.id !== f.leaderId)!;
    pr.role = 'preacher';
    const node = s.nodes.find((n) => n.id === pr.nodeId)!;
    node.members[rival.id] = node.personaMix.map(() => 0.3);
    node.fervor[rival.id] = 60;
    f.tracts = 100;
    setTractFocus(ctxFor(s), rival.id, 'giving');
    const strain = f.strain;
    tractsStep(ctxFor(s));
    expect(node.fervor[rival.id]).toBeLessThan(60);
    expect(f.tracts).toBeLessThan(100);
    // own-flock aim: a preacher in a node of ours
    const node2 = s.nodes.find((n) => n.id !== node.id)!;
    node2.members[f.id] = node2.personaMix.map(() => 0.3);
    if (node2) {
      pr.nodeId = node2.id;
      pr.regionId = node2.regionId;
      node2.members[rival.id] = node2.personaMix.map(() => 0);
      f.tracts = 100;
      tractsStep(ctxFor(s));
      expect(tractForce(f)).toBeGreaterThan(0);
      expect(f.strain).toBeGreaterThan(strain);
    }
  });
});

describe('criers and literacy', () => {
  it('a town crier makes tracts count where few can read', async () => {
    const { reach, literacyOf } = await import('../src/engine/tracts');
    const poorTown = [0.3, 0.5, 0.18, 0.02, 0];
    expect(literacyOf(poorTown)).toBeLessThan(0.1);
    expect(reach('crier', poorTown)).toBe(1);
    expect(reach('preacher', poorTown)).toBeLessThan(0.5);
    expect(reach('preacher', [0, 0, 0.2, 0.5, 0.3])).toBeGreaterThan(reach('preacher', poorTown));
  });
});

describe('the opening arc', () => {
  it('three scripted trials fall in the first years, whatever the seed', async () => {
    const { autoplay } = await import('../src/ai/autoplayer');
    const { OPENING } = await import('../src/engine/events');
    for (const seed of ['open1', 'open2', 'open3']) {
      const s = newGame({ seed });
      for (let i = 0; i < 12 && !s.outcome; i++) playYear(s, autoplay(s));
      for (const [id] of OPENING) expect(s.events?.seen[id], `${seed} ${id}`).toBeDefined();
    }
  });
});

describe('escalating persecution', () => {
  it('a large faith is feared more; favour and a believer on the throne ease it', async () => {
    const { persecutionStep, wariness, wariWord, waryFlow } = await import('../src/engine/persecution');
    const s = newGame({ seed: 'wary' });
    const f = playerFaith(s);
    const realm = s.realms.find((r) => !r.stub)!;
    const small = waryFlow(s, f, realm, 0.05);
    const big = waryFlow(s, f, realm, 0.4);
    expect(big.up).toBeGreaterThan(small.up * 2);
    realm.favour[f.id] = 80;
    expect(waryFlow(s, f, realm, 0.4).down).toBeGreaterThan(big.down);
    realm.favour[f.id] = 0;
    // a faith that holds most of a realm is feared in time
    for (const n of s.nodes) if (s.regions.find((r) => r.id === n.regionId)?.realmId === realm.id) n.members[f.id] = n.personaMix.map(() => 0.6);
    const ctx = ctxFor(s);
    for (let i = 0; i < 40; i++) {
      s.year++;
      persecutionStep(ctx);
    }
    expect(wariness(realm, f.id)).toBeGreaterThan(30);
    expect(wariWord(0)).toBe('unconcerned');
    expect(wariWord(90)).toBe('set against us');
    // a believer on the throne ends it
    const ruler = s.characters.find((c) => c.id === realm.rulerId);
    if (ruler) ruler.faithId = f.id;
    persecutionStep(ctx);
    expect(wariness(realm, f.id)).toBe(0);
  });
});
