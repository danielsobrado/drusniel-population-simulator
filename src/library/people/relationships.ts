import { round } from '../numeric/python';
import type { Fact, Relationship, TieKind } from '../simulation/types';

const TRUST: Record<TieKind, number> = { parent: 0.6, spouse: 0.8, sibling: 0.5, friend: 0.6, rival: -0.5, mentor: 0.4, employer: 0.2 };

export const lasting = (tie: Relationship): boolean => tie.until === null;
export const otherEnd = (tie: Relationship, person: string): string => (tie.a === person ? tie.b : tie.a);

/** A working copy of the ties between people. The index is made on first use, as most days ask nothing. */
export class Ties {
  public readonly items: Relationship[];
  private index: Map<string, number[]> | null = null;

  public constructor(ties: readonly Relationship[], public seq: number) {
    this.items = [...ties];
  }

  private indexed(person: string): readonly number[] {
    if (!this.index) {
      this.index = new Map();
      this.items.forEach((tie, i) => this.enter(tie, i));
    }
    return this.index.get(person) ?? [];
  }

  private enter(tie: Relationship, i: number): void {
    for (const end of tie.a === tie.b ? [tie.a] : [tie.a, tie.b]) {
      const own = this.index?.get(end);
      if (own) own.push(i);
      else this.index?.set(end, [i]);
    }
  }

  public add(kind: TieKind, a: string, b: string, day: number, origin: string | null = null, facts: Readonly<Record<string, Fact>> = {}): Relationship {
    this.seq += 1;
    const tie: Relationship = { id: `rel:${this.seq}`, kind, a, b, since: day, until: null, origin, trust: TRUST[kind], facts };
    this.items.push(tie);
    this.enter(tie, this.items.length - 1);
    return tie;
  }

  public of(person: string, kind?: TieKind, { ended = false } = {}): Relationship[] {
    const out: Relationship[] = [];
    for (const i of this.indexed(person)) {
      const tie = this.items[i];
      if ((kind === undefined || tie.kind === kind) && (ended || tie.until === null)) out.push(tie);
    }
    return out;
  }

  public spouse(person: string): string | null {
    const [tie] = this.of(person, 'spouse');
    return tie ? otherEnd(tie, person) : null;
  }

  public parents(person: string): string[] {
    return this.of(person, 'parent', { ended: true }).filter((t) => t.b === person).map((t) => t.a);
  }

  public children(person: string): string[] {
    return this.of(person, 'parent', { ended: true }).filter((t) => t.a === person).map((t) => t.b);
  }

  public siblings(person: string): string[] {
    return this.of(person, 'sibling', { ended: true }).map((t) => otherEnd(t, person));
  }

  public linked(a: string, b: string, kind: TieKind): boolean {
    return this.of(a, kind).some((t) => otherEnd(t, a) === b);
  }

  /** Whether the two share a parent, a grandparent, or are each other's forebear, brother or sister. */
  public closeKin(a: string, b: string): boolean {
    const near = (person: string): Set<string> => {
      const parents = this.parents(person);
      return new Set([person, ...parents, ...parents.flatMap((p) => this.parents(p))]);
    };
    const own = near(a);
    return this.siblings(a).includes(b) || [...near(b)].some((x) => own.has(x));
  }

  /** Ends the person's ties of these kinds, or only those with `entity`. */
  public end(person: string, day: number, kinds: readonly TieKind[], entity?: string | null): void {
    for (const i of this.indexed(person)) {
      const tie = this.items[i];
      if (tie.until === null && kinds.includes(tie.kind) && (entity == null || tie.a === entity || tie.b === entity)) {
        this.items[i] = { ...tie, until: day };
      }
    }
  }

  public adjust(a: string, b: string, change: number): void {
    for (const i of this.indexed(a)) {
      const tie = this.items[i];
      if (tie.until === null && otherEnd(tie, a) === b) this.items[i] = { ...tie, trust: round(Math.max(-1, Math.min(1, tie.trust + change)), 3) };
    }
  }
}
