import { capitalize, sorted, unique } from '../numeric/collections';
import type { Random } from '../numeric/random';

const EDGE = '#';

/** Chances of the next letter after each context of one length, as running totals. */
class Chain {
  private readonly table = new Map<string, number[]>();

  public constructor(words: readonly string[], private readonly order: number, private readonly alphabet: readonly string[], prior: number) {
    const counts = new Map<string, Map<string, number>>();
    for (const word of words) {
      const padded = EDGE.repeat(order) + word + EDGE;
      for (let i = 0; i < padded.length - order; i += 1) {
        const context = padded.slice(i, i + order);
        let seen = counts.get(context);
        if (!seen) counts.set(context, (seen = new Map()));
        seen.set(padded[i + order], (seen.get(padded[i + order]) ?? 0) + 1);
      }
    }
    for (const [context, seen] of counts) {
      const smooth = context === EDGE.repeat(order) ? 0 : prior; // a name begins only as an example begins
      let total = 0;
      this.table.set(context, alphabet.map((letter) => (total += (seen.get(letter) ?? 0) + smooth)));
    }
  }

  public draw(context: string, random: Random): string | null {
    const sums = this.table.get(context.slice(-this.order));
    if (!sums) return null;
    const at = random.random() * sums[sums.length - 1];
    return this.alphabet[sums.findIndex((total) => total > at)];
  }
}

/**
 * Names in the manner of a list of examples, never one of them: a letter at a time from the longest context that is
 * known, falling back to shorter ones (Katz back-off).
 */
export class MarkovNames {
  private readonly examples: Set<string>;
  private readonly openings: Set<string>;
  private readonly closings: Set<string>;
  private readonly chains: Chain[];
  private readonly top: number;
  private readonly reject: RegExp[];

  public constructor(
    examples: readonly string[],
    { orders, prior, length, reject }: { orders: readonly number[]; prior: number; length: readonly number[]; reject: readonly string[] }
  ) {
    const words = sorted(unique(examples.map((w) => w.trim()).filter((w) => /^\p{L}+$/u.test(w)).map((w) => w.toLowerCase())));
    const alphabet = sorted(unique([...words.flatMap((w) => [...w]), EDGE]));
    this.examples = new Set(words);
    this.openings = new Set(words.map((w) => w.slice(0, 2)));
    this.closings = new Set(words.map((w) => w.slice(-2)));
    this.chains = sorted(unique(orders)).reverse().map((order) => new Chain(words, order, alphabet, prior));
    this.top = Math.max(...orders);
    this.low = length[0];
    this.high = length[1];
    this.reject = reject.map((pattern) => new RegExp(pattern, 'iu'));
  }

  private readonly low: number;
  private readonly high: number;

  private draft(random: Random): string {
    let out = '';
    let context = EDGE.repeat(this.top);
    while (out.length <= this.high) {
      let letter = EDGE;
      for (const chain of this.chains) {
        const drawn = chain.draw(context, random);
        if (drawn !== null) {
          letter = drawn;
          break;
        }
      }
      if (letter === EDGE) break;
      out += letter;
      context = (context + letter).slice(-this.top);
    }
    return out;
  }

  private accepts(word: string): boolean {
    return word.length >= this.low && word.length <= this.high && !this.examples.has(word)
      && this.openings.has(word.slice(0, 2)) && this.closings.has(word.slice(-2)) && !this.reject.some((p) => p.test(word));
  }

  public name(random: Random, attempts: number): string | null {
    for (let i = 0; i < attempts; i += 1) {
      const word = this.draft(random);
      if (this.accepts(word)) return capitalize(word);
    }
    return null;
  }
}
