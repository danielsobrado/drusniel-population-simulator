/** Boulders from @drusniel/procedural-stone, with the material it has for this renderer. */
import { createRockRecipe, listStonePresets } from '@drusniel/procedural-stone/presets';
import { createRockGeometry, RockBuilder } from '@drusniel/procedural-stone/three';
import { createRockNodeMaterial } from '@drusniel/procedural-stone/webgpu';
import { Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three/webgpu';
import { overridden } from '../../town/dressing';

export interface StonePlace {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly size: number;
}

interface BuiltRock {
  readonly parts: readonly { readonly geometry: BufferGeometry; readonly matrix: Matrix4 }[];
  readonly material: Material;
  readonly radius: number;
}

const DETAIL = 0.45;

export const stoneCatalogue = (): readonly string[] => listStonePresets().map((p) => p.id);

export class StoneProvider {
  private readonly builder = new RockBuilder(() => new Worker(new URL('@drusniel/procedural-stone/worker', import.meta.url), { type: 'module' }));
  private readonly built = new Map<string, Promise<BuiltRock>>();

  private rock(id: string, realm: string): Promise<BuiltRock> {
    const key = `${realm}|${id}`;
    const known = this.built.get(key);
    if (known) return known;
    const recipe = overridden('stones', realm, createRockRecipe(id));
    const made = this.builder.build(recipe, [DETAIL]).then(([scene]): BuiltRock => ({
      parts: scene.parts.map((part) => ({
        geometry: createRockGeometry(part),
        matrix: new Matrix4().compose(new Vector3(...part.position), new Quaternion().setFromEuler(new Euler(0, part.yaw, 0)), new Vector3().setScalar(part.scale))
      })),
      material: createRockNodeMaterial(recipe),
      radius: Math.max(0.1, scene.radius)
    }));
    this.built.set(key, made);
    made.catch(() => this.built.delete(key));
    return made;
  }

  /** Copies of one rock; `size` is the radius each should have, in metres. */
  public async group(id: string, realm: string, places: readonly StonePlace[]): Promise<Group> {
    const { parts, material, radius } = await this.rock(id, realm);
    const group = new Group();
    const at = new Matrix4();
    for (const { geometry, matrix } of parts) {
      const mesh = new InstancedMesh(geometry, material, places.length);
      places.forEach(({ x, y, z, yaw, size }, i) => {
        at.compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(0, yaw, 0)), new Vector3().setScalar(size / radius));
        mesh.setMatrixAt(i, at.multiply(matrix));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  public dispose(): void {
    this.builder.dispose();
    for (const made of this.built.values()) {
      void made.then(({ parts, material }) => {
        parts.forEach((p) => p.geometry.dispose());
        material.dispose();
      }, () => undefined);
    }
    this.built.clear();
  }
}
