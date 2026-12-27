/** Land, growth, sky and season from @drusniel/procedural-valleys, with a town set into it. */
import { findValley, VALLEYS, VegetationBuilder, type BuilderJobs, type BuilderResults, type ValleyDefinition } from '@drusniel/procedural-valleys';
import { PICTURE_STYLES, SEASONS, ValleyWorld, type ScenePicture, type SeasonName } from '@drusniel/procedural-valleys/three';
import type { Camera, Object3D, PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { restingWorker } from '../restingWorker';
import { DRESSING, overridden, type HourId, type Quality } from '../../town/dressing';
import type { TownLayout } from '../../town/layout';
import { recipeForTown, settleTown } from '../../town/settle';

export const valleyCatalogue = (): readonly string[] => VALLEYS.map((v) => v.id);
export const VALLEY_STYLES = Object.keys(PICTURE_STYLES);

/** A valley the dressing wishes for, else one of the realm, else any. */
export function valleyFor(wishes: readonly string[], realm: string): ValleyDefinition {
  const id = wishes.find((w) => valleyCatalogue().includes(w));
  return id ? findValley(id) : VALLEYS.find((v) => (v as { realm?: string }).realm === realm) ?? VALLEYS[0];
}

/** Grows valleys as its parent does, then settles the town that is expected into them. */
class TownBuilder extends VegetationBuilder {
  public expected: { readonly layout: TownLayout; readonly street: string } | null = null;

  public override async build<Kind extends keyof BuilderJobs>(kind: Kind, job: BuilderJobs[Kind]): Promise<BuilderResults[Kind]> {
    const { expected } = this;
    const made = await super.build(kind, job);
    if (kind !== 'valley' || !expected) return made;
    return settleTown(made as BuilderResults['valley'], expected.layout, expected.street).meshes as BuilderResults[Kind];
  }
}

export class ValleyProvider {
  public readonly world: ValleyWorld;
  private readonly builder: TownBuilder;

  private readonly scene: Scene;

  public constructor(options: { readonly renderer: WebGPURenderer; readonly scene: Scene; readonly quality: Quality; readonly workers: number }) {
    const hire = (): Worker => restingWorker(() => new Worker(new URL('@drusniel/procedural-valleys/worker', import.meta.url), { type: 'module' }));
    this.builder = new TownBuilder(Array.from({ length: options.workers }, hire), { cacheBytes: 192 * 1024 * 1024 });
    const { renderer, scene, quality } = options;
    this.scene = scene;
    this.world = new ValleyWorld({ renderer, scene, builder: this.builder, detail: quality.detail, shadows: { reach: 62, texels: quality.shadows, every: 2 } });
  }

  /** Opens the valley of a town; false when another was asked for meanwhile. */
  public async open(layout: TownLayout, wish: { readonly valleys: readonly string[]; readonly realm: string; readonly street: string; readonly seed: number; readonly trees: number; readonly hour: HourId }): Promise<boolean> {
    const found = valleyFor(wish.valleys, wish.realm);
    const recipe = overridden('valleys', wish.realm, recipeForTown({ ...found.recipe, seed: wish.seed }, layout.reach, wish.trees));
    this.builder.expected = { layout, street: wish.street };
    const opened = await this.world.open({ ...found, recipe }, this.lightAt(wish.hour, found));
    return opened !== null;
  }

  /** Below ground and in the dusk of their own, valleys keep the light they were made with. */
  private lightAt(hour: HourId, { light, recipe }: Pick<ValleyDefinition, 'light' | 'recipe'>): Partial<ValleyDefinition['light']> {
    const { preset, elevation } = DRESSING.hours[hour];
    return (recipe.land.roof ?? 0) > 0 ? {} : { ...light, preset, elevation };
  }

  /** Whether rock is overhead instead of the sky, so that no weather and no hour comes in. */
  public get below(): boolean {
    return (this.world.valley?.definition.recipe.land.roof ?? 0) > 0;
  }

  public setHour(hour: HourId): void {
    const definition = this.world.valley?.definition;
    if (definition) this.world.setLight({ ...definition.light, ...this.lightAt(hour, definition) });
  }

  public setStyle(style: string): void {
    this.world.setStyle(style in PICTURE_STYLES ? style : 'realistic');
  }

  public setSeason(season: string): void {
    if (!this.below && season in SEASONS) this.world.kit.environment.setSeason(season as SeasonName);
  }

  public update(camera: Camera, seconds: number, focus: Vector3): void {
    this.world.update(camera, seconds, focus);
  }

  public draw(camera: PerspectiveCamera): void {
    this.world.draw(camera);
  }

  /**
   * Makes the shaders of an object side by side, off the page's thread, instead of one after another when it is first
   * drawn. Needs a picture drawn before; without one they are made while drawing, as three.js does by itself.
   */
  public async compile(object: Object3D, camera: PerspectiveCamera): Promise<void> {
    // The world keeps the picture that can do this to itself.
    const { picture } = this.world as unknown as { readonly picture?: Partial<Pick<ScenePicture, 'compile'>> | null };
    await picture?.compile?.(object, camera, this.scene);
  }

  public dispose(): void {
    this.world.dispose();
    this.builder.dispose();
  }
}
