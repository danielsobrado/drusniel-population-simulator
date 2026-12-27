/**
 * Copies of one house, drawn together: as the crowd of the house library, with the same levels at the same distances.
 * The nearest are drawn first, so that what they hide costs less, and shadows are left to `HouseShadows`.
 */
import type { HouseCopy, HouseObject } from '@drusniel/procedural-house/three';
import { Frustum, Group, InstancedMesh, LOD, Matrix4, Object3D, Sphere, Vector3, type BufferAttribute, type BufferGeometry, type Camera, type Material, type Mesh } from 'three/webgpu';

/** Share of a distance by which one must come closer again before the finer level returns. */
const STAY = 0.92;

/** What the graphics card has is not kept a second time. three.js still reads the kind of array, never its numbers. */
function letGo({ attributes, index }: BufferGeometry): void {
  for (const attribute of [...Object.values(attributes), ...(index ? [index] : [])] as BufferAttribute[]) {
    if (attribute.array.length > 0) attribute.array = new (attribute.array.constructor as new (length: number) => typeof attribute.array)(0);
  }
}

interface Level {
  readonly from: number;
  readonly meshes: readonly InstancedMesh[];
  shown: string;
}

export interface Caster {
  readonly geometry: BufferGeometry;
  readonly material: Material;
}

export class HouseCrowd {
  public readonly object = new Group();
  /** What throws the shadows: the middle level, as in the house library. */
  public readonly casters: readonly Caster[];
  public readonly places: readonly Matrix4[];
  public readonly spheres: readonly Sphere[];
  /** While shaders are made, three.js goes through the motions of drawing before anything is on the graphics card. */
  public rehearsal = false;
  private readonly origins: readonly Vector3[];
  private readonly levels: readonly Level[];
  private readonly nearest: number[];
  private readonly eye = new Vector3();
  private readonly toClip = new Matrix4();
  private readonly frustum = new Frustum();

  public constructor(house: HouseObject, copies: readonly HouseCopy[], contact: Mesh) {
    this.object.name = 'house-crowd';
    const at = new Object3D();
    this.places = copies.map(({ x, y = 0, z, yaw }) => {
      at.position.set(x, y, z);
      at.rotation.y = yaw;
      at.updateMatrix();
      return at.matrix.clone();
    });
    this.origins = this.places.map((place) => new Vector3().setFromMatrixPosition(place));
    const [low, high] = [new Vector3(...house.meshes[0].bounds.min), new Vector3(...house.meshes[0].bounds.max)];
    const ball = new Sphere(low.clone().add(high).multiplyScalar(0.5), low.distanceTo(high) / 2);
    this.spheres = this.places.map((place) => ball.clone().applyMatrix4(place));
    this.nearest = copies.map(() => 0);
    const distances = house.object instanceof LOD ? house.object.levels.map((l) => l.distance) : [0];
    this.levels = house.levels.map((level, i) => ({ from: distances[i], meshes: (level.children as Mesh[]).map((part) => this.copiesOf(part)), shown: '' }));
    const middle = house.levels[Math.max(0, house.meshes.findIndex((m) => m.level === 'middle'))];
    this.casters = (middle.children as Mesh[]).filter((part) => part.castShadow).map((part) => ({ geometry: part.geometry, material: part.material as Material }));
    const ground = this.copiesOf(contact);
    ground.position.copy(contact.position);
    ground.renderOrder = contact.renderOrder;
    this.fill([ground], this.places.map((_, i) => i));
  }

  private copiesOf({ geometry, material, name, receiveShadow }: Mesh): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material as Material, this.places.length);
    Object.assign(mesh, { name, receiveShadow, frustumCulled: false, count: 0, visible: false });
    mesh.onAfterRender = () => {
      if (!this.rehearsal) letGo(geometry);
    };
    this.object.add(mesh);
    return mesh;
  }

  private fill(meshes: readonly InstancedMesh[], copies: readonly number[]): void {
    for (const mesh of meshes) {
      copies.forEach((copy, i) => mesh.setMatrixAt(i, this.places[copy]));
      mesh.count = copies.length;
      mesh.visible = copies.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Call it before drawing. It picks a level for each copy and leaves out what the camera does not see. */
  public update(camera: Camera): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const seen: { copy: number; far: number }[][] = this.levels.map(() => []);
    this.spheres.forEach((sphere, copy) => {
      if (!this.frustum.intersectsSphere(sphere)) return;
      const far = this.eye.distanceTo(this.origins[copy]);
      let level = 0;
      for (let i = 1; i < this.levels.length; i += 1) {
        const { from } = this.levels[i];
        if (far >= (i <= this.nearest[copy] ? from * STAY : from)) level = i;
      }
      this.nearest[copy] = level;
      seen[level].push({ copy, far });
    });
    this.levels.forEach((level, i) => {
      const copies = seen[i].sort((a, b) => a.far - b.far).map((s) => s.copy);
      const shown = copies.join();
      if (shown === level.shown) return;
      level.shown = shown;
      this.fill(level.meshes, copies);
    });
  }

  /** The house stays; its owner disposes of it. */
  public dispose(): void {
    this.object.removeFromParent();
    for (const mesh of this.object.children as InstancedMesh[]) mesh.dispose();
  }
}
