/** The state of a scenario. It is plain data: save it as JSON, and it goes on exactly where it stopped. */
import type { Plot } from '../plots/types';
import type { CivicIdentity, Identity, Infrastructure, Upbringing } from '../peoples/types';
import type { TravelPath } from '../world/paths';

export const STATE_SCHEMA_VERSION = 14;

export const BANDS = ['children', 'adults', 'elders'] as const;
export type Band = (typeof BANDS)[number];

export interface Cohorts {
  readonly children: number;
  readonly adults: number;
  readonly elders: number;
}

export const totalOf = (c: Cohorts): number => c.children + c.adults + c.elders;

/* Travel */

export interface TravelIncident {
  readonly day: number;
  readonly kind: 'bandits' | 'storm' | 'road-closure' | 'destination-full';
  readonly delayDays: number;
}

export interface Journey {
  readonly id: string;
  readonly routeId: string;
  readonly originId: string;
  readonly destinationId: string;
  readonly reason: string;
  readonly departDay: number;
  readonly arriveDay: number;
  readonly status: 'departing' | 'traveling' | 'delayed' | 'returning' | 'arrived' | 'returned';
  readonly ancestries: Readonly<Record<string, Cohorts>>;
  readonly householdSlots: number;
  readonly personIds: readonly string[];
  readonly incidents: readonly TravelIncident[];
  readonly news: readonly string[];
}

export const underWay = (j: Journey): boolean => j.status !== 'arrived' && j.status !== 'returned';

export interface TravelState {
  readonly routes: readonly TravelPath[];
  readonly journeys: readonly Journey[];
  readonly sequence: number;
  /** News that each town has to tell, newest last. */
  readonly news: Readonly<Record<string, readonly string[]>>;
  readonly newsPublishedDays: Readonly<Record<string, number>>;
  readonly newsWitnesses: Readonly<Record<string, readonly string[]>>;
  readonly pendingIncidents: readonly Incident[];
}

/* Society */

/** Households of one composition; `adults` and so on are totals over the group. */
export interface HouseholdGroup {
  readonly kind: string;
  readonly label: string;
  readonly households: number;
  readonly adults: number;
  readonly children: number;
  readonly elders: number;
}

export interface HousingStock {
  readonly type: string;
  readonly label: string;
  readonly buildings: number;
  /** Households it has room for. */
  readonly capacity: number;
  readonly occupied: number;
  readonly vacant: number;
}

export interface Business {
  readonly id: string;
  readonly settlementId: string;
  readonly kind: string;
  readonly name: string;
  readonly sector: string;
  readonly profession: string;
  readonly good: string | null;
  /** Posts. */
  readonly staff: number;
  /** Copper for a worker's day. */
  readonly wage: number;
  readonly filled: number;
  /** Why it exists, when the map says so. */
  readonly evidence: string | null;
  /** The trader who paid for it, if it opened during a run. */
  readonly ownerId: string | null;
  readonly openedDay: number | null;
  /** Months in a row with no worker. */
  readonly idleMonths: number;
}

export interface Employment {
  readonly labourSupply: number;
  readonly employed: number;
  readonly unemployed: number;
  readonly vacancies: number;
  readonly wageBillPerMonth: number;
}

export interface SectorEmployment {
  readonly sector: string;
  readonly businesses: number;
  readonly demand: number;
  readonly filled: number;
}

export interface Need {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly status: 'ok' | 'strained' | 'critical';
  readonly explanation: string;
}

export interface Society {
  readonly households: readonly HouseholdGroup[];
  readonly housing: readonly HousingStock[];
  readonly overcrowdedHouseholds: number;
  readonly businesses: readonly Business[];
  readonly employment: Employment;
  readonly sectors: readonly SectorEmployment[];
  readonly needs: readonly Need[];
}

/** Last month's births, deaths and moves: the named people are drawn from exactly these. */
export interface Vitals {
  readonly births: number;
  readonly deaths: Readonly<Partial<Record<Band, number>>>;
  readonly immigrants: number;
  readonly emigrants: number;
  readonly birthsByAncestry: Readonly<Record<string, number>>;
  readonly deathsByAncestry: Readonly<Record<string, Readonly<Record<Band, number>>>>;
  readonly emigrantsByAncestry: Readonly<Record<string, Cohorts>>;
}

export const NO_VITALS: Vitals = {
  births: 0,
  deaths: {},
  immigrants: 0,
  emigrants: 0,
  birthsByAncestry: {},
  deathsByAncestry: {},
  emigrantsByAncestry: {}
};

export interface ClimateState {
  readonly month: number;
  readonly profile: string;
  readonly season: string;
  readonly rainfall: number;
  readonly yieldFactor: number;
  readonly hazard: 'drought' | 'flood' | null;
}

/* Economy */

/** `units` a month with every post filled; `inputs` a month at that rate. */
export interface ProductionLine {
  readonly good: string;
  readonly source: 'workshop' | 'extraction' | 'hinterland';
  readonly units: number;
  readonly inputs: Readonly<Record<string, number>>;
  readonly produced: number;
  /** `staff`, the input that ran out, or null at full output. */
  readonly limitedBy: string | null;
}

export interface FoodBalance {
  readonly ruralPopulation: number;
  readonly hinterlandCells: number;
  readonly local: number;
  readonly hinterland: number;
  readonly eaten: number;
  readonly wanted: number;
  /** Eaten of what was wanted last month; hunger kills. */
  readonly security: number;
  readonly selfSufficiency: number;
  readonly yieldFactor: number;
  readonly spoiled: number;
}

export interface FinanceTier {
  readonly name: string;
  readonly households: number;
  readonly savings: number;
  readonly arrears: number;
  readonly income: number;
  readonly spent: number;
  readonly foodAccess: number;
}

export interface HouseholdFinances {
  readonly tiers: readonly FinanceTier[];
  readonly foodAccess: number;
  readonly strugglingHouseholds: number;
  readonly hardshipMonths: number;
}

export type Goods = Readonly<Record<string, number>>;

export interface SettlementEconomy {
  readonly marketId: number | null;
  readonly settlementClass: string;
  /** Days by caravan to the market's centre. */
  readonly travelDays: number;
  readonly baselinePopulation: number;
  readonly inventory: Goods;
  readonly production: readonly ProductionLine[];
  readonly consumption: Goods;
  readonly bought: Goods;
  readonly sold: Goods;
  readonly shortages: readonly { readonly good: string; readonly wanted: number; readonly obtained: number }[];
  readonly food: FoodBalance;
  readonly finances: HouseholdFinances;
  readonly treasury: number;
  readonly tradeBalance: number;
  readonly taxPaid: number;
  readonly escortCost: number;
  readonly lostToBandits: number;
  readonly businessSeq: number;
  readonly opened: number;
  readonly closed: number;
}

export interface MarketGood {
  readonly basePrice: number;
  readonly price: number;
  readonly stock: number;
  readonly outsideSupply: number;
  readonly outsideDemand: number;
  readonly demand: number;
  readonly supplied: number;
  readonly left: number;
}

export interface Market {
  readonly marketId: number;
  readonly centerSettlementId: string;
  readonly centerName: string;
  readonly centerInScope: boolean;
  readonly goods: Readonly<Record<string, MarketGood>>;
  readonly priceHistory: readonly { readonly day: number; readonly prices: Goods }[];
  readonly taxRates: Goods;
  readonly taxRevenue: number;
}

export interface Caravan {
  readonly id: string;
  readonly kind: 'sale' | 'purchase';
  readonly marketId: number;
  readonly fromId: string;
  readonly fromName: string;
  readonly toId: string;
  readonly toName: string;
  readonly cargo: Goods;
  readonly value: number;
  readonly departDay: number;
  readonly arriveDay: number;
  readonly routeId: string | null;
  readonly traderId: string | null;
  readonly traderName: string | null;
  readonly guards: number;
  readonly lost: Goods;
  /** Worth of what was hidden from the market's tax. */
  readonly smuggled: number;
  readonly caught: boolean;
  readonly repositioning: boolean;
  readonly carrierId: string | null;
  readonly delayDays: number;
  readonly delayReason: string | null;
  readonly news: readonly string[];
}

/** The road or sea lane between a town and its market, and the bandits or pirates who work it. */
export interface Route {
  readonly id: string;
  readonly mode: 'land' | 'sea';
  readonly settlementId: string;
  readonly settlementName: string;
  readonly marketId: number;
  readonly centerName: string;
  readonly days: number;
  readonly path: TravelPath | null;
  readonly bandits: number;
  readonly floor: number;
  readonly lair: string | null;
  readonly raidChance: number;
  readonly guardsWanted: number;
  readonly recruits: number;
  readonly removed: number;
  readonly loot: Goods;
  readonly raids: number;
  readonly lootValue: number;
  readonly reserve: readonly string[];
}

export interface Personality {
  readonly greed: number;
  readonly caution: number;
  readonly honesty: number;
}

export interface Scorecard {
  readonly trips: number;
  readonly valueCarried: number;
  readonly commission: number;
  readonly taxPaid: number;
  readonly taxEvaded: number;
  readonly smuggled: number;
  readonly caught: number;
  readonly fines: number;
  readonly raids: number;
  readonly lossesValue: number;
  readonly guardsHired: number;
  readonly reputation: number;
  readonly livingCosts: number;
  readonly dividends: number;
  readonly invested: number;
}

/** A caravan master, whose character decides on escorts and smuggling. */
export interface Trader {
  readonly id: string;
  readonly name: string;
  readonly settlementId: string;
  readonly settlementName: string;
  readonly routeId: string;
  readonly personality: Personality;
  readonly scorecard: Scorecard;
  readonly household: { readonly adults: number; readonly children: number };
  /** Below zero is debt. */
  readonly purse: number;
  readonly owns: readonly string[];
  readonly busyUntil: number;
  readonly active: boolean;
  readonly dismissedDay: number | null;
}

export interface Trade {
  readonly markets: readonly Market[];
  readonly caravans: readonly Caravan[];
  readonly delivered: readonly Caravan[];
  readonly caravanSeq: number;
  readonly routes: readonly Route[];
  readonly traders: readonly Trader[];
  readonly traderSeq: number;
}

/* People */

export type Role = 'child' | 'worker' | 'unemployed' | 'retired' | 'trader' | 'outlaw' | 'imprisoned';

export interface LifeEvent {
  readonly day: number;
  readonly kind: string;
  readonly text: string;
  readonly eventId: string | null;
}

/** Something learned second-hand. What people saw themselves, or what the whole town knows, is worked out instead. */
export interface Knowledge {
  readonly eventId: string;
  readonly learnedDay: number;
  readonly how: 'told' | 'rumour';
  readonly fromId: string | null;
  readonly confidence: number;
}

export interface Profile {
  readonly temperament: 'reserved' | 'sociable' | 'assertive';
  readonly values: readonly string[];
}

export interface Person {
  readonly id: string;
  readonly name: string;
  readonly family: string;
  readonly sex: 'female' | 'male';
  /** Day of the scenario; negative for people born before it. */
  readonly birthDay: number;
  readonly settlementId: string;
  readonly birthplaceId: string | null;
  readonly householdId: string;
  readonly journeyId: string | null;
  readonly visited: Readonly<Record<string, number>>;
  readonly identity: Identity;
  readonly upbringing: Upbringing;
  readonly role: Role;
  readonly businessId: string | null;
  readonly profession: string | null;
  readonly traderId: string | null;
  /** The road that an outlaw works. */
  readonly routeId: string | null;
  readonly personality: Personality;
  readonly profile: Profile | null;
  readonly idleMonths: number;
  readonly releaseDay: number | null;
  readonly retired: boolean;
  readonly backstory: boolean;
  readonly alive: boolean;
  readonly deathDay: number | null;
  readonly cause: string | null;
  /** The latest events; the history keeps them all. */
  readonly events: readonly LifeEvent[];
  readonly timeline: readonly string[];
  readonly knowledge: readonly Knowledge[];
}

export interface NamedHousehold {
  readonly id: string;
  readonly settlementId: string;
  readonly family: string;
  readonly kind: string;
  readonly housing: string;
  readonly homeId: string | null;
}

export interface Dwelling {
  readonly id: string;
  readonly settlementId: string;
  readonly type: string;
  readonly capacity: number;
  readonly households: readonly string[];
}

export type TieKind = 'parent' | 'spouse' | 'sibling' | 'friend' | 'rival' | 'mentor' | 'employer';

/**
 * A tie between two people, or a business and its worker. Read "a is the kind of b" for parent, mentor and
 * employer; the others go both ways. Living together establishes nothing by itself.
 */
export interface Relationship {
  readonly id: string;
  readonly kind: TieKind;
  readonly a: string;
  readonly b: string;
  /** Negative before the scenario began. */
  readonly since: number;
  readonly until: number | null;
  /** The event that made it, or `generated` for a reconstructed past. */
  readonly origin: string | null;
  readonly trust: number;
  readonly facts: Readonly<Record<string, Fact>>;
}

export interface AncestryNames {
  readonly female: readonly string[];
  readonly male: readonly string[];
  readonly family: readonly string[];
}

export interface NamePool {
  readonly given: readonly string[];
  readonly family: readonly string[];
  readonly styles: Readonly<Record<string, AncestryNames>>;
}

export interface Cast {
  readonly people: readonly Person[];
  readonly households: readonly NamedHousehold[];
  readonly dwellings: readonly Dwelling[];
  readonly names: Readonly<Record<string, NamePool>>;
  readonly seq: Readonly<Record<string, number>>;
  /** Names of birthplaces outside the scenario. */
  readonly places: Readonly<Record<string, string>>;
  readonly relationships: readonly Relationship[];
  readonly relSeq: number;
  readonly budget: Readonly<Record<string, number>>;
  readonly deaths: number;
  readonly births: number;
  readonly arrivals: number;
}

/* History */

export type Fact = number | string | boolean | null;

export interface Participant {
  readonly personId: string;
  readonly role: string;
}

export interface Effect {
  readonly entityId: string;
  readonly kind: string;
  readonly severity: number;
}

/** One thing that happened, recorded once and linked to everyone it touched. */
export interface HistoryEvent {
  readonly schemaVersion: number;
  readonly id: string;
  readonly seq: number;
  /** Negative before the scenario began. */
  readonly day: number;
  readonly datePrecision: 'day' | 'month' | 'year' | 'approximate';
  readonly kind: string;
  readonly category: string;
  readonly source: 'simulation' | 'imported' | 'generated-prehistory' | 'inferred' | 'player' | 'intervention';
  readonly settlementId: string | null;
  readonly locationId: string | null;
  readonly routeId: string | null;
  readonly businessId: string | null;
  readonly caravanId: string | null;
  readonly householdId: string | null;
  readonly participants: readonly Participant[];
  readonly relatedEntities: readonly string[];
  readonly facts: Readonly<Record<string, Fact>>;
  /** Earlier events that led to it. */
  readonly causedBy: readonly string[];
  readonly effects: readonly Effect[];
  /** 1 to 5. */
  readonly importance: number;
  readonly visibility: 'public' | 'settlement' | 'household' | 'participants' | 'private';
  readonly summary: string;
}

/** Something that happened, before it is recorded. */
export interface Incident {
  readonly kind: string;
  readonly message: string;
  readonly day?: number;
  readonly precision?: HistoryEvent['datePrecision'];
  readonly settlementId?: string | null;
  readonly locationId?: string | null;
  readonly routeId?: string | null;
  readonly businessId?: string | null;
  readonly caravanId?: string | null;
  readonly householdId?: string | null;
  /** The one person it is about, where `participants` says no more. */
  readonly person?: string;
  readonly role?: string;
  /** The caravan master, by the id of the trade record. */
  readonly trader?: string | null;
  readonly value?: number;
  readonly guards?: number;
  readonly participants?: readonly Participant[];
  readonly relatedEntities?: readonly string[];
  readonly facts?: Readonly<Record<string, Fact>>;
  readonly effects?: readonly Effect[];
  readonly causedBy?: readonly string[];
  readonly source?: HistoryEvent['source'];
  readonly category?: string;
  readonly importance?: number;
  readonly visibility?: HistoryEvent['visibility'];
  /** What happened just before in the same month and led to this. */
  readonly because?: Incident;
  /** Ties that this made. */
  readonly ties?: readonly string[];
}

/* Scenario */

export interface SettlementState {
  readonly settlementId: string;
  readonly sourceId: number;
  readonly name: string;
  readonly population: number;
  readonly cohorts: Cohorts;
  readonly births: number;
  readonly deaths: number;
  readonly immigrants: number;
  readonly emigrants: number;
  readonly vitals: Vitals;
  readonly society: Society;
  readonly economy: SettlementEconomy;
  readonly identity: CivicIdentity;
  readonly ancestries: Readonly<Record<string, Cohorts>>;
  readonly infrastructure: readonly Infrastructure[];
  readonly environment: string | null;
  readonly climate: ClimateState;
}

export interface CalendarDate {
  /** Days since the scenario began. */
  readonly day: number;
  readonly year: number;
  readonly month: number;
  readonly dayOfMonth: number;
  readonly label: string;
}

/** The figures of one closed month. */
export interface HistoryPoint {
  readonly day: number;
  readonly population: Readonly<Record<string, number>>;
  readonly labour: Readonly<Record<string, number>>;
  readonly unemployed: Readonly<Record<string, number>>;
  readonly inTransit: number;
  readonly ancestryPopulation: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly bandits: number;
}

export interface ScenarioState {
  readonly schemaVersion: number;
  readonly scenarioId: string;
  readonly world: { readonly mapId: string; readonly sourceFingerprint: string };
  readonly seed: number;
  readonly startYear: number;
  readonly date: CalendarDate;
  readonly settlements: readonly SettlementState[];
  readonly history: readonly HistoryPoint[];
  readonly trade: Trade;
  readonly cast: Cast;
  readonly travel: TravelState;
  readonly historySeq: number;
  /** Plots, those under way and the latest that ended; none where the rules have none. */
  readonly plots?: readonly Plot[];
  readonly plotSeq?: number;
}

/** What one close of a month, or one eventful day, came to. */
export interface Frame {
  readonly day: number;
  readonly monthClose: boolean;
  readonly label: string;
  readonly births: number;
  readonly deaths: number;
  readonly population: number;
  readonly inTransit: number;
  readonly employed: number;
  readonly unemployed: number;
  readonly events: readonly HistoryEvent[];
  readonly economy: EconomySummary | null;
}

export interface EconomySummary {
  readonly shortages: number;
  readonly caravans: number;
  readonly tradeValue: number;
  readonly foodSecurity: number;
  readonly bandits: number;
  readonly raids: number;
  readonly caught: number;
}
