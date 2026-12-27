/**
 * The shadows of houses, which stand still. Their depth as the sun sees it is drawn once and kept, and only drawn again
 * when the light, the place it follows or the houses change. In every shadow map of the frames between, one square lays
 * that depth down texel by texel, and trees and people are drawn over it as before.
 */
import { HOUSE_SHADOW_LAYER } from '@drusniel/procedural-house/three';
import {
  BackSide, DepthTexture, DoubleSide, FloatType, FrontSide, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, PlaneGeometry, RedFormat, RenderTarget, Scene, type DirectionalLight, type Material, type Object3D,
  type OrthographicCamera, type Side, type WebGPURenderer
} from 'three/webgpu';
import { ivec2, screenCoordinate, textureLoad } from 'three/tsl';
import type { HouseCrowd } from './HouseCrowd';

/** The side that three.js draws into a shadow map. */
const OTHER: Readonly<Record<Side, Side>> = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };
const castingSide = ({ shadowSide, side }: Material): Side => shadowSide ?? OTHER[side];

function isShown(object: Object3D | null): boolean {
  for (let at = object; at; at = at.parent) if (!at.visible) return false;
  return true;
}

export class HouseShadows {
  /** Lays the kept depth into the shadow map. Belongs into the scene that is drawn; only the sun sees it. */
  public readonly cover: Mesh;
  private readonly scene = new Scene();
  private readonly target: RenderTarget;
  private readonly materials = new Map<Side, MeshBasicNodeMaterial>();
  private readonly crowds = new Map<HouseCrowd, InstancedMesh[]>();
  private readonly drawnFor = new Matrix4();
  private readonly wanted = new Matrix4();
  private readonly shape = new Matrix4();
  private stale = true;

  public constructor(private readonly sun: DirectionalLight) {
    const { width, height } = sun.shadow.mapSize;
    const depthTexture = new DepthTexture(width, height, FloatType);
    this.target = new RenderTarget(width, height, { format: RedFormat, depthTexture });
    const material = new MeshBasicNodeMaterial({ side: DoubleSide });
    material.depthNode = textureLoad(depthTexture, ivec2(screenCoordinate));
    this.cover = new Mesh(new PlaneGeometry(2, 2), material);
    Object.assign(this.cover, { name: 'house-shadows', castShadow: true, frustumCulled: false, matrixAutoUpdate: false, matrixWorldAutoUpdate: false, renderOrder: -10 });
    this.cover.layers.set(HOUSE_SHADOW_LAYER);
    this.scene.matrixWorldAutoUpdate = false;
  }

  private materialFor(side: Side): MeshBasicNodeMaterial {
    const known = this.materials.get(side) ?? new MeshBasicNodeMaterial({ side, colorWrite: false, fog: false });
    this.materials.set(side, known);
    return known;
  }

  public add(crowd: HouseCrowd): void {
    const meshes = crowd.casters.map(({ geometry, material }) => {
      const mesh = new InstancedMesh(geometry, this.materialFor(castingSide(material)), crowd.places.length);
      mesh.frustumCulled = false;
      return mesh;
    });
    this.crowds.set(crowd, meshes);
    this.scene.add(...meshes);
    this.stale = true;
  }

  public remove(crowd: HouseCrowd): void {
    for (const mesh of this.crowds.get(crowd) ?? []) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.stale = this.crowds.delete(crowd) || this.stale;
  }

  /** Something that throws a shadow came into view or went. */
  public refresh(): void {
    this.stale = true;
  }

  /** Call it before drawing, when the sun stands where it will. */
  public update(renderer: WebGPURenderer): void {
    const { sun, wanted } = this;
    if (!sun.castShadow) return;
    sun.shadow.updateMatrices(sun);
    const camera = sun.shadow.camera as OrthographicCamera;
    wanted.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.stale && wanted.equals(this.drawnFor)) return;
    this.stale = false;
    this.drawnFor.copy(wanted);
    // A square across all that the light sees, half way into its depth.
    this.cover.matrixWorld.copy(camera.matrixWorld).multiply(this.shape.makeScale(camera.right, camera.top, 1).setPosition(0, 0, -(camera.near + camera.far) / 2));
    const frustum = sun.shadow.getFrustum();
    for (const [{ object, places, spheres }, meshes] of this.crowds) {
      const reached = isShown(object) ? places.filter((_, i) => frustum.intersectsSphere(spheres[i])) : [];
      for (const mesh of meshes) {
        reached.forEach((place, i) => mesh.setMatrixAt(i, place));
        mesh.count = reached.length;
        mesh.visible = reached.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(before);
    sun.shadow.needsUpdate = true;
  }

  public dispose(): void {
    for (const crowd of [...this.crowds.keys()]) this.remove(crowd);
    this.cover.removeFromParent();
    this.cover.geometry.dispose();
    (this.cover.material as Material).dispose();
    for (const material of this.materials.values()) material.dispose();
    this.target.depthTexture?.dispose();
    this.target.dispose();
  }
}
