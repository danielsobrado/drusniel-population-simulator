/** One town: its houses along its streets, its valley, its boulders and its people. */
import type { TownView } from '@drusniel/population-simulator';
import { Group, type Camera, type PerspectiveCamera, type Scene } from 'three/webgpu';
import type { Quality, Realm } from '../town/dressing';
import { DRESSING } from '../town/dressing';
import { findLot, layTown, toLot, type Lot, type TownLayout } from '../town/layout';
import { planTown, type PlannedBuilding, type TownPlan } from '../town/plan';
import { dice } from '../town/random';
import { pointAt, streetLength } from '../town/streets';
import { designsFor, firstKnown, houseCatalogue } from './providers/catalogue';
import { knownExtent, type BuiltDesign, type HouseCrowd, type HouseProvider } from './providers/houses';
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
  /** By design. */
  private houses = new Map<string, HouseCrowd>();
  private furniture: HouseCrowd[] = [];
  /** Stand already, but without shaders to draw them. */
  private unseen: HouseCrowd[] = [];
  private revealing = false;
  /** Designs that were seen, so that further copies need no wait. */
  private readonly seen = new Set<string>();
  private building = true;
  private readonly standing = new Map<string, Standing>();
  private readonly designs = new Map<string, BuiltDesign>();
  private layout: TownLayout | null = null;
  private crowd: TownCrowd | null = null;
  private plan: TownPlan;
  private gone = false;

  public constructor(private readonly providers: Providers, private view: TownView, private readonly realmId: string, private readonly quality: Quality) {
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

  private async prepare(ids: Iterable<string>, onBuilt: (done: number, all: number, id: string | null) => void = () => undefined): Promise<void> {
    const wanted = [...new Set(ids)].filter((id) => !this.designs.has(id));
    let done = 0;
    onBuilt(0, wanted.length, null);
    await Promise.all(wanted.map(async (id) => {
      try {
        this.designs.set(id, await this.providers.houses.design(id, this.realmId, this.quality.near));
      } catch (error) {
        console.warn(`The design ${id} could not be built`, error);
      }
      done += 1;
      if (!this.gone) onBuilt(done, wanted.length, id);
    }));
  }

  /** Opens the valley; false when it was given up meanwhile. Houses rise in it as they are built, and people come in on their own. */
  public async open(scene: Scene, hour: Parameters<ValleyProvider['open']>[1]['hour'], progress: Progress): Promise<boolean> {
    const chosen = this.plan.buildings.map((building) => ({ building, design: this.designOf(building) }));
    const props = [...DRESSING.plaza.props, ...DRESSING.lanterns.props];
    const known = houseCatalogue().map((d) => d.id);
    const [well, lantern] = [firstKnown(DRESSING.plaza.props, known), firstKnown(DRESSING.lanterns.props, known)];
    const wanted = [...chosen.map((c) => c.design), ...props.filter((p) => p === well || p === lantern)];
    const sizes = new Map(wanted.map((id) => [id, knownExtent(id, this.realmId, this.quality.near)]));
    // The largest first, so that none is left over for a single worker at the end.
    const area = (id: string): number => {
      const size = sizes.get(id);
      return size ? (size.maxX - size.minX) * (size.maxZ - size.minZ) : Infinity;
    };
    let [open, houses, people] = [false, '', 'People come out of their houses'];
    const report = (): void => progress(houses || (open ? people : 'Growing the valley'));
    const built = this.prepare(wanted.sort((a, b) => area(b) - area(a)), (done, all, id) => {
      houses = done < all ? `Building the houses: ${done} of ${all} designs` : '';
      report();
      if (open && id) this.rise(id, well, lantern);
    }).then(() => {
      this.building = false;
      // What could not be built leaves its place empty.
      if (this.layout) for (const [id, { design }] of this.standing) if (!this.designs.has(design)) this.standing.delete(id);
    });
    // Where all sizes are known, the land and the people are made while the houses are built.
    if ([...sizes.values()].includes(null)) await built;
    if (this.gone) return false;
    const { record } = this.view;
    const placings = chosen.flatMap(({ building, design }) => {
      const extent = sizes.get(design) ?? this.designs.get(design)?.extent;
      return extent ? [{ id: building.id, extent, building, design }] : [];
    });
    const layout = layTown(record.id, placings);
    this.layout = layout;
    const byId = new Map(placings.map((p) => [p.id, p]));
    for (const lot of layout.lots) {
      const { building, design } = byId.get(lot.id)!;
      this.standing.set(lot.id, { building, design, lot });
    }
    const crowd = new TownCrowd(this.providers.people, { id: record.id, name: record.name, realmId: this.realmId, realm: this.realm, layout, height: () => this.height }, this.lots());
    this.crowd = crowd;
    void crowd.fill(this.plan.people, this.quality, (done, all) => {
      if (done >= all) people = '';
      report();
    });
    const opened = await this.providers.valleys.open(layout, {
      valleys: this.realm.valleys, realm: this.realmId, street: this.realm.street, seed: 1 + (record.sourceId % 997), trees: this.quality.trees, hour
    });
    if (!opened || this.gone) return false;
    open = true;
    for (const id of this.designs.keys()) this.rise(id, well, lantern);
    scene.add(this.object);
    this.object.add(crowd.object);
    void this.scatter();
    report();
    return true;
  }

  private get height(): number {
    return this.providers.valleys.world.heightAt(0, 0);
  }

  private *lots(): Iterable<{ lot: Lot; kind: string }> {
    for (const { lot, building } of this.standing.values()) yield { lot, kind: building.kind };
  }

  private lotsOf(design: string): Lot[] {
    return [...this.standing.values()].filter((s) => s.design === design).map((s) => s.lot);
  }

  /** Puts up all copies of a design that has been built. */
  private rise(id: string, well: string | null, lantern: string | null): void {
    this.raise(id);
    if (id === well || id === lantern) this.furnish(id === well ? well : null, id === lantern ? lantern : null);
  }

  /** One crowd of copies to a design, in place of the one before. */
  private raise(id: string): void {
    const old = this.houses.get(id);
    const built = this.designs.get(id);
    const lots = this.lotsOf(id);
    this.houses.delete(id);
    if (built && lots.length > 0) this.houses.set(id, this.put(id, built, lots));
    if (old) this.takeDown(old);
  }

  private put(id: string, built: BuiltDesign, places: readonly { readonly x: number; readonly z: number; readonly yaw: number }[]): HouseCrowd {
    const crowd = this.providers.houses.crowd(built, places.map(({ x, z, yaw }) => ({ x, y: this.height, z, yaw })));
    if (!this.seen.has(id)) {
      crowd.object.visible = false;
      this.unseen.push(crowd);
    }
    this.object.add(crowd.object);
    return crowd;
  }

  private takeDown(crowd: HouseCrowd): void {
    this.unseen = this.unseen.filter((c) => c !== crowd);
    this.providers.houses.takeDown(crowd);
  }

  private furnish(well: string | null, lantern: string | null): void {
    const { streets, lots } = this.layout!;
    const put = (id: string | null, places: { x: number; z: number; yaw: number }[]): void => {
      const built = id ? this.designs.get(id) : undefined;
      if (id && built && places.length > 0) this.furniture.push(this.put(id, built, places));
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
    const changed = new Set<string>();
    for (const [id, standing] of [...this.standing]) {
      const building = wanted.get(id);
      if (building) this.standing.set(id, { ...standing, building });
      else {
        this.standing.delete(id);
        changed.add(standing.design);
      }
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
      changed.add(design);
    }
    for (const design of changed) this.raise(design);
    this.crowd.setLots(this.lots());
    const newcomers = this.crowd.follow(this.plan.people, meetings);
    if (newcomers.length > 0) void this.crowd.fill(newcomers, { ...this.quality, others: 0 }, () => undefined);
  }

  /** All houses are built and seen. */
  public get whole(): boolean {
    return !this.building && !this.revealing && this.unseen.length === 0;
  }

  /** Shows what was built since, once its shaders are made. The rest of the town is seen meanwhile. */
  public async reveal(camera: PerspectiveCamera): Promise<void> {
    if (this.revealing || this.unseen.length === 0) return;
    this.revealing = true;
    const crowds = this.unseen;
    this.unseen = [];
    const group = new Group();
    for (const crowd of crowds) {
      crowd.update(camera);
      crowd.rehearsal = crowd.object.visible = true;
      group.add(crowd.object);
    }
    // What to make is listed at once, before the first pause.
    const made = this.providers.valleys.compile(group, camera);
    for (const crowd of crowds) {
      crowd.rehearsal = crowd.object.visible = false;
      this.object.add(crowd.object);
    }
    try {
      await made;
    } catch (error) {
      if (!this.gone) console.warn('The shaders of the houses are made while drawing', error);
    }
    this.revealing = false;
    if (this.gone) return;
    const standing = new Set([...this.houses.values(), ...this.furniture]);
    for (const crowd of crowds) if (standing.has(crowd)) crowd.object.visible = true;
    for (const [id, crowd] of this.houses) if (crowd.object.visible) this.seen.add(id);
    this.providers.houses.shownChanged();
  }

  public update(seconds: number, camera: Camera): void {
    for (const crowd of this.houses.values()) crowd.update(camera);
    for (const crowd of this.furniture) crowd.update(camera);
    this.crowd?.update(seconds, camera);
  }

  /** Where a pin for somebody or some building belongs. */
  public selectResident(id:string|null):void { this.crowd?.select(id); }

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
    for (const crowd of [...this.houses.values(), ...this.furniture]) this.providers.houses.takeDown(crowd);
    this.object.removeFromParent();
  }
}
