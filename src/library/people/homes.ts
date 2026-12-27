import { ConsistencyError } from '../errors';
import type { Random } from '../numeric/random';
import type { Dwelling, HousingStock, NamedHousehold, SettlementState } from '../simulation/types';

const perBuilding = (stock: HousingStock): number => (stock.buildings ? Math.max(1, Math.floor(stock.capacity / stock.buildings)) : 1);

/**
 * The buildings that named households live in, taken from a town's housing stock as they are needed: never more of a
 * type than the town has, and never more households in one than it holds.
 */
export class Homes {
  public readonly dwellings: Dwelling[];
  private byType: Map<string, number[]> | null = null;
  private readonly at = new Map<string, number>();

  public constructor(dwellings: readonly Dwelling[]) {
    this.dwellings = [...dwellings];
  }

  private own(settlementId: string, type: string): number[] {
    if (!this.byType) {
      this.byType = new Map();
      this.dwellings.forEach((d, i) => this.enter(d, i));
    }
    return this.byType.get(`${settlementId}|${type}`) ?? [];
  }

  private enter(dwelling: Dwelling, i: number): void {
    const key = `${dwelling.settlementId}|${dwelling.type}`;
    const own = this.byType?.get(key);
    if (own) own.push(i);
    else this.byType?.set(key, [i]);
    this.at.set(dwelling.id, i);
  }

  /** Finds a home for a household. */
  public place(town: SettlementState, householdId: string, random: Random): Dwelling {
    const stock = town.society.housing.filter((h) => h.buildings);
    if (stock.length === 0) throw new ConsistencyError(`${town.name} has no housing to place a household in`);
    const weights = stock.map((h) => Math.max(1, h.occupied));
    const wishes = Array.from({ length: stock.length * 2 }, () => random.weighted(stock, weights));
    for (const h of [...wishes, ...stock]) {
      const own = this.own(town.settlementId, h.type);
      const roomy = own.find((i) => this.dwellings[i].households.length < this.dwellings[i].capacity);
      if (roomy !== undefined) {
        const d = this.dwellings[roomy];
        return (this.dwellings[roomy] = { ...d, households: [...d.households, householdId] });
      }
      if (own.length < h.buildings) {
        const made: Dwelling = {
          id: `building:${town.sourceId}:${h.type}:${own.length + 1}`,
          settlementId: town.settlementId,
          type: h.type,
          capacity: perBuilding(h),
          households: [householdId]
        };
        this.dwellings.push(made);
        this.enter(made, this.dwellings.length - 1);
        return made;
      }
    }
    throw new ConsistencyError(`${town.name} has no dwelling with room left`);
  }

  public leave(household: NamedHousehold): void {
    if (!household.homeId) return;
    this.own(household.settlementId, household.housing);
    const i = this.at.get(household.homeId);
    if (i === undefined) return;
    const d = this.dwellings[i];
    if (d.households.includes(household.id)) this.dwellings[i] = { ...d, households: d.households.filter((x) => x !== household.id) };
  }
}
