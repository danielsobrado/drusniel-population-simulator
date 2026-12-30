/**
 * The ties of people at the start, worked out from their households: a plausible past, marked as `generated`. Two are
 * married only if they share a family's home and their ages fit, and a parent is old enough for the child.
 */
import { groupBy, indexBy, maxBy, sortBy } from '../numeric/collections';
import { Random } from '../numeric/random';
import type { Person, Trader } from '../simulation/types';
import type { Settings } from '../world/types';
import { ageOf } from './ages';
import { Ties } from './relationships';

const COUPLES = ['multigenerational', 'couple-with-children', 'couple', 'elder-couple'];
const FAMILIES = [...COUPLES, 'single-parent'];

function* pairs<T>(items: readonly T[]): Generator<[T, T]> {
  for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) yield [items[i], items[j]];
}

function householdTies(ties: Ties, members: readonly Person[], kind: string, config: Settings): void {
  const year = config.daysPerYear;
  const gap = config.parentMinAge * year;
  let grown = sortBy(members.filter((p) => p.role !== 'child'), (p) => p.birthDay);
  const children = members.filter((p) => p.role === 'child');
  let elder: Person | null = null;
  if (kind === 'multigenerational' && grown.length >= 2 && ageOf(grown[0], 0, config) >= 60) [elder, ...grown] = grown;
  const couple = grown.slice(0, 2);
  const fits = couple.length === 2 && couple[0].sex !== couple[1].sex && Math.abs(couple[0].birthDay - couple[1].birthDay) <= 15 * year;
  /** The day the younger comes of age. Working people may still be too young on day 0, and nobody starts with a wedding to come. */
  const ofAge = fits ? (maxBy(couple, (p) => p.birthDay) as Person).birthDay + config.marryFromAge * year : Infinity;
  if (COUPLES.includes(kind) && ofAge <= 0) {
    const firstChild = children.length > 0 ? Math.min(...children.map((c) => c.birthDay)) : 0;
    ties.add('spouse', couple[0].id, couple[1].id, Math.max(Math.min(firstChild - year, ofAge + year), ofAge), 'generated');
  }
  if (elder && grown.length > 0 && grown[0].birthDay - elder.birthDay >= gap) ties.add('parent', elder.id, grown[0].id, grown[0].birthDay, 'generated');
  if (!FAMILIES.includes(kind)) return;
  for (const child of children) {
    for (const parent of kind === 'single-parent' ? grown.slice(0, 1) : couple) {
      if (child.birthDay - parent.birthDay >= gap) ties.add('parent', parent.id, child.id, child.birthDay, 'generated');
    }
  }
  for (const [a, b] of pairs(sortBy(children, (c) => c.id))) {
    const shared = ties.parents(b.id);
    if (ties.parents(a.id).some((p) => shared.includes(p))) ties.add('sibling', a.id, b.id, Math.max(a.birthDay, b.birthDay), 'generated');
  }
}

function workTies(ties: Ties, people: readonly Person[], random: Random, config: Settings): void {
  const year = config.daysPerYear;
  const starts = new Map<string, number>();
  const workers = people.filter((p) => p.role === 'worker' && p.businessId);
  for (const p of workers) {
    const tenure = -random.int(0, config.maxTenureYears) * year - random.int(0, year - 1);
    const start = Math.min(0, Math.max(p.birthDay + config.workFromAge * year, tenure));
    starts.set(p.id, start);
    ties.add('employer', p.businessId as string, p.id, start, 'generated');
  }
  const start = (p: Person): number => starts.get(p.id) as number;
  for (const staff of groupBy(workers, (p) => p.businessId).values()) {
    for (const young of staff.filter((p) => ageOf(p, 0, config) <= config.apprenticeUntilAge)) {
      const mentor = sortBy(staff, (p) => p.birthDay).find((p) => ageOf(p, 0, config) >= 30 && p.profession === young.profession);
      if (mentor) ties.add('mentor', mentor.id, young.id, start(young), 'generated', { businessId: young.businessId });
    }
    for (const [a, b] of pairs(sortBy(staff, (p) => p.id))) {
      if (random.random() < config.coworkerFriendship && ties.of(a.id, 'friend').length < 2 && ties.of(b.id, 'friend').length < 2) {
        ties.add('friend', a.id, b.id, Math.max(start(a), start(b)), 'generated', { businessId: a.businessId });
      }
    }
  }
}

/** `kinds`: the kind of every household, by its id. */
export function initialTies(people: readonly Person[], kinds: ReadonlyMap<string, string>, traders: readonly Trader[], seed: number, config: Settings): Ties {
  const ties = new Ties([], 0);
  const homes = groupBy(people, (p) => p.householdId);
  for (const [id, kind] of sortBy(kinds, ([key]) => key)) householdTies(ties, homes.get(id) ?? [], kind, config);
  workTies(ties, people, new Random(`${seed}:ties`), config);
  const holders = indexBy(people.filter((p) => p.traderId), (p) => p.traderId);
  for (const [a, b] of pairs(sortBy(traders.filter((t) => holders.has(t.id)), (t) => t.id))) {
    if (a.routeId === b.routeId && a.personality.greed >= 0.6 && b.personality.greed >= 0.6) {
      ties.add('rival', (holders.get(a.id) as Person).id, (holders.get(b.id) as Person).id, -config.daysPerYear, 'generated', { routeId: a.routeId });
    }
  }
  return ties;
}
