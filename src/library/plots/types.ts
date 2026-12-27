export type PlotStage = 'gathering' | 'preparing' | 'done' | 'failed' | 'exposed' | 'abandoned';
export type TargetKind = 'person' | 'business' | 'settlement';

export interface PlotMember {
  readonly personId: string;
  readonly role: 'leader' | 'member';
  readonly joined: number;
}

/** A secret plan of one or more people. What each step was is in the history, under the plot's id. */
export interface Plot {
  readonly id: string;
  /** A row of `kinds` in the rules. */
  readonly kind: string;
  readonly settlementId: string;
  /** Why the leader began it. */
  readonly reason: string;
  /** What is meant, as a phrase: "burn down Harr's Smithy". */
  readonly aim: string;
  readonly target: { readonly kind: TargetKind; readonly id: string; readonly name: string };
  readonly members: readonly PlotMember[];
  /** Those who know of it without being in it. */
  readonly witnesses: readonly string[];
  readonly stage: PlotStage;
  /** How far the preparations are, 0 to 1. */
  readonly progress: number;
  /** How much the town suspects, 0 to 1. */
  readonly suspicion: number;
  /** How often the town has begun to talk of it. */
  readonly whispers: number;
  readonly began: number;
  /** The event with which it began, once that is recorded. */
  readonly origin: string | null;
  readonly ended: number | null;
  /** Whether the guards found out who was behind it, before or after. */
  readonly known: boolean;
}

export const plotting = (plot: Plot): boolean => plot.stage === 'gathering' || plot.stage === 'preparing';
export const isConspiracy = (plot: Plot): boolean => plot.members.length >= 3;
export const leaderOf = (plot: Plot): string => (plot.members.find((m) => m.role === 'leader') ?? plot.members[0]).personId;
