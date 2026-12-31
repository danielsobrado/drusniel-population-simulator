import type { TalkModel } from './config';

/** Why talk cannot be had. */
export const OBSTACLE = Object.freeze({ graphics: 'graphics', space: 'space' });
export type Obstacle = keyof typeof OBSTACLE;

/** The part of `navigator.gpu` that is asked. */
export interface GraphicsAccess {
  requestAdapter(): Promise<{ readonly features: { has(feature: string): boolean } } | null>;
}

const BYTES_PER_MB = 1e6;
const browserGraphics = (): GraphicsAccess | undefined => (globalThis.navigator as { readonly gpu?: GraphicsAccess } | undefined)?.gpu;

/** Whether the graphics card can run the model at all. Loads nothing. Null: nothing is in the way. */
export async function graphicsObstacle({ features }: Pick<TalkModel, 'features'>, gpu = browserGraphics()): Promise<Obstacle | null> {
  try {
    const adapter = await gpu?.requestAdapter();
    return adapter && features.every((feature) => adapter.features.has(feature)) ? null : OBSTACLE.graphics;
  } catch {
    return OBSTACLE.graphics;
  }
}

/** Whether the browser has room for the download. One that does not say is taken to have it. */
export async function spaceObstacle({ downloadMB }: Pick<TalkModel, 'downloadMB'>, storage: Pick<StorageManager, 'estimate'> | undefined = globalThis.navigator?.storage): Promise<Obstacle | null> {
  try {
    const { quota, usage = 0 } = await storage!.estimate();
    return quota! - usage < downloadMB * BYTES_PER_MB ? OBSTACLE.space : null;
  } catch {
    return null;
  }
}
