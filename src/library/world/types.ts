/** Settings as they stand in `config/*.yaml`; the comments there explain every value. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Settings = Record<string, any>;

/** What the simulation runs under. */
export interface Rules {
  readonly simulation: Settings;
  readonly society: Settings;
  readonly economy: Settings;
  readonly peoples: Settings;
}

/** Everything that turns a map into a world. */
export interface SimulatorConfig {
  readonly world: Settings;
  readonly npc: Settings;
  readonly pilot: Settings;
  readonly rules: Rules;
}

export interface Good {
  readonly name: string;
  readonly tags: readonly string[];
}

export interface TownRecord {
  readonly id: string;
  readonly sourceId: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly cell: number;
  readonly stateId: string | null;
  readonly stateName: string;
  readonly provinceId: string | null;
  readonly provinceName: string | null;
  readonly cultureId: string | null;
  readonly cultureName: string | null;
  readonly faithId: string | null;
  readonly capital: boolean;
  readonly port: boolean;
  readonly population: number;
  readonly populationPoints: number;
  readonly class: string;
  readonly azgaarType: string | null;
  readonly azgaarGroup: string | null;
  readonly civicFeatures: readonly string[];
  readonly geography: {
    readonly biome: string | null;
    readonly heightIndex: number | null;
    readonly coastal: boolean;
    readonly riverCell: boolean;
    readonly feature: number | null;
  };
  readonly economy: {
    readonly extractedGoods: readonly Good[];
    readonly craftedGoods: readonly Good[];
    readonly marketCenter: boolean;
    readonly marketId: number | null;
  };
}

export interface RegionSummary {
  readonly id: string;
  readonly sourceId: number;
  readonly name: string;
  readonly settlementCount: number;
  readonly settlementPopulation: number;
}

export interface StateSummary extends RegionSummary {
  readonly fullName: string;
  readonly color: string | null;
  readonly ruralPopulation: number;
}

export interface MapIdentity {
  readonly mapId: string;
  readonly name: string;
  readonly sourceMapName: string | null;
  readonly sourceFingerprint: string;
  readonly azgaarVersion: string | null;
  readonly seed: string | null;
}

export interface WorldAudit {
  readonly identity: MapIdentity;
  readonly sourceSettings: {
    readonly populationRate: number;
    readonly urbanization: number;
    readonly urbanInhabitantsPerPoint: number;
    readonly ruralInhabitantsPerPoint: number;
    readonly distanceUnit: string;
    readonly distanceScale: number;
    readonly year: number | null;
    readonly era: string | null;
  };
  readonly mapSize: { readonly width: number; readonly height: number };
  readonly counts: Readonly<Record<'settlements' | 'provinces' | 'states' | 'cultures', number>>;
  readonly population: { readonly named: number; readonly rural: number; readonly total: number };
  readonly classDistribution: readonly {
    readonly id: string;
    readonly label: string;
    readonly minPopulation: number;
    readonly maxPopulation: number | null;
    readonly count: number;
    readonly population: number;
  }[];
  readonly invalidRecords: readonly { readonly sourceId: number; readonly name: unknown; readonly reason: string }[];
  readonly removedCount: number;
  readonly settlements: readonly TownRecord[];
  readonly states: readonly StateSummary[];
  readonly provinces: readonly (RegionSummary & { readonly stateId: string | null })[];
  readonly cultures: readonly RegionSummary[];
}
