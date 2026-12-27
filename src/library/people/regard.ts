/** What somebody thinks of the player, worked out from the record and never stored. */
import { maxBy, minBy } from '../numeric/collections';
import type { Person, TieKind } from '../simulation/types';
import { otherEnd, type Ties } from './relationships';

/** The cause of death of whom the player has killed. */
export const SLAIN = 'slain';
/** They bring no news home, and get none. */
const APART: readonly string[] = ['outlaw', 'imprisoned'];
const RELATION: Record<string, Record<Person['sex'], string>> = {
  parent: { male: 'father', female: 'mother' },
  child: { male: 'son', female: 'daughter' },
  sibling: { male: 'brother', female: 'sister' },
  spouse: { male: 'husband', female: 'wife' }
};

export interface Regard {
  readonly kind: 'grudge' | 'met' | 'heard';
  readonly relative?: string;
  readonly relation?: string;
}

/** Relatives, living and dead, and what each is to the person. */
export function familyOf(id: string, people: ReadonlyMap<string, Person>, ties: Ties): [Person, string][] {
  const found: [string, string][] = [
    ...ties.parents(id).map((x): [string, string] => [x, 'parent']),
    ...ties.children(id).map((x): [string, string] => [x, 'child']),
    ...(['spouse', 'sibling'] as TieKind[]).flatMap((kind) => ties.of(id, kind, { ended: true }).map((t): [string, string] => [otherEnd(t, id), kind]))
  ];
  return found.flatMap(([x, kind]): [Person, string][] => {
    const person = people.get(x);
    return person ? [[person, RELATION[kind][person.sex]]] : [];
  });
}

/** `met`: the day on which each met the player; `blame`: who knows that the player slew somebody. Null for a stranger. */
export function regardOf(
  person: Person,
  people: ReadonlyMap<string, Person>,
  ties: Ties,
  met: ReadonlyMap<string, number>,
  blame: ReadonlyMap<string, ReadonlySet<string>>,
  today: number
): Regard | null {
  const family = familyOf(person.id, people, ties);
  const of = (kind: Regard['kind'], [relative, relation]: [Person, string]): Regard => ({ kind, relative: `${relative.name} ${relative.family}`, relation });
  const slain = maxBy(family.filter(([x]) => blame.get(x.id)?.has(person.id)), ([x]) => [x.deathDay ?? 0, x.id]);
  if (slain) return of('grudge', slain);
  if (met.has(person.id)) return { kind: 'met' };
  if (APART.includes(person.role)) return null;
  const told = minBy(
    family.filter(([x]) => x.alive && !APART.includes(x.role) && x.settlementId === person.settlementId && (met.get(x.id) ?? today) < today),
    ([x]) => [met.get(x.id) ?? today, x.id]
  );
  return told ? of('heard', told) : null;
}
