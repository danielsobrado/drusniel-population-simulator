/** Draws the town that is looked at: renderer, camera, light and season, and the pins laid over the picture. */
import type { TownView } from '@drusniel/population-simulator';
import { ACESFilmicToneMapping, Color, PerspectiveCamera, Plane, Raycaster, Scene, Timer, Vector2, Vector3, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DRESSING, type HourId, type QualityId } from '../town/dressing';
import type { PlannedBuilding } from '../town/plan';
import { HouseProvider } from './providers/houses';
import { PeopleProvider } from './providers/people';
import { StoneProvider } from './providers/stones';
import { ValleyProvider } from './providers/valleys';
import { TownScene, type Providers } from './TownScene';

export interface Pin {
  readonly id: string;
  readonly text: string;
  readonly tone: 'plain' | 'plot' | 'rumour' | 'chosen';
}

export interface StageOptions {
  readonly quality: QualityId;
  readonly hour: HourId;
  readonly look: string;
  readonly style: string;
}

export interface StageEvents {
  readonly onPerson: (id: string) => void;
  readonly onBuilding: (building: PlannedBuilding) => void;
  readonly onProgress: (text: string) => void;
}

const TAP = 7;
const NEAR_FINGER = 30;

export class TownStage {
  private readonly canvasHost: HTMLElement;
  private readonly pinHost = document.createElement('div');
  private readonly renderer: WebGPURenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(42, 1, 0.3, 1400);
  private readonly controls: OrbitControls;
  private readonly timer = new Timer();
  private providers: Providers | null = null;
  private town: TownScene | null = null;
  private pins: { pin: Pin; element: HTMLButtonElement }[] = [];
  private followed: string | null = null;
  private season = '';
  private asked = 0;
  private visible = true;
  /** All of the open town can be drawn. */
  private ready = false;
  private frames = 0;
  private slow = 0;

  private constructor(host: HTMLElement, private options: StageOptions, private readonly events: StageEvents) {
    this.canvasHost = host;
    this.renderer = new WebGPURenderer({ antialias: true, alpha: false });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.domElement.className = 'stage-canvas';
    this.pinHost.className = 'pins';
    host.append(this.renderer.domElement, this.pinHost);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 5, maxDistance: 190, minPolarAngle: 0.15, maxPolarAngle: 1.5, zoomToCursor: true, screenSpacePanning: false });
    this.controls.addEventListener('start', () => (this.followed = null));
    this.listenForTaps();
  }

  public static async create(host: HTMLElement, options: StageOptions, events: StageEvents): Promise<TownStage> {
    const stage = new TownStage(host, options, events);
    await stage.renderer.init();
    new ResizeObserver(() => stage.resize()).observe(host);
    stage.resize();
    stage.start();
    return stage;
  }

  public get backend(): string {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  private get quality(): (typeof DRESSING.quality)[QualityId] {
    return DRESSING.quality[this.options.quality];
  }

  private start(): void {
    const { quality, renderer, scene } = this;
    const workers = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
    // Houses are most of the work, and each worker needs memory for it.
    const roomy = ((navigator as { deviceMemory?: number }).deviceMemory ?? 0) >= 8 && navigator.hardwareConcurrency >= 12;
    const houses = new HouseProvider(roomy ? workers + 1 : workers);
    const valleys = new ValleyProvider({ renderer, scene, quality, workers });
    houses.lightWith(valleys.world.sky.sun, scene);
    this.providers = { houses, valleys, stones: new StoneProvider(), people: new PeopleProvider(workers) };
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixels));
    this.applyLook();
  }

  /** Changes looks at once; another quality builds the town again. */
  public async configure(options: StageOptions, view: TownView | null, realm: string): Promise<void> {
    const rebuilt = options.quality !== this.options.quality;
    this.options = options;
    if (rebuilt) {
      this.closeTown();
      this.dropProviders();
      this.start();
      this.resize();
      if (view) await this.open(view, realm);
      return;
    }
    this.applyLook();
  }

  private applyLook(): void {
    this.providers?.houses.setLook(this.options.look);
    this.providers?.valleys.setStyle(this.options.style);
    this.providers?.valleys.setHour(this.options.hour);
    // Each valley sets the exposure of its light anew.
    if (this.providers?.valleys.below) this.renderer.toneMappingExposure *= DRESSING.cavernExposure;
    this.applyWeather();
  }

  private applyWeather(): void {
    const { houses, valleys } = this.providers!;
    if (this.season) valleys.setSeason(this.season);
    const { below } = valleys;
    houses.setWeather({
      dusk: below ? 1 : DRESSING.hours[this.options.hour].dusk,
      snow: !below && this.season === 'winter' ? 0.65 : 0,
      wet: !below && this.season === 'autumn' ? 0.25 : 0,
      soil: this.street
    });
  }

  private street = '#8b7a5f';

  /** Shows a town. The one before goes when the new one is ready to be built. */
  public async open(view: TownView, realm: string): Promise<boolean> {
    this.asked += 1;
    const { asked } = this;
    this.closeTown();
    this.street = DRESSING.realms[realm].street;
    this.season = view.town.climate.season ?? '';
    const town = new TownScene(this.providers!, view, realm, this.quality);
    this.town = town;
    const done = await town.open(this.scene, this.options.hour, (text) => asked === this.asked && this.events.onProgress(text));
    if (!done || asked !== this.asked) return false;
    this.applyLook();
    this.overview();
    this.ready = true;
    this.canvasHost.dataset.town = 'ready';
    return true;
  }

  public async follow(view: TownView, meetings: ReadonlyMap<string, string>): Promise<void> {
    if (this.town?.id !== view.town.settlementId) return;
    const season = view.town.climate.season ?? '';
    if (season !== this.season) {
      this.season = season;
      this.applyWeather();
    }
    await this.town.follow(view, meetings);
  }

  public get shown(): TownScene['shown'] | null {
    return this.town?.shown ?? null;
  }

  /** The whole town, from a hill. */
  public overview(): void {
    const { reach } = this.town?.shown ?? { reach: 60 };
    const y = this.town?.groundHeight ?? 0;
    const far = Math.min(150, reach * (this.camera.aspect < 0.8 ? 1.75 : 1.2));
    this.followed = null;
    this.controls.target.set(0, y + 2, 0);
    this.camera.position.set(far * 0.55, y + far * (this.providers?.valleys.below ? 0.24 : 0.42), far * 0.82);
    this.controls.update();
  }

  /** At the height of eyes, in the plaza. */
  public atStreet(): void {
    const y = this.town?.groundHeight ?? 0;
    this.followed = null;
    this.controls.target.set(0, y + 2.1, -4);
    this.camera.position.set(6.5, y + 2.4, 13);
    this.controls.update();
  }

  /** Goes near somebody and stays with them, or to a building. */
  public goTo(id: string): boolean {
    const place = this.town?.placeOf(id);
    if (!place) return false;
    const isBuilding = this.town?.buildingOf(id) !== null;
    const target = new Vector3(place.x, isBuilding ? (this.town!.groundHeight + place.y) / 2 : place.y - 0.7, place.z);
    const away = this.camera.position.clone().sub(this.controls.target).setY(0).normalize().multiplyScalar(isBuilding ? 22 : 8).setY(isBuilding ? 10 : 2.6);
    if (!isBuilding) {
      // Turns until no house stands between, starting with the side one looks from already.
      const up = new Vector3(0, 1, 0);
      const free = [0, 1, -1, 2, -2, 3, -3, 4].map((n) => away.clone().applyAxisAngle(up, (n * Math.PI) / 4)).find((side) => this.town!.clear(target, target.clone().add(side)));
      if (free) away.copy(free);
      else away.set(away.x * 0.4, 7, away.z * 0.4);
    }
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(away);
    this.controls.update();
    this.followed = isBuilding ? null : id;
    return true;
  }

  public setPins(pins: readonly Pin[]): void {
    this.pinHost.replaceChildren();
    this.pins = pins.map((pin) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'pin';
      element.dataset.tone = pin.tone;
      element.textContent = pin.text;
      element.addEventListener('click', () => this.choose(pin.id));
      this.pinHost.append(element);
      return { pin, element };
    });
  }

  private choose(id: string): void {
    const building = this.town?.buildingOf(id);
    if (building) this.events.onBuilding(building);
    else this.events.onPerson(id);
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
  }

  private placePins(): void {
    const { width, height } = this.canvasHost.getBoundingClientRect();
    const at = new Vector3();
    for (const { pin, element } of this.pins) {
      const place = this.town?.placeOf(pin.id);
      if (place) at.set(place.x, place.y, place.z).project(this.camera);
      const seen = Boolean(place) && at.z < 1 && Math.abs(at.x) < 1.05 && Math.abs(at.y) < 1.05;
      element.hidden = !seen;
      if (seen) element.style.transform = `translate(${((at.x + 1) / 2) * width}px, ${((1 - at.y) / 2) * height}px) translate(-50%, -100%)`;
    }
  }

  private listenForTaps(): void {
    const { domElement } = this.renderer;
    let down = { x: 0, y: 0, at: 0 };
    domElement.addEventListener('pointerdown', ({ clientX, clientY, timeStamp }) => (down = { x: clientX, y: clientY, at: timeStamp }));
    domElement.addEventListener('pointerup', ({ clientX, clientY, timeStamp }) => {
      if (Math.hypot(clientX - down.x, clientY - down.y) < TAP && timeStamp - down.at < 500) this.tap(clientX, clientY);
    });
  }

  private tap(clientX: number, clientY: number): void {
    const { town } = this;
    if (!town) return;
    const { left, top, width, height } = this.canvasHost.getBoundingClientRect();
    const at = new Vector3();
    let best: { id: string; far: number } | null = null;
    for (const id of town.peopleShown) {
      const place = town.placeOf(id);
      if (!place) continue;
      at.set(place.x, place.y - 0.9, place.z).project(this.camera);
      if (at.z > 1) continue;
      const far = Math.hypot(((at.x + 1) / 2) * width + left - clientX, ((1 - at.y) / 2) * height + top - clientY);
      if (far < NEAR_FINGER && (!best || far < best.far)) best = { id, far };
    }
    if (best) {
      this.events.onPerson(best.id);
      return;
    }
    // Walls are hit at about the height of a first floor.
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2), this.camera);
    for (const up of [5, 2.5, 0]) {
      const hit = ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -(town.groundHeight + up)), new Vector3());
      const building = hit && town.buildingAt(hit.x, hit.z);
      if (building) {
        this.events.onBuilding(building);
        return;
      }
    }
  }

  private resize(): void {
    const { width, height } = this.canvasHost.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Called for every picture; draws nothing while the map is shown or the page is hidden. */
  public run(): void {
    this.scene.background = new Color('#161718');
    void this.renderer.setAnimationLoop((now: number) => {
      this.timer.update(now);
      const seconds = Math.min(0.1, this.timer.getDelta());
      if (!this.visible || !this.ready || !this.providers || !this.town) return;
      this.town.selectResident(this.followed);
      if (this.followed) {
        const place = this.town.placeOf(this.followed);
        if (place) {
          const step = new Vector3(place.x, place.y - 0.7, place.z).sub(this.controls.target);
          this.controls.target.add(step);
          this.camera.position.add(step);
        }
      }
      this.controls.update();
      const { houses, valleys } = this.providers;
      this.camera.position.y = Math.max(this.camera.position.y, valleys.world.heightAt(this.camera.position.x, this.camera.position.z) + 1.2);
      this.camera.updateMatrixWorld();
      this.town.update(seconds, this.camera);
      valleys.update(this.camera, seconds, this.controls.target);
      houses.castShadows(this.renderer);
      valleys.draw(this.camera);
      void this.town.reveal(this.camera);
      this.placePins();
      if (!this.town.whole) return;
      this.canvasHost.dataset.town = 'whole';
      this.watchPace(seconds);
    });
  }

  /** Draws fewer pixels where a device cannot keep up. What is slow while a town is built does not count. */
  private watchPace(seconds: number): void {
    this.frames += 1;
    if (this.frames < 90) return;
    this.slow = this.slow * 0.95 + (seconds > 0.045 ? 0.05 : 0);
    if (this.slow > 0.6 && this.renderer.getPixelRatio() > 0.7) {
      this.renderer.setPixelRatio(this.renderer.getPixelRatio() * 0.8);
      this.resize();
      this.slow = 0;
      this.frames = 0;
    }
  }

  private closeTown(): void {
    this.setPins([]);
    this.town?.dispose();
    this.town = null;
    this.ready = false;
    this.canvasHost.dataset.town = 'building';
    this.followed = null;
  }

  private dropProviders(): void {
    if (!this.providers) return;
    for (const provider of Object.values(this.providers)) provider.dispose();
    this.providers = null;
  }

  public dispose(): void {
    this.closeTown();
    this.dropProviders();
    this.renderer.dispose();
  }
}
