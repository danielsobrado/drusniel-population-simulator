/** Builds the state of a scenario at its start, and moves it on day by day. It reads nothing and writes nothing. */
import { initialEconomy } from '../economy/baseline';
import { deliverDay, economyMonth, withFoodNeed } from '../economy/step';
import { ConsistencyError } from '../errors';
import { chronicle } from '../history/chronicle';
import { linkPeople } from '../history/links';
import { countBy, groupBy } from '../numeric/collections';
import { sumOf } from '../numeric/python';
import { withBackstory } from '../people/backstory';
import { checkCast } from '../people/checks';
import { initialCast } from '../people/generate';
import { peopleMonth } from '../people/life';
import { settlementIdentity } from '../peoples/catalog';
import { environmentOf, infrastructureOf } from '../peoples/culture';
import { foodMultiplier } from '../peoples/physiology';
import { ancestryCounts, combined, initialAncestries } from '../peoples/population';
import { plotsMonth, withPlotOrigins } from '../plots/month';
import type { WorldModel } from '../world/model';
import { buildRoutes } from '../world/paths';
import type { Rules, TownRecord } from '../world/types';
import { dateFor } from './calendar';
import { climateFor } from './climate';
import { buildHomes } from './construction';
import { runDemography } from './demography';
import { checkTravel, inTransit, TravelDay } from './migration';
import { assignCarriers, expire, propagate, remember } from './news';
import { readyRules } from './rules';
import { assembleSociety, checkSociety, initialSociety } from './society';
import {
  BANDS, NO_VITALS, STATE_SCHEMA_VERSION, totalOf, underWay,
  type Caravan, type Cast, type EconomySummary, type Frame, type HistoryEvent, type HistoryPoint, type Incident, type ScenarioState, type SettlementState, type Trade
} from './types';

export interface BaselineOptions {
  readonly scenarioId: string;
  readonly settlementIds: readonly string[];
  readonly seed: number;
  /** By default the year of the map. */
  readonly startYear?: number;
  /** By default those the world was built with. */
  readonly rules?: Rules;
}

const withInfrastructure = (town: SettlementState, rules: Rules): SettlementState => ({ ...town, infrastructure: infrastructureOf(town, rules.peoples) });

export function baselineState(world: WorldModel, options: BaselineOptions): ScenarioState {
  const { scenarioId, settlementIds, seed } = options;
  const rules = readyRules(options.rules ?? world.config.rules);
  const { calendar, demography, climate, people, travel } = rules.simulation;
  const { identity } = world.audit;
  const ancestryRules = rules.peoples.ancestries ?? {};
  const startYear = options.startYear ?? (typeof calendar.startYear === 'number' ? calendar.startYear : world.audit.sourceSettings.year ?? 1);
  const rows = settlementIds.map((id) => {
    const record = world.towns.get(id) as TownRecord;
    const [civic, weights] = settlementIdentity(record, identity, rules);
    const ancestries = initialAncestries(record.population, weights, ancestryRules, demography);
    const cohorts = combined(ancestries);
    const society = initialSociety(record, cohorts, rules.society, calendar.daysPerMonth);
    return { record, civic, ancestries, cohorts, society, population: totalOf(cohorts), rationMultiplier: foodMultiplier(ancestryRules, ancestries) };
  });
  const { econs, trade } = initialEconomy(world, rows, rules, seed);
  const settlements = rows.map(({ record, civic, ancestries, cohorts, society }, i): SettlementState => {
    const environment = environmentOf(record);
    return withInfrastructure({
      settlementId: record.id,
      sourceId: record.sourceId,
      name: record.name,
      population: record.population,
      cohorts,
      births: 0,
      deaths: 0,
      immigrants: 0,
      emigrants: 0,
      vitals: NO_VITALS,
      society: withFoodNeed(society, econs[i], rules),
      economy: econs[i],
      identity: civic,
      ancestries,
      infrastructure: [],
      environment,
      climate: climateFor(environment, { monthIndex: 0, monthsPerYear: calendar.monthsPerYear, seed, settlementId: record.id, config: climate })
    }, rules);
  });
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    scenarioId,
    world: { mapId: identity.mapId, sourceFingerprint: identity.sourceFingerprint },
    seed,
    startYear,
    date: dateFor(0, startYear, calendar),
    settlements,
    history: [{
      day: 0,
      population: populations(settlements),
      labour: {},
      unemployed: {},
      inTransit: 0,
      ancestryPopulation: ancestryCounts(settlements),
      bandits: 0
    }],
    trade,
    cast: initialCast(world, settlements, trade.traders, seed, people),
    travel: {
      routes: buildRoutes(world, settlementIds, travel),
      journeys: [],
      sequence: 0,
      news: {},
      newsPublishedDays: {},
      newsWitnesses: {},
      pendingIncidents: []
    },
    historySeq: 0
  };
}

const populations = (towns: readonly SettlementState[]): Record<string, number> => Object.fromEntries(towns.map((s) => [s.settlementId, s.population]));

function townMonth(town: SettlementState, seed: number, monthIndex: number, rules: Rules): SettlementState {
  const { calendar, climate, demography } = rules.simulation;
  const { monthsPerYear, daysPerMonth } = calendar;
  const hunger = Math.max(0, 1 - town.economy.food.security);
  const after = runDemography(town, {
    seed,
    monthIndex,
    params: demography,
    monthsPerYear,
    ancestries: rules.peoples.ancestries ?? {},
    mortality: 1 + rules.economy.famine.mortality * hunger
  });
  return {
    ...after,
    climate: climateFor(town.environment, { monthIndex, monthsPerYear, seed, settlementId: town.settlementId, config: climate }),
    society: assembleSociety(after.society, after.cohorts, rules.society, daysPerMonth)
  };
}

/** What must hold after every change. A break stops the simulation rather than leaving a bad state. */
export function assertConsistent(towns: readonly SettlementState[], cast: Cast, trade: Trade, rules: Rules, when: string, monthClose: boolean): void {
  const broken = checkCast(cast, towns, trade, rules.simulation.people, monthClose).map((text) => `people: ${text}`);
  for (const s of towns) {
    const problems = checkSociety(s.population, s.cohorts, s.society);
    const all = combined(s.ancestries);
    if (BANDS.some((band) => all[band] !== s.cohorts[band])) problems.push('ancestries do not add up to the population');
    broken.push(...problems.map((text) => `${s.name}: ${text}`));
  }
  if (broken.length > 0) throw new ConsistencyError(`${when}: ${broken.join('; ')}`);
}

const nextDay = (days: Iterable<number>): number => {
  let least = Infinity;
  for (const day of days) least = Math.min(least, day);
  return least;
};

/** Moves on by whole days. Every month that closes, and every other day on which something happened, gives a frame. */
export function advance(state: ScenarioState, days: number, givenRules: Rules): { state: ScenarioState; frames: Frame[] } {
  const rules = readyRules(givenRules);
  const { calendar, travel: travelRules, limits } = rules.simulation;
  const { knowledge } = rules.simulation.people;
  const minNews = knowledge.rumourMinImportance ?? knowledge.minImportance;
  const maxNewsAge = travelRules.newsMaxAgeDays ?? 90;
  const { seed } = state;
  let { settlements, trade, cast, travel, historySeq: seq } = state;
  const history: HistoryPoint[] = [...state.history];
  const frames: Frame[] = [];
  let { plots, plotSeq } = state;
  let { day } = state.date;
  let nextIncident = nextDay(travel.pendingIncidents.map((i) => i.day as number));
  let schedule: readonly Caravan[] | null = null;
  let nextArrival = Infinity;
  let departures = new Set<number>();
  for (let n = 0; n < days; n += 1) {
    day += 1;
    const before = sumOf(settlements, (s) => s.population) + inTransit(travel);
    if (schedule !== trade.caravans) {
      schedule = trade.caravans;
      nextArrival = nextDay(schedule.map((c) => c.arriveDay));
      departures = new Set(schedule.map((c) => c.departDay));
    }
    let convoys: Caravan[] = [];
    if (day >= nextArrival) ({ settlements, trade, arrived: convoys } = deliverDay(settlements, trade, day, rules.economy.caravans.maxDelivered));
    let due: Incident[] = [];
    if (day >= nextIncident) {
      due = travel.pendingIncidents.filter((i) => (i.day as number) <= day);
      travel = { ...travel, pendingIncidents: travel.pendingIncidents.filter((i) => (i.day as number) > day) };
      nextIncident = nextDay(travel.pendingIncidents.map((i) => i.day as number));
    }
    const today = new TravelDay(travel, settlements, cast, trade, rules, seed, day);
    today.tick();
    settlements = today.result();
    ({ cast, travel } = today);
    const moves = [...today.incidents];
    const monthClose = day % calendar.daysPerMonth === 0;
    const incidents: Incident[] = [];
    const born = sumOf(settlements, (s) => s.births);
    const died = sumOf(settlements, (s) => s.deaths);
    let summary: EconomySummary | null = null;
    if (monthClose) {
      const monthIndex = day / calendar.daysPerMonth - 1;
      settlements = settlements.map((s) => townMonth(s, seed, monthIndex, rules));
      const month = economyMonth(settlements, trade, day, rules, seed);
      ({ settlements, trade, summary } = month);
      const works = settlements.map((s) => buildHomes(s, rules));
      settlements = works.map((w) => w.town);
      trade = assignCarriers(trade, cast);
      const linked = linkPeople([...month.incidents, ...works.flatMap((w) => w.incidents)], cast, settlements);
      const later = linked.filter((i) => (i.day ?? day) > day);
      if (later.length > 0) {
        travel = { ...travel, pendingIncidents: [...travel.pendingIncidents, ...later] };
        nextIncident = Math.min(nextIncident, nextDay(later.map((i) => i.day as number)));
      }
      incidents.push(...linked.filter((i) => (i.day ?? day) <= day));
      const date = dateFor(day, state.startYear, calendar);
      const plotted = plotsMonth({ ...state, date, settlements, trade, cast, travel, plots, plotSeq }, rules);
      ({ settlements, trade, cast, plots, plotSeq } = plotted.state);
      incidents.push(...plotted.incidents);
      const reserved = new Map([...groupBy(travel.journeys.filter((j) => underWay(j) && j.status !== 'returning'), (j) => j.destinationId)]
        .map(([id, parties]) => [id, sumOf(parties, (j) => j.personIds.length)]));
      const lives = peopleMonth(cast, settlements, trade, { day, seed, rules, reserved });
      ({ cast, trade } = lives);
      incidents.push(...lives.incidents);
      const leaving = new TravelDay(travel, settlements, cast, trade, rules, seed, day);
      leaving.dispatch();
      settlements = leaving.result().map((s) => withInfrastructure(s, rules));
      ({ cast, travel } = leaving);
      moves.push(...leaving.incidents);
    }
    if (due.length > 0) {
      const present = new Set(cast.people.filter((p) => p.alive || p.deathDay === day).map((p) => p.id));
      due = due.map((i) => ({ ...i, participants: (i.participants ?? []).filter((p) => present.has(p.personId)) }));
    }
    const happened = [...due, ...incidents, ...moves];
    let events: HistoryEvent[] = [];
    if (happened.length > 0) {
      ({ cast, trade, events } = chronicle(happened, cast, trade, seq, day, rules));
      seq += events.length;
      plots = withPlotOrigins(plots, events);
      travel = remember(travel, events, minNews, travelRules.newsPerSettlement);
    }
    if (today.arrivals.length > 0 || convoys.length > 0 || monthClose || departures.has(day)) {
      ({ travel, cast, trade } = propagate(travel, cast, trade, today.arrivals, convoys, { day, knowledge, travel: travelRules }));
    } else {
      travel = expire(travel, day, maxNewsAge);
    }
    if (monthClose) {
      const past = withBackstory(cast, seq, day, settlements, rules, seed);
      ({ cast } = past);
      seq += past.events.length;
      events = [...events, ...past.events];
    }
    if (!monthClose && events.length === 0) continue;

    const population = sumOf(settlements, (s) => s.population) + inTransit(travel);
    const births = sumOf(settlements, (s) => s.births) - born;
    const deaths = sumOf(settlements, (s) => s.deaths) - died;
    if (population !== before + births - deaths) throw new ConsistencyError(`people were lost or made on day ${day}`);
    assertConsistent(settlements, cast, trade, rules, `day ${day}`, monthClose);
    const problems = checkTravel(travel, settlements, cast, day);
    if (problems.length > 0) throw new ConsistencyError(`travel, day ${day}: ${problems.join('; ')}`);
    const jobs = settlements.map((s) => s.society.employment);
    frames.push({
      day,
      monthClose,
      label: dateFor(day - 1, state.startYear, calendar).label.slice(0, monthClose ? -3 : undefined),
      births,
      deaths,
      population,
      inTransit: inTransit(travel),
      employed: sumOf(jobs, (j) => j.employed),
      unemployed: sumOf(jobs, (j) => j.unemployed),
      events,
      economy: summary
    });
    if (!monthClose) continue;
    history.push({
      day,
      population: populations(settlements),
      labour: Object.fromEntries(settlements.map((s) => [s.settlementId, s.society.employment.labourSupply])),
      unemployed: Object.fromEntries(settlements.map((s) => [s.settlementId, s.society.employment.unemployed])),
      inTransit: inTransit(travel),
      ancestryPopulation: ancestryCounts(settlements),
      bandits: sumOf(trade.routes, (r) => r.bandits)
    });
  }
  const most: number = limits.maxHistoryPoints;
  return {
    frames,
    state: {
      ...state,
      date: dateFor(day, state.startYear, calendar),
      settlements,
      history: history.length <= most ? history : [history[0], ...history.slice(history.length - most + 1)],
      trade,
      cast,
      travel,
      historySeq: seq,
      ...(plots ? { plots, plotSeq } : {})
    }
  };
}

/** How many named people live in each town. */
export const namedIn = (cast: Cast): Map<string, number> => countBy(cast.people.filter((p) => p.alive), (p) => p.settlementId);
