/** Which buildings and people of a simulated town are shown: a town of thousands as a village of its known names. */
import type { PersonRow, TownView } from '@drusniel/population-simulator';
import { DRESSING, type Quality } from './dressing';

export interface PlannedBuilding {
  /** Of the simulation, or `filler:…` for one of the many nobody known lives in. */
  readonly id: string;
  /** A row of `buildings` in the dressing. */
  readonly kind: string;
  readonly label: string;
  readonly businessId: string | null;
  readonly people: readonly string[];
}

export interface PlannedPerson {
  readonly row: PersonRow;
  readonly home: string | null;
  readonly work: string | null;
}

export interface TownPlan {
  readonly buildings: readonly PlannedBuilding[];
  readonly people: readonly PlannedPerson[];
  /** Buildings and people the town has in all. */
  readonly counts: { readonly buildings: number; readonly people: number };
}

/** Kinds a visitor looks for first; the rest follow by how many work there. */
const LANDMARKS = ['temple', 'tavern', 'smithy', 'watch-post', 'market-stall', 'bakery', 'garrison', 'merchant-house', 'healer', 'workshop', 'farm'];
/** Out of sight: on the road, behind bars or in the hills. */
const ABSENT = new Set(['outlaw', 'imprisoned']);
/** The town keeps at least this share of its buildings as homes. */
const HOMES = 0.5;

export function planTown({ town, people }: TownView, { buildings: most, named }: Pick<Quality, 'buildings' | 'named'>): TownPlan {
  const present = people.filter((p) => p.alive && !p.away && !ABSENT.has(p.role));
  const { businesses, housing } = town.society;
  const staff = new Map<string, string[]>();
  const households = new Map<string, PersonRow[]>();
  for (const p of present) {
    if (p.businessId) staff.set(p.businessId, [...(staff.get(p.businessId) ?? []), p.id]);
    if (p.homeId) households.set(p.homeId, [...(households.get(p.homeId) ?? []), p]);
  }

  const seen = new Map<string, number>();
  const rank = (kind: string): number => (LANDMARKS.includes(kind) ? LANDMARKS.indexOf(kind) : LANDMARKS.length);
  // One of each kind first, then where somebody known works.
  const wanted = businesses
    .map((b) => {
      const nth = seen.get(b.kind) ?? 0;
      seen.set(b.kind, nth + 1);
      return { b, order: (nth === 0 ? 0 : staff.has(b.id) ? 100 : 200 + nth) + rank(b.kind) };
    })
    .sort((x, y) => x.order - y.order || (x.b.id < y.b.id ? -1 : 1));
  const works: PlannedBuilding[] = wanted
    .slice(0, Math.floor(most * (1 - HOMES)))
    .map(({ b }) => ({ id: b.id, kind: b.kind in DRESSING.buildings ? b.kind : 'workshop', label: b.name, businessId: b.id, people: staff.get(b.id) ?? [] }));

  const homes: PlannedBuilding[] = [...households]
    .map(([id, members]) => ({ id, kind: 'home', label: `Home of the ${members[0].name.split(' ').at(-1)}s`, businessId: null, people: members.map((m) => m.id) }))
    .sort((a, b) => b.people.length - a.people.length || (a.id < b.id ? -1 : 1))
    .slice(0, most - works.length);
  const total = housing.reduce((sum, stock) => sum + stock.buildings, 0) + businesses.length;
  const fillers = Math.max(0, Math.min(most, total) - works.length - homes.length);
  const buildings = [...works, ...homes, ...Array.from({ length: fillers }, (_, i): PlannedBuilding => ({ id: `filler:${town.settlementId}:${i}`, kind: 'home', label: 'A home', businessId: null, people: [] }))];

  const standing = new Set(buildings.map((b) => b.id));
  const shown = present.filter((p) => p.role !== 'child').slice(0, named);
  return {
    buildings,
    people: shown.map((row) => ({
      row,
      home: row.homeId && standing.has(row.homeId) ? row.homeId : null,
      work: row.businessId && standing.has(row.businessId) ? row.businessId : null
    })),
    counts: { buildings: total, people: town.population }
  };
}
