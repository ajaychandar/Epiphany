import { describe, expect, it } from 'vitest';
import { Rng, hashSeed } from '../src/engine/rng';
import { bandFor, check } from '../src/engine/dice';

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = Rng.fromSeed('vael');
    const b = Rng.fromSeed('vael');
    const xs = Array.from({ length: 50 }, () => a.next());
    const ys = Array.from({ length: 50 }, () => b.next());
    expect(xs).toEqual(ys);
  });
  it('differs across seeds and stays in [0,1)', () => {
    const a = Rng.fromSeed(1);
    const b = Rng.fromSeed(2);
    expect(a.next()).not.toEqual(b.next());
    for (let i = 0; i < 10000; i++) {
      const v = a.next();
      expect(v >= 0 && v < 1).toBe(true);
    }
  });
  it('resumes from stored state', () => {
    const a = Rng.fromSeed('x');
    a.next();
    const copy = new Rng({ ...a.state });
    expect(copy.next()).toEqual(a.next());
  });
  it('int covers bounds', () => {
    const r = Rng.fromSeed(7);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(r.int(1, 20));
    expect([...seen].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });
  it('hashSeed is stable', () => {
    expect(hashSeed('abc')).toEqual(hashSeed('abc'));
  });
});

describe('dice', () => {
  it('bands match the spec', () => {
    expect(bandFor(10)).toBe('triumph');
    expect(bandFor(9)).toBe('success');
    expect(bandFor(0)).toBe('success');
    expect(bandFor(-1)).toBe('partial');
    expect(bandFor(-5)).toBe('partial');
    expect(bandFor(-6)).toBe('failure');
  });
  it('check returns consistent totals', () => {
    const r = Rng.fromSeed(3);
    const c = check(r, 2, 12);
    expect(c.total).toBe(c.roll + 2);
    expect(c.margin).toBe(c.total - 12);
  });
});
