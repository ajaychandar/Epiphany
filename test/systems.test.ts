import { describe, expect, it } from 'vitest';
import { accuse, investigate } from '../src/engine/agents';
import { loadContent } from '../src/engine/content';
import { newScratch, type Ctx } from '../src/engine/ctx';
import { poachStep } from '../src/engine/growth';
import { build, institutionsStep } from '../src/engine/institutions';
import { newGame, playYear } from '../src/engine/loop';
import { successionStep } from '../src/engine/generations';
import { Rng } from '../src/engine/rng';
import { charById, nodeFollowers, playerFaith, type GameState } from '../src/engine/state';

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
  it('a cruel ruler facing a big, visible movement prefers crackdown over tolerance', async () => {
    const { rulerView } = await import('../src/ai/utility');
    const s = newGame({ seed: 'ruler' });
    const f = playerFaith(s);
    const vael = s.realms.find((r) => r.id === 'vael')!;
    const calm = rulerView(s, loadContent(), vael, f);
    for (const n of s.nodes) if (s.regions.find((g) => g.id === n.regionId)!.realmId === 'vael') n.members[f.id] = n.members[f.id].map((x, i) => x + (i % 3 === 0 ? 0.08 : 0.03));
    charById(s, vael.rulerId!)!.dark.ruth = 19;
    const angry = rulerView(s, loadContent(), vael, f);
    expect(angry.threat).toBeGreaterThan(calm.threat);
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
