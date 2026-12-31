import generated from '../../config/talk.generated.json';
import type { Regard } from '../people/regard';

export interface TalkModel {
  /** As in the model list of @mlc-ai/web-llm. */
  readonly id: string;
  readonly name: string;
  readonly licence: string;
  readonly source: string;
  readonly downloadMB: number;
  readonly memoryMB: number;
  /** What the graphics card has to offer. */
  readonly features: readonly string[];
}

export interface TalkConfig {
  readonly storage: { readonly enabled: string; readonly downloaded: string };
  readonly model: TalkModel;
  /** Where @mlc-ai/web-llm keeps what it has downloaded. */
  readonly caches: readonly string[];
  readonly reply: { readonly maxTokens: number; readonly temperature: number; readonly stallSeconds: number };
  readonly conversation: { readonly history: number; readonly longest: number };
  readonly prompt: {
    readonly opening: string;
    readonly factsHeading: string;
    readonly rulesHeading: string;
    readonly rules: readonly string[];
    readonly regard: Readonly<Record<Regard['kind'], string>>;
  };
  readonly words: {
    readonly setting: { readonly title: string; readonly about: string; readonly kept: string; readonly remove: string };
    readonly agree: string;
    readonly plain: string;
    readonly notice: Readonly<Record<'checking' | 'consent' | 'loading' | 'graphics' | 'space' | 'stopped' | 'unloaded', string>>;
  };
}

/** `config/talk.yaml` as it was built in. */
export const TALK_CONFIG: TalkConfig = generated;
