import { describe, expect, it } from 'vitest';
import { loadContent, validateRealms, validateCampaign } from '../src/engine/content';
import { components } from '../src/engine/network';
import { followers } from '../src/engine/state';
import { createGame } from '../src/engine/world';

describe('content', () => {
  it('loads and validates', () => {
    const c = loadContent();
    expect(c.realms.length).toBe(5);
    expect(c.realms.flatMap((r) => r.regions).length).toBe(12);
  });
  it('rejects malformed content with a readable message', () => {
    expect(() => validateRealms({ realms: [{ id: 'x' }] })).toThrow(/realms\[0\]\.name/);
    const realms = loadContent().realms;
    const bad = structuredClone(loadContent().campaign) as any;
    bad.cast[0].stats.cha = 40;
    expect(() => validateCampaign(bad, realms)).toThrow(/cha/);
  });
});

describe('world', () => {
  it('is reproducible from a seed', () => {
    const a = createGame({ seed: 'abc' });
    const b = createGame({ seed: 'abc' });
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
    const c = createGame({ seed: 'abd' });
    expect(c.nodes.map((n) => n.name)).not.toEqual(a.nodes.map((n) => n.name));
  });
  it('has ~60 nodes in one connected network', () => {
    const s = createGame({ seed: 'net' });
    expect(s.nodes.length).toBeGreaterThanOrEqual(55);
    expect(s.nodes.length).toBeLessThanOrEqual(65);
    expect(components(s)).toBe(1);
    for (const n of s.nodes) {
      expect(n.personaMix.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
      expect(n.classMix.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    }
  });
  it('seeds the campaign cast and followers', () => {
    const s = createGame({ seed: 'cast' });
    expect(s.characters.find((c) => c.id === 'ilsar')?.faithId).toBe('waking');
    expect(s.faiths.find((f) => f.isPlayer)?.leaderId).toBe('ilsar');
    expect(Math.round(followers(s, 'waking'))).toBe(130);
    expect(s.realms.every((r) => r.rulerId)).toBe(true);
  });
});
