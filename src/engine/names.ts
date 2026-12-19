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

/** List styles: fill a format from the style's lists. */
function fromLists(rng: Rng, style: NameStyle, format: string, gender?: 'f' | 'm'): string {
  const given = gender === 'f' ? style.givenF! : gender === 'm' ? style.givenM! : rng.chance(0.5) ? style.givenF! : style.givenM!;
  const out = format
    .replace('{given}', rng.pick(given))
    .replace('{family}', rng.pick(style.family!))
    .replace('{root}', rng.pick(style.placeRoots!))
    .replace('{saint}', style.saints?.length ? rng.pick(style.saints) : rng.pick(style.givenM!));
  // Tidy a doubled vowel at a join (Surya + abad), and a root that repeats its suffix (Mont + mont).
  return out.replace(/([a-z])aa/g, '$1a').replace(/\b(\p{Lu}\p{Ll}{2,})\1\b/giu, '$1');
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

  person(style: NameStyle, gender?: 'f' | 'm'): string {
    if (style.givenF) return this.unique(() => fromLists(this.rng, style, style.personFormat!, gender));
    return this.unique(() => fromPattern(this.rng, style, this.rng.pick(style.personPatterns)));
  }

  place(style: NameStyle): string {
    if (style.placeFormats) return this.unique(() => fromLists(this.rng, style, this.rng.pick(style.placeFormats!)));
    return this.unique(() => {
      const base = fromPattern(this.rng, style, this.rng.pick(style.placePatterns));
      const suffix = style.placeSuffixes.length && this.rng.chance(0.5) ? this.rng.pick(style.placeSuffixes) : '';
      return base + suffix;
    });
  }

  word(style: NameStyle): string {
    if (style.placeRoots) return this.rng.pick(style.placeRoots);
    return fromPattern(this.rng, style, 'OMC');
  }

  faith(style: NameStyle, word?: string): string {
    const w = word ?? this.word(style);
    return this.unique(() => this.rng.pick(style.faithPatterns).replace('{word}', w));
  }
}
