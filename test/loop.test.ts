import { describe, expect, it } from 'vitest';
import { autoplay } from '../src/ai/autoplayer';
import { newGame, playYear } from '../src/engine/loop';
import { followers } from '../src/engine/state';
import { renderEvent } from '../src/text/templates';

function run(seed: string, years: number) {
  const s = newGame({ seed });
  for (let i = 0; i < years && !s.outcome; i++) playYear(s, autoplay(s));
  return s;
}

describe('loop', () => {
  it('replays identically from a seed', () => {
    expect(JSON.stringify(run('replay', 25))).toEqual(JSON.stringify(run('replay', 25)));
  });
  it('survives a save/load round trip mid-game', () => {
    const a = run('saves', 10);
    const b = JSON.parse(JSON.stringify(a));
    for (let i = 0; i < 10; i++) {
      playYear(a, autoplay(a));
      playYear(b, autoplay(b));
    }
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
  });
  it('keeps follower shares in range and renders every event', () => {
    const s = run('sanity', 30);
    for (const n of s.nodes) for (const m of Object.values(n.members)) for (const x of m) expect(x >= 0 && x <= 1).toBe(true);
    expect(followers(s, s.playerFaithId)).toBeGreaterThanOrEqual(0);
    for (const ev of s.log) expect(renderEvent(s, ev)).not.toMatch(/^\[\w+\]$|\{\w+\}/);
  });
});
