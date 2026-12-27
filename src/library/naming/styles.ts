/** How each ancestry names its people: given names by sex, and family names after its own custom. */
import type { NameGenerator } from '../economy/names';
import { capitalize } from '../numeric/collections';
import type { Random } from '../numeric/random';
import type { AncestryNames, NamePool, Person } from '../simulation/types';
import type { Settings } from '../world/types';
import { MarkovNames } from './markov';

type Sex = Person['sex'];

/** The style of an ancestry, following `like`; one without a style is named as humans are. */
export function styleOf(naming: Settings, ancestry: string): Settings {
  const { styles } = naming;
  const seen = new Set<string>();
  let key = ancestry in styles ? ancestry : 'human';
  while ('like' in styles[key] && !seen.has(key)) {
    seen.add(key);
    key = styles[key].like;
  }
  return styles[key];
}

const chains = new WeakMap<object, Map<string, MarkovNames>>();

function chainFor(naming: Settings, examples: readonly string[], style: Settings, part: Settings | null, length: readonly number[]): MarkovNames {
  const own = [...(style.reject ?? []), ...(part?.reject ?? [])];
  const options = {
    orders: style.orders ?? naming.model.orders,
    prior: naming.model.prior,
    length,
    reject: style.skipDefaultReject ? own : [...(naming.reject ?? []), ...own]
  };
  let known = chains.get(examples);
  if (!known) chains.set(examples, (known = new Map()));
  const key = JSON.stringify(options);
  let chain = known.get(key);
  if (!chain) known.set(key, (chain = new MarkovNames(examples, options)));
  return chain;
}

export class NameBook {
  private readonly attempts: number;

  /** `culture`: names of the map's own culture, for ancestries whose families are named after it. */
  public constructor(private readonly naming: Settings, private readonly culture: NameGenerator | null = null) {
    this.attempts = naming.model.attempts;
  }

  public given(ancestry: string, sex: Sex, random: Random): string | null {
    const style = styleOf(this.naming, ancestry);
    return chainFor(this.naming, style[sex], style, null, style.length ?? [3, 9]).name(random, this.attempts);
  }

  public family(ancestry: string, random: Random): string | null {
    const style = styleOf(this.naming, ancestry);
    const part: Settings = style.family;
    const length: number[] = part.length ?? [4, 10];
    if (part.kind === 'culture') return this.culture?.name(random, length[1]) ?? null;
    if (part.kind !== 'compound') return chainFor(this.naming, part.examples, style, part, length).name(random, this.attempts);
    for (let i = 0; i < this.attempts; i += 1) {
      const first: string = random.choice(part.first);
      const second: string = random.choice(part.second);
      if (first.toLowerCase() !== second.toLowerCase() && first.slice(-1).toLowerCase() !== second[0].toLowerCase()) return capitalize(first + second);
    }
    return null;
  }

  private distinct(draw: () => string | null, size: number): string[] {
    const out = new Set<string>();
    for (let i = 0; i < size * 4 && out.size < size; i += 1) {
      const name = draw();
      if (name) out.add(name);
    }
    return [...out];
  }

  public pool(ancestry: string, random: Random): AncestryNames {
    const { pool } = this.naming;
    return {
      female: this.distinct(() => this.given(ancestry, 'female', random), pool.female),
      male: this.distinct(() => this.given(ancestry, 'male', random), pool.male),
      family: this.distinct(() => this.family(ancestry, random), pool.family)
    };
  }
}

/** From the town's list for this ancestry; made on the spot for a newcomer's child whose people have none there. */
export function givenName(pool: NamePool, ancestry: string, sex: Sex, random: Random, naming: Settings | undefined): string {
  const names = pool.styles[ancestry]?.[sex] ?? [];
  if (names.length > 0) return random.choice(names);
  return (naming && new NameBook(naming).given(ancestry, sex, random)) || random.choice(pool.given);
}

export function familyName(pool: NamePool, ancestry: string, random: Random): string {
  const names = pool.styles[ancestry]?.family ?? [];
  return random.choice(names.length > 0 ? names : pool.family);
}

export const hasStyles = (pool: NamePool): boolean => Object.keys(pool.styles).length > 0;
