import type { Scope } from '@drusniel/population-simulator';
import scenes from '../config/scenes.generated.json';
import settings from '../config/settings.generated.json';

/** Towns of a state by its name, `most` of them: the largest with those nearest to it. */
export type SceneScope = Scope | { readonly type: 'state'; readonly name: string; readonly most: number };

export interface LabScene {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly scope: SceneScope;
  readonly seed: number;
  readonly days: number;
  readonly changes?: Readonly<Record<string, unknown>>;
  readonly open?: string;
}

export interface Field {
  readonly path: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const SCENES = (scenes as unknown as { scenes: readonly LabScene[] }).scenes;
export const GROUPS = settings.groups as readonly { readonly id: string; readonly label: string; readonly fields: readonly Field[] }[];
