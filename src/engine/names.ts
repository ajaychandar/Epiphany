// Procedural names from per-realm naming styles (content/names/*.json).

import type { NameStyle } from './content';
import type { Rng } from './rng';

function fromPattern(rng: Rng, style: NameStyle, pattern: string): string {
  let out = '';
  for (const ch of pattern) {
    if (ch === 'O') out += rng.pick(style.onsets);
    else if (ch === 'M') out += rng.pick(style.middles);
    else if (ch === 'C') out += rng.pick(style.codas);
  }
  // Tidy doubled vowels and triple consonants produced by joins.
  out = out.replace(/([aeiou])\1+/gi, '$1').replace(/([^aeiou\s])\1\1+/gi, '$1$1');
  return out.charAt(0).toUpperCase() + out.slice(1).toLowerCase();
}

export class NameGen {
  private used = new Set<string>();
  constructor(private rng: Rng) {}

  reserve(name: string) {
    this.used.add(name);
  }

  private unique(make: () => string): string {
    for (let i = 0; i < 40; i++) {
      const n = make();
      if (n.length >= 3 && !this.used.has(n)) {
        this.used.add(n);
        return n;
      }
    }
    const n = `${make()} ${this.used.size}`;
    this.used.add(n);
    return n;
  }

  person(style: NameStyle): string {
    return this.unique(() => fromPattern(this.rng, style, this.rng.pick(style.personPatterns)));
  }

  place(style: NameStyle): string {
    return this.unique(() => {
      const base = fromPattern(this.rng, style, this.rng.pick(style.placePatterns));
      const suffix = style.placeSuffixes.length && this.rng.chance(0.5) ? this.rng.pick(style.placeSuffixes) : '';
      return base + suffix;
    });
  }

  word(style: NameStyle): string {
    return fromPattern(this.rng, style, 'OMC');
  }

  faith(style: NameStyle, word?: string): string {
    const w = word ?? this.word(style);
    return this.unique(() => this.rng.pick(style.faithPatterns).replace('{word}', w));
  }
}
