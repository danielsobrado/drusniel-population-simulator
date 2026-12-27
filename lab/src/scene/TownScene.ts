/** One town: its houses along its streets, its valley, its boulders and its people. */
import type { TownView } from '@drusniel/population-simulator';
import { Group, type Camera, type Object3D, type Scene } from 'three/webgpu';
import type { Quality, Realm } from '../town/dressing';
import { DRESSING } from '../town/dressing';
import { findLot, layTown, toLot, type Lot, type TownLayout } from '../town/layout';
import { planTown, type PlannedBuilding, type TownPlan } from '../town/plan';
import { dice } from '../town/random';
import { pointAt, streetLength } from '../town/streets';
import { designsFor, firstKnown, houseCatalogue, type BuiltDesign, type HouseCrowd, type HouseProvider } from './providers/houses';
import type { PeopleProvider } from './providers/people';
import { stoneCatalogue, type StoneProvider } from './providers/stones';
import type { ValleyProvider } from './providers/valleys';
import { TownCrowd } from './TownCrowd';

export interface Providers {
  readonly houses: HouseProvider;
  readonly stones: StoneProvider;
  readonly valleys: ValleyProvider;
  readonly people: PeopleProvider;
}

interface Standing {
  readonly building: PlannedBuilding;
  readonly design: string;
  readonly lot: Lot;
}

export type Progress = (text: string) => void;

export class TownScene {
  private readonly object = new Group();
  private readonly buildings = new Group();
  private houses: HouseCrowd[] = [];
  private furniture: HouseCrowd[] = [];
  private readonly standing = new Map<string, Standing>();
  private readonly designs = new Map<string, BuiltDesign>();
  private layout: TownLayout | null = null;
  private crowd: TownCrowd | null = null;
  private plan: TownPlan;
  private gone = false;
  /** Shaders are made when something is first drawn, so the houses come in one after another. */
  private unseen: Object3D[] = [];

  public constructor(private readonly providers: Providers, private view: TownView, private readonly realmId: string, private readonly quality: Quality) {
    this.object.add(this.buildings);
    this.plan = planTown(view, quality);
  }

  public get id(): string {
    return this.view.town.settlementId;
  }

  private get realm(): Realm {
    return DRESSING.realms[this.realmId];
  }

  public get shown(): { readonly buildings: number; readonly people: number; readonly counts: TownPlan['counts']; readonly reach: number } {
    return { buildings: this.standing.size, people: this.crowd?.known.length ?? 0, counts: this.plan.counts, reach: this.layout?.reach ?? 60 };
  }

  private designOf({ id, kind }: PlannedBuilding): string {
    const fitting = designsFor(kind, this.realm.houses);
    return fitting[Math.floor(dice(id)() * fitting.length)];
  }

  private async prepare(ids: Iterable<string>, progress: Progress = () => undefined): Promise<void> {
    const wanted = [...new Set(ids)].filter((id) => !this.designs.has(id));
    let done = 0;
    progress(`Building the houses: 0 of ${wanted.length} designs`);
    await Promise.all(wanted.map(async (id) => {
      try {
        this.designs.set(id, await this.providers.houses.design(id, this.realmId, this.quality.near));
      } catch (error) {
        console.warn(`The design ${id} could not be built`, error);
      }
      done += 1;
      if (!this.gone) progress(`Building the houses: ${done} of ${wanted.length} designs`);
    }));
  }

  /** Builds all of it; false when it was given up meanwhile. People come in later, on their own. */
  public async open(scene: Scene, hour: Parameters<ValleyProvider['open']>[1]['hour'], progress: Progress): Promise<boolean> {
    const chosen = this.plan.buildings.map((building) => ({ building, design: this.designOf(building) }));
    const props = [...DRESSING.plaza.props, ...DRESSING.lanterns.props];
    const known = houseCatalogue().map((d) => d.id);
    const [well, lantern] = [firstKnown(DRESSING.plaza.props, known), firstKnown(DRESSING.lanterns.props, known)];
    await this.prepare([...chosen.map((c) => c.design), ...props.filter((p) => p === well || p === lantern)], progress);
    if (this.gone) return false;
    const { record } = this.view;
    const placings = chosen.flatMap(({ building, design }) => {
      const built = this.designs.get(design);
      return built ? [{ id: building.id, extent: built.extent, building, design }] : [];
    });
    const layout = layTown(record.id, placings);
    this.layout = layout;
    progress('Growing the valley');
    const opened = await this.providers.valleys.open(layout, {
      valleys: this.realm.valleys, realm: this.realmId, street: this.realm.street, seed: 1 + (record.sourceId % 997), trees: this.quality.trees, hour
    });
    if (!opened || this.gone) return false;
    const byId = new Map(placings.map((p) => [p.id, p]));
    for (const lot of layout.lots) {
      const { building, design } = byId.get(lot.id)!;
      this.standing.set(lot.id, { building, design, lot });
    }
    this.raise();
    this.furnish(well, lantern);
    this.unseen = [...this.buildings.children, ...this.furniture.map((f) => f.object)];
    for (const object of this.unseen) object.visible = false;
    scene.add(this.object);
    this.crowd = new TownCrowd(this.providers.people, { id: record.id, name: record.name, realmId: this.realmId, realm: this.realm, layout, height: this.height }, this.lots());
    this.object.add(this.crowd.object);
    void this.scatter();
    void this.crowd.fill(this.plan.people, this.quality, (done, all) => progress(done < all ? 'People come out of their houses' : ''));
    return true;
  }

  private get height(): number {
    return this.providers.valleys.world.heightAt(0, 0);
  }

  private *lots(): Iterable<{ lot: Lot; kind: string }> {
    for (const { lot, building } of this.standing.values()) yield { lot, kind: building.kind };
  }

  /** One crowd of copies to a design. */
  private raise(): void {
    const byDesign = new Map<string, Lot[]>();
    for (const { design, lot } of this.standing.values()) byDesign.set(design, [...(byDesign.get(design) ?? []), lot]);
    const old = this.houses;
    this.houses = [...byDesign].map(([design, lots]) => this.providers.houses.crowd(this.designs.get(design)!, lots.map(({ x, z, yaw }) => ({ x, y: this.height, z, yaw }))));
    this.buildings.add(...this.houses.map((h) => h.object));
    for (const crowd of old) {
      crowd.object.removeFromParent();
      crowd.dispose();
    }
  }

  private furnish(well: string | null, lantern: string | null): void {
    const { streets, lots } = this.layout!;
    const put = (id: string | null, places: { x: number; z: number; yaw: number }[]): void => {
      const built = id ? this.designs.get(id) : undefined;
      if (!built || places.length === 0) return;
      const crowd = this.providers.houses.crowd(built, places.map((p) => ({ ...p, y: this.height })));
      this.furniture.push(crowd);
      this.object.add(crowd.object);
    };
    put(well, [{ x: 0, z: 0, yaw: 0.4 }]);
    const posts: { x: number; z: number; yaw: number }[] = [];
    streets.forEach((street, i) => {
      for (let at = 8; at < streetLength(street); at += DRESSING.lanterns.every) {
        const { x, z, dx, dz } = pointAt(street, at);
        const side = (i + Math.round(at)) % 2 === 0 ? 1 : -1;
        const post = { x: x - dz * side * 2.5, z: z + dx * side * 2.5, yaw: Math.atan2(dz * side, -dx * side) };
        if (lots.every((lot) => toLot(lot, post.x, post.z) > 0.5)) posts.push(post);
      }
    });
    put(lantern, posts);
  }

  /** Boulders where the level ground ends. */
  private async scatter(): Promise<void> {
    const ids = this.realm.stones.filter((id) => stoneCatalogue().includes(id));
    const roll = dice(`${this.id}:stones`);
    const { reach } = this.layout!;
    const { world } = this.providers.valleys;
    await Promise.all(ids.map(async (id) => {
      const places = Array.from({ length: 7 }, () => {
        const [angle, far, size] = [roll() * Math.PI * 2, reach + 7 + roll() * 26, 0.7 + roll() * roll() * 2.6];
        const [x, z] = [Math.sin(angle) * far, Math.cos(angle) * far];
        return { x, y: world.heightAt(x, z) - size * 0.18, z, yaw: roll() * Math.PI * 2, size };
      });
      try {
        const group = await this.providers.stones.group(id, this.realmId, places);
        if (!this.gone) this.object.add(group);
      } catch (error) {
        console.warn(`The rock ${id} could not be built`, error);
      }
    }));
  }

  /** The town after some months: what closed is taken down, what opened finds a free place, and people follow their lives. */
  public async follow(view: TownView, meetings: ReadonlyMap<string, string>): Promise<void> {
    this.view = view;
    this.plan = planTown(view, this.quality);
    if (!this.layout || !this.crowd) return;
    const wanted = new Map(this.plan.buildings.map((b) => [b.id, b]));
    let changed = false;
    for (const id of [...this.standing.keys()]) {
      const building = wanted.get(id);
      if (building) this.standing.set(id, { ...this.standing.get(id)!, building });
      else changed = this.standing.delete(id) || changed;
    }
    const fresh = this.plan.buildings.filter((b) => !this.standing.has(b.id));
    await this.prepare(fresh.map((b) => this.designOf(b)));
    if (this.gone) return;
    for (const building of fresh) {
      const design = this.designOf(building);
      const built = this.designs.get(design);
      if (!built) continue;
      const lot = findLot(this.layout.streets, [...this.standing.values()].map((s) => s.lot), { id: building.id, extent: built.extent }, this.id);
      // Only where the ground was made ready for a town.
      if (!lot || Math.hypot(lot.x, lot.z) > this.layout.reach) continue;
      this.standing.set(building.id, { building, design, lot });
      changed = true;
    }
    if (changed) this.raise();
    this.crowd.setLots(this.lots());
    const newcomers = this.crowd.follow(this.plan.people, meetings);
    if (newcomers.length > 0) void this.crowd.fill(newcomers, { ...this.quality, others: 0 }, () => undefined);
  }

  /** Lets the next design be drawn; false once all are. */
  public revealNext(): boolean {
    const next = this.unseen.shift();
    if (next) next.visible = true;
    return next !== undefined;
  }

  public update(seconds: number, camera: Camera): void {
    for (const crowd of this.houses) crowd.update(camera);
    for (const crowd of this.furniture) crowd.update(camera);
    this.crowd?.update(seconds, camera);
  }

  /** Where a pin for somebody or some building belongs. */
  public placeOf(id: string): { readonly x: number; readonly y: number; readonly z: number } | null {
    const standing = this.standing.get(id);
    if (standing) {
      const { lot, design } = standing;
      const top = this.designs.get(design)?.house.meshes[0].bounds.max[1] ?? 6;
      return { x: lot.x, y: this.height + top + 0.6, z: lot.z };
    }
    return this.crowd?.placeOf(id) ?? null;
  }

  public get peopleShown(): readonly string[] {
    return this.crowd?.known ?? [];
  }

  /** Whether nothing stands between two places on the ground, and on neither. */
  public clear(from: { readonly x: number; readonly z: number }, to: { readonly x: number; readonly z: number }): boolean {
    for (let i = 1; i <= 8; i += 1) {
      const [x, z] = [from.x + ((to.x - from.x) * i) / 8, from.z + ((to.z - from.z) * i) / 8];
      for (const { lot } of this.standing.values()) if (toLot(lot, x, z) < 0.6) return false;
    }
    return true;
  }

  /** The building that covers a place on the ground. */
  public buildingAt(x: number, z: number): PlannedBuilding | null {
    for (const { lot, building } of this.standing.values()) if (toLot(lot, x, z) < 0.4) return building;
    return null;
  }

  public buildingOf(id: string): PlannedBuilding | null {
    return this.standing.get(id)?.building ?? null;
  }

  public get groundHeight(): number {
    return this.height;
  }

  public dispose(): void {
    this.gone = true;
    this.crowd?.dispose();
    for (const crowd of [...this.houses, ...this.furniture]) crowd.dispose();
    this.object.removeFromParent();
  }
}
