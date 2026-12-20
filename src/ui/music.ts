// Procedural music: a quiet drone with slow bell notes from a minor pentatonic scale, made with WebAudio.
// Fully offline, off by default, and only starts from a click (browsers refuse sound before that).

const KEY = 'epiphany.music';
const SCALE = [0, 3, 5, 7, 10, 12, 15];
const ROOT = 110;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let timer: number | undefined;
let on = false;

export function musicWanted(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

function remember(v: boolean) {
  try {
    localStorage.setItem(KEY, v ? 'on' : 'off');
  } catch {
    /* ignore */
  }
}

export function musicOn(): boolean {
  return on;
}

function tone(freq: number, start: number, len: number, vol: number, type: OscillatorType) {
  if (!ctx || !master) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(vol, start + len * 0.2);
  g.gain.exponentialRampToValueAtTime(0.0001, start + len);
  o.connect(g).connect(master);
  o.start(start);
  o.stop(start + len + 0.1);
}

function phrase() {
  if (!ctx || !on) return;
  const t = ctx.currentTime + 0.05;
  tone(ROOT, t, 9, 0.05, 'sine');
  tone(ROOT * 1.5, t, 9, 0.025, 'sine');
  const n = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const deg = SCALE[Math.floor(Math.random() * SCALE.length)];
    tone(ROOT * 2 * 2 ** (deg / 12), t + 0.8 + i * (1.2 + Math.random() * 1.5), 4, 0.03, 'triangle');
  }
  timer = window.setTimeout(phrase, 8000);
}

export function setMusic(v: boolean) {
  remember(v);
  if (v === on) return;
  on = v;
  if (v) {
    try {
      ctx ??= new AudioContext();
      master ??= (() => {
        const g = ctx!.createGain();
        g.gain.value = 0.8;
        g.connect(ctx!.destination);
        return g;
      })();
      void ctx.resume();
      phrase();
    } catch {
      on = false;
    }
  } else {
    window.clearTimeout(timer);
    void ctx?.suspend();
  }
}
