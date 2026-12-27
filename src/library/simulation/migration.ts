/** People who move for work and housing. They are in one place or on the road, never both, and a home is kept for them. */
import { withFoodNeed } from '../economy/step';
import { add, groupBy, indexBy, minBy, sorted, sortBy } from '../numeric/collections';
import { count, round, sumOf } from '../numeric/python';
import { Random } from '../numeric/random';
import { embark, settle, travellers } from '../people/journeys';
import { combined, transfer, type Ancestries } from '../peoples/population';
import { reversePath, type TravelPath } from '../world/paths';
import type { Rules, Settings } from '../world/types';
import { assembleSociety } from './society';
import { routeDelay } from './travelConditions';
import { totalOf, underWay, type Cast, type Cohorts, type Incident, type Journey, type SettlementState, type Trade, type TravelState } from './types';

const NOBODY: Cohorts = { children: 0, adults: 0, elders: 0 };
const EPS = 1; // so that nothing is divided by zero

export const inTransit = (travel: TravelState): number => sumOf(travel.journeys.filter(underWay), travellers);

const vacant = (town: SettlementState): number => sumOf(town.society.housing, (h) => h.vacant);
const wage = ({ society: { employment } }: SettlementState): number => employment.wageBillPerMonth / Math.max(EPS, employment.employed);
const idle = ({ society: { employment } }: SettlementState): number => employment.unemployed / Math.max(EPS, employment.labourSupply);
const safety = (town: SettlementState): number => town.society.needs.find((n) => n.id === 'safety')?.value ?? 1;
const cultureOf = ({ identity }: SettlementState): string | null => identity.cultureId || identity.cultureSeedId;

/** The bandits on every road that a route to market uses. */
function roadRisks(trade: Trade): Map<number, number> {
  const risks = new Map<number, number>();
  for (const route of trade.routes) {
    for (const road of route.path?.sourceRouteIds ?? []) risks.set(road, Math.max(route.bandits, risks.get(road) ?? route.bandits));
  }
  return risks;
}

function benefit(from: SettlementState, to: SettlementState, route: TravelPath, bandits: number): number {
  const local = cultureOf(from);
  const culture = local && local === cultureOf(to) ? 0.05 : 0;
  const wages = (wage(to) - wage(from)) / Math.max(1, wage(from));
  const homes = vacant(to) / Math.max(1, sumOf(to.society.housing, (h) => h.capacity));
  const affordability = 0.15 * (to.economy.finances.foodAccess - from.economy.finances.foodAccess);
  return idle(from) - idle(to) + 0.2 * wages + 0.45 * homes + culture + affordability + 0.1 * (safety(to) - safety(from))
    - route.days / 250 - Math.min(0.4, bandits * 0.003);
}

const LABELS: Record<string, string> = {
  departed: 'left for',
  moved: 'arrived from',
  'migration-arrived': 'arrived from',
  'travel-delayed': 'was delayed en route to',
  'travel-returning': 'turned back from',
  'travel-returned': 'returned from'
};

/** One day of travel. */
export class TravelDay {
  public readonly incidents: Incident[] = [];
  public readonly arrivals: Journey[] = [];
  private readonly towns: Map<string, SettlementState>;
  private changed = false;
  private risks: Map<number, number> | null = null;

  public constructor(
    public travel: TravelState,
    private readonly settlements: readonly SettlementState[],
    public cast: Cast,
    private readonly trade: Trade,
    private readonly rules: Rules,
    private readonly seed: number,
    private readonly day: number
  ) {
    this.towns = indexBy(settlements, (s) => s.settlementId);
  }

  public result(): readonly SettlementState[] {
    return this.changed ? [...this.towns.values()] : this.settlements;
  }

  private town(id: string): SettlementState {
    return this.towns.get(id) as SettlementState;
  }

  private risk(route: TravelPath): number {
    this.risks ??= roadRisks(this.trade);
    return Math.max(0, ...route.sourceRouteIds.map((road) => this.risks?.get(road) ?? 0));
  }

  private change(town: SettlementState, ancestries: Ancestries, arrivals: number, departures: number): SettlementState {
    const cohorts = combined(ancestries);
    const society = assembleSociety(town.society, cohorts, this.rules.society, this.rules.simulation.calendar.daysPerMonth);
    const updated: SettlementState = {
      ...town,
      ancestries,
      cohorts,
      population: totalOf(cohorts),
      society: withFoodNeed(society, town.economy, this.rules),
      immigrants: town.immigrants + arrivals,
      emigrants: town.emigrants + departures,
      vitals: { ...town.vitals, immigrants: town.vitals.immigrants + arrivals, emigrants: town.vitals.emigrants + departures }
    };
    this.towns.set(town.settlementId, updated);
    this.changed = true;
    return updated;
  }

  private tell(journey: Journey, kind: string, town: SettlementState, other: SettlementState, facts: Incident['facts'] = {}, party = journey.personIds): void {
    const own = new Set(party);
    const homes = new Set(party.length > 0 ? this.cast.people.filter((p) => own.has(p.id)).map((p) => p.householdId) : []);
    const heads = (kind === 'moved' || kind === 'travel-returned') && party.length > 0 ? party.length : travellers(journey);
    this.incidents.push({
      kind,
      day: this.day,
      precision: 'day',
      message: `${heads} ${heads === 1 ? 'traveler' : 'travelers'} ${LABELS[kind]} ${other.name}`,
      settlementId: town.settlementId,
      routeId: journey.routeId,
      householdId: homes.size === 1 ? [...homes][0] : null,
      participants: party.map((personId) => ({ personId, role: 'traveler' })),
      relatedEntities: [journey.id, journey.originId, journey.destinationId],
      facts: { journeyId: journey.id, from: journey.originId, to: journey.destinationId, ...facts }
    });
  }

  private disrupt(journey: Journey, route: TravelPath): Journey {
    if (journey.incidents.length > 0 || this.day !== journey.departDay + Math.max(1, Math.floor(route.days / 2))) return journey;
    const config = this.rules.simulation.travel;
    let kind: 'storm' | 'road-closure' | 'bandits' = 'bandits';
    let delay: number = config.delays.bandits;
    const disruption = routeDelay(route, this.seed, this.day, config);
    if (disruption) ({ kind, days: delay } = disruption);
    else if (new Random(`${this.seed}:${journey.id}:bandits`).random() >= Math.min(1, this.risk(route) * config.banditChancePerBandit)) return journey;
    this.tell(journey, 'travel-delayed', this.town(journey.originId), this.town(journey.destinationId), { cause: kind, delayDays: delay });
    return { ...journey, status: 'delayed', arriveDay: journey.arriveDay + delay, incidents: [{ day: this.day, kind, delayDays: delay }] };
  }

  /** Everybody on the road goes a day further. */
  public tick(): void {
    if (!this.travel.journeys.some(underWay)) return;
    const routes = indexBy(this.travel.routes, (r) => r.id);
    const journeys = this.travel.journeys.map((j) => (underWay(j) ? this.advance(j, routes.get(j.routeId) as TravelPath) : j));
    const done = sortBy(journeys.filter((j) => !underWay(j)), (j) => [j.arriveDay, j.id]);
    this.travel = { ...this.travel, journeys: [...journeys.filter(underWay), ...done.slice(-this.rules.simulation.travel.maxCompleted)] };
  }

  private advance(start: Journey, route: TravelPath): Journey {
    let journey = start;
    const returning = journey.status === 'returning';
    const last = journey.incidents.at(-1);
    if (journey.status === 'departing' || (journey.status === 'delayed' && last && this.day >= last.day + last.delayDays)) journey = { ...journey, status: 'traveling' };
    if (!returning) journey = this.disrupt(journey, route);
    if (this.day < journey.arriveDay) return journey;

    const origin = this.town(journey.originId);
    const destination = this.town(journey.destinationId);
    if (!returning && vacant(destination) < journey.householdSlots) {
      this.tell(journey, 'travel-returning', origin, destination, { cause: 'destination-full' });
      const incidents = [...journey.incidents, { day: this.day, kind: 'destination-full', delayDays: route.days } as const];
      return { ...journey, status: 'returning', arriveDay: this.day + route.days, incidents };
    }
    const [home, other] = returning ? [origin, destination] : [destination, origin];
    const groups: Record<string, Cohorts> = { ...home.ancestries };
    for (const [key, party] of Object.entries(journey.ancestries)) {
      const here = groups[key] ?? NOBODY;
      groups[key] = { children: here.children + party.children, adults: here.adults + party.adults, elders: here.elders + party.elders };
    }
    const town = this.change(home, groups, travellers(journey), 0);
    this.cast = settle(this.cast, journey, town, this.seed);
    const kind = returning ? 'travel-returned' : journey.personIds.length > 0 ? 'moved' : 'migration-arrived';
    if (journey.personIds.length > 0) {
      const party = new Set(journey.personIds);
      const households = groupBy(this.cast.people.filter((p) => party.has(p.id)), (p) => p.householdId);
      for (const members of households.values()) this.tell(journey, kind, town, other, {}, members.map((p) => p.id));
    } else {
      this.tell(journey, kind, town, other);
    }
    const complete: Journey = { ...journey, status: returning ? 'returned' : 'arrived' };
    this.arrivals.push(complete);
    return complete;
  }

  /** At the end of a month, those without work set out for where life is better. */
  public dispatch(): void {
    const config: Settings = this.rules.simulation.migration;
    if (this.travel.routes.length === 0) return;
    const booked = new Set(this.trade.caravans.flatMap((c) => c.carrierId ?? []));
    const slots = new Map<string, number>(); // kept at both ends, for parties that may have to turn back
    const named = new Map<string, number>();
    const coming = new Map<string, number>();
    const reserve = (j: Journey): void => {
      add(slots, j.originId, j.householdSlots);
      add(slots, j.destinationId, j.householdSlots);
      add(named, j.destinationId, j.personIds.length);
      add(coming, j.destinationId, travellers(j));
    };
    this.travel.journeys.filter(underWay).forEach(reserve);
    const connections = groupBy(this.travel.routes.flatMap((r) => [r, reversePath(r)]), (r) => r.fromId);
    const planned: Journey[] = [];
    let { sequence } = this.travel;
    for (const from of sorted(connections.keys())) {
      const origin = this.town(from);
      let adults = Math.min(origin.cohorts.adults, Math.floor(origin.society.employment.unemployed * config.shareOfIdlePerMonth));
      if (adults <= 0) continue;
      const choices = (connections.get(from) ?? []).flatMap((route) => {
        const other = this.town(route.toId);
        if (idle(origin) < idle(other) + config.minRateGap) return [];
        const bandits = this.risk(route);
        const gain = benefit(origin, other, route, bandits);
        const room = Math.max(0, Math.floor(vacant(other) * config.vacantHousingShare) - (slots.get(route.toId) ?? 0));
        return gain >= config.minBenefit && room ? [{ gain, route, room, bandits }] : [];
      });
      const choice = minBy(choices, (c) => [-c.gain, c.route.toId]);
      if (!choice) continue;
      const { route, room, bandits } = choice;
      const destination = this.town(route.toId);
      const cap = Math.floor(destination.population * config.settlementSharePerMonth) - (coming.get(route.toId) ?? 0);
      const capacity = Math.min(room * config.householdSize, Math.max(0, cap));
      const ratio = origin.cohorts.children / Math.max(1, origin.cohorts.adults);
      adults = Math.min(adults, Math.floor(capacity / (1 + ratio)));
      const children = Math.min(origin.cohorts.children, capacity - adults, round(adults * ratio));
      if (adults <= 0) continue;
      const { source: remaining, moved: group } = transfer(origin.ancestries, {}, adults, children);
      sequence += 1;
      let journey: Journey = {
        id: `journey:${sequence}`,
        routeId: route.id,
        originId: from,
        destinationId: route.toId,
        reason: 'work and housing',
        departDay: this.day,
        arriveDay: this.day + route.days,
        status: 'departing',
        ancestries: group,
        householdSlots: Math.ceil((adults + children) / config.householdSize),
        personIds: [],
        incidents: [],
        news: []
      };
      const boarded = embark(this.cast, journey, origin, destination, {
        seed: this.seed, config: this.rules.simulation.people, reserved: named.get(route.toId) ?? 0, days: route.days, risk: Math.min(0.4, bandits * 0.003), booked
      });
      this.cast = boarded.cast;
      journey = { ...journey, personIds: boarded.personIds };
      this.change(origin, remaining, 0, travellers(journey));
      this.tell(journey, 'departed', origin, destination, { expectedArrival: journey.arriveDay });
      planned.push(journey);
      reserve(journey);
    }
    if (planned.length > 0) this.travel = { ...this.travel, journeys: [...this.travel.journeys, ...planned], sequence };
  }
}

export function checkTravel(travel: TravelState, towns: readonly SettlementState[], cast: Cast, day: number): string[] {
  const problems: string[] = [];
  const away = sumOf(towns, (t) => t.emigrants - t.immigrants);
  if (away !== inTransit(travel)) problems.push(`${away} net departures but ${inTransit(travel)} people in transit`);
  const manifests = new Map<string, string>();
  const routes = new Set(travel.routes.map((r) => r.id));
  for (const party of travel.journeys.filter(underWay)) {
    if (!routes.has(party.routeId) || party.departDay > day || day >= party.arriveDay) problems.push(`${party.id} has an invalid route or date`);
    if (party.personIds.length > travellers(party)) problems.push(`${party.id} has more named travelers than people`);
    for (const id of party.personIds) {
      if (manifests.has(id)) problems.push(`${id} has more than one active journey`);
      manifests.set(id, party.id);
    }
  }
  const away2 = cast.people.filter((p) => p.alive && p.journeyId);
  if (away2.length !== manifests.size || count(away2, (p) => manifests.get(p.id) === p.journeyId) !== manifests.size) {
    problems.push('named travelers do not match the active journeys');
  }
  return problems;
}
