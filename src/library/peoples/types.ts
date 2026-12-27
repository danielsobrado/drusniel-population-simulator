export interface CivicIdentity {
  readonly cultureId: string | null;
  readonly cultureSeedId: string | null;
  readonly polityId: string | null;
  readonly faithId: string | null;
}

export interface Identity extends CivicIdentity {
  readonly ancestryId: string;
}

export interface Upbringing {
  readonly cultureId: string | null;
  readonly cultureSeedId: string | null;
  readonly settlementId: string | null;
  readonly householdId: string | null;
}

/** Who lives in a town, set by hand for one scenario. */
export type Assignment = Partial<CivicIdentity> & { readonly ancestryWeights?: Readonly<Record<string, number>> | null };

export interface Infrastructure {
  readonly institutionId: string;
  readonly assetId: string;
  readonly demand: number;
}
