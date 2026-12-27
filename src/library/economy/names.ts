/** Names in the manner of the map's own cultures, by a chain of letter pairs, as Azgaar makes them. */
import { capitalize } from '../numeric/collections';
import { Random } from '../numeric/random';
import type { AzgaarDocument } from '../world/azgaar';
import type { Settings } from '../world/types';

export class NameGenerator {
  private readonly words: Set<string>;
  private readonly min: number;
  private readonly max: number;
  private readonly chain = new Map<string, string[]>();

  public constructor(base: Settings) {
    const words = String(base.b ?? '').split(',').map((w) => w.trim().toLowerCase()).filter((w) => /^\p{L}+$/u.test(w));
    this.words = new Set(words);
    this.min = Math.trunc(Number(base.min) || 4);
    this.max = Math.trunc(Number(base.max) || 10);
    for (const word of words) {
      const padded = `^^${word}$`;
      for (let i = 0; i < padded.length - 2; i += 1) {
        const pair = padded.slice(i, i + 2);
        const next = this.chain.get(pair);
        if (next) next.push(padded[i + 2]);
        else this.chain.set(pair, [padded[i + 2]]);
      }
    }
  }

  /** A new name of at most `limit` letters. */
  public name(random: Random, limit?: number): string {
    const top = limit ? Math.min(this.max, limit) : this.max;
    if (this.chain.size === 0) return `Trader ${random.int(100, 999)}`;
    let out = '';
    for (let attempt = 0; attempt < 50; attempt += 1) {
      out = '';
      let pair = '^^';
      while (out.length < top) {
        const next = random.choice(this.chain.get(pair) ?? ['$']);
        if (next === '$') break;
        out += next;
        pair = pair[1] + next;
      }
      if (Math.min(this.min, top) <= out.length && out.length <= top && !this.words.has(out)) return capitalize(out);
    }
    return capitalize(out) || 'Nameless';
  }
}

const made = new WeakMap<AzgaarDocument, Map<number, NameGenerator>>();

export function nameGeneratorFor(document: AzgaarDocument, culture: number | null): NameGenerator {
  let known = made.get(document);
  if (!known) made.set(document, (known = new Map()));
  const base = document.pack.cultures.find((c: Settings) => c?.i === culture)?.base ?? 0;
  let generator = known.get(base);
  if (!generator) known.set(base, (generator = new NameGenerator(document.nameBases?.[base] ?? {})));
  return generator;
}
