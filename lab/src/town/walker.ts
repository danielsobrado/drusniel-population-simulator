/** Somebody who goes about their day: stands at a place for a while, then walks the streets to the next. */
import { pick } from './random';
import { wayBetween, type Point, type Spot, type Street } from './streets';

export interface Stay {
  readonly spot: Spot;
  /** Which way they face there. */
  readonly yaw: number;
  /** Clips to choose from. */
  readonly clips: readonly string[];
  /** How often they come here, against their other places. */
  readonly weight: number;
}

export class Walker {
  public x: number;
  public z: number;
  public yaw: number;
  /** Clip they are in; `walk` between places. */
  public doing: string;
  private stay: Stay;
  private way: Point[] = [];
  private next = 0;
  private left: number;

  public constructor(private readonly streets: readonly Street[], public stays: readonly Stay[], private readonly pace: number, private readonly roll: () => number) {
    this.stay = this.choose();
    ({ x: this.x, z: this.z } = this.stay.spot);
    this.yaw = this.stay.yaw;
    this.doing = pick(this.stay.clips, roll());
    this.left = roll() * 25;
    // Some are already on their way when the visitor comes.
    if (stays.length > 1 && roll() < 0.4) this.leave();
  }

  private choose(besides?: Stay): Stay {
    const others = this.stays.filter((s) => s !== besides);
    const total = others.reduce((sum, s) => sum + s.weight, 0);
    let roll = this.roll() * total;
    return others.find((s) => (roll -= s.weight) < 0) ?? others.at(-1) ?? this.stays[0];
  }

  private leave(): void {
    const to = this.choose(this.stay);
    this.way = wayBetween(this.streets, { ...this.stay.spot, x: this.x, z: this.z }, to.spot);
    this.next = 1;
    this.stay = to;
    this.doing = 'walk';
  }

  /** New places to be; whoever stands at one that is gone sets off. */
  public setStays(stays: readonly Stay[]): void {
    this.stays = stays;
    if (this.doing !== 'walk' && !stays.some((s) => s.spot === this.stay.spot)) this.left = 0;
  }

  public update(seconds: number): void {
    if (this.doing !== 'walk') {
      this.left -= seconds;
      if (this.left < 0) {
        if (this.stays.length > 1) this.leave();
        else this.rest();
      }
      return;
    }
    let step = this.pace * seconds;
    while (step > 0 && this.next < this.way.length) {
      const to = this.way[this.next];
      const [dx, dz] = [to.x - this.x, to.z - this.z];
      const far = Math.hypot(dx, dz);
      if (far > 0.01) this.yaw = turned(this.yaw, Math.atan2(dx, dz), seconds * 6);
      if (far <= step) {
        this.x = to.x;
        this.z = to.z;
        this.next += 1;
      } else {
        this.x += (dx / far) * step;
        this.z += (dz / far) * step;
      }
      step -= far;
    }
    if (this.next >= this.way.length) this.rest();
  }

  private rest(): void {
    this.doing = pick(this.stay.clips, this.roll());
    this.yaw = this.stay.yaw;
    this.left = 12 + this.roll() * 40;
  }
}

/** `from` turned towards `to` by at most `most` radians, the shorter way. */
function turned(from: number, to: number, most: number): number {
  const turn = ((((to - from + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return from + Math.max(-most, Math.min(most, turn));
}
