/** The people of a town in its streets: those known by name, each with their own look, and some of the many others. */
import { TownActivities } from '@drusniel/procedural-npc/three';
import type { NpcWear } from '@drusniel/procedural-npc';
import type { PersonRow } from '@drusniel/population-simulator';
import { Group, type Camera } from 'three/webgpu';
import { DRESSING, type Quality, type Realm } from '../town/dressing';
import { placeIn, type Lot, type TownLayout } from '../town/layout';
import type { PlannedPerson } from '../town/plan';
import { dice, pick } from '../town/random';
import { PLAZA, type Spot } from '../town/streets';
import { Walker, type Stay } from '../town/walker';
import type { CrowdLook, NpcCrowd, PeopleProvider, Recipe } from './providers/people';

type Member = NpcCrowd['people'][number];

interface Inhabitant {
  readonly id: string | null;
  readonly member: Member;
  readonly wear: NpcWear;
  readonly walker: Walker;
  readonly crowd: NpcCrowd;
}

/** Bodies are drawn in crowds of this many looks, so that the first are seen before the last are built. */
const BATCH = 6;
const STRANGER_LOOKS = 6;

export class TownCrowd {
  public readonly object = new Group();
  private readonly activities = new TownActivities();
  private readonly people: Inhabitant[] = [];
  private readonly detail?: import('@drusniel/procedural-npc/three').ResidentDetail;
  private readonly crowds: NpcCrowd[] = [];
  private readonly aborter = new AbortController();
  private readonly buildings = new Map<string, { readonly lot: Lot; readonly kind: string }>();

  public constructor(
    private readonly provider: PeopleProvider,
    private readonly town: { readonly id: string; readonly name: string; readonly realmId: string; readonly realm: Realm; readonly layout: TownLayout; readonly height: () => number },
    lots: Iterable<{ readonly lot: Lot; readonly kind: string }>
  ) {
    if (DRESSING.dialogueEnabled) this.detail=provider.details();
    this.setLots(lots);
  }

  public setLots(lots: Iterable<{ readonly lot: Lot; readonly kind: string }>): void {
    this.buildings.clear();
    for (const entry of lots) this.buildings.set(entry.lot.id, entry);
  }

  /** Where somebody spends the day: at work most, at home, at the well and in the tavern. */
  private staysOf(person: PlannedPerson | null, roll: () => number, meeting: string | null): Stay[] {
    const stays: Stay[] = [];
    const at = (id: string | null | undefined, weight: number, clips?: readonly string[]): void => {
      const place = id ? this.buildings.get(id) : undefined;
      if (!place) return;
      const { lot, kind } = place;
      const side = (roll() - 0.5) * Math.min(5, lot.extent.maxX - lot.extent.minX);
      const { x, z } = placeIn(lot, side, lot.extent.maxZ + 0.7);
      const spot: Spot = { ...lot.door, x, z };
      // Most turn to the street, some to their neighbour.
      stays.push({ spot, yaw: lot.yaw + (roll() - 0.5) * 1.6, clips: clips ?? DRESSING.clips[kind] ?? DRESSING.clips.other, weight });
    };
    if (meeting) at(meeting, 6, ['talk']);
    if (person) {
      at(person.work, 4);
      at(person.home, 2);
    }
    const all = [...this.buildings.values()];
    if (!person || stays.length === 0) for (let i = 0; i < 3 && all.length > 0; i += 1) at(pick(all, roll()).lot.id, 1, DRESSING.clips.other);
    const stalls = all.filter(b => b.kind === 'market-stall' && b.lot.id !== person?.work);
    if (stalls.length) at(pick(stalls, roll()).lot.id, 2, ['buy']);
    const tavern = all.find((b) => b.kind === 'tavern');
    at(tavern?.lot.id, 1);
    const angle = roll() * Math.PI * 2;
    const radius = PLAZA * (0.35 + roll() * 0.4);
    const well = { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius };
    stays.push({ spot: { ...well, street: Math.floor(roll() * this.town.layout.streets.filter((s) => s.parent === null).length), at: 0 }, yaw: angle + Math.PI, clips: ['talk', 'idle', 'greet'], weight: 1 });
    return stays;
  }

  /** Builds bodies in the background, the best known first. */
  public async fill(known: readonly PlannedPerson[], quality: Quality, onProgress: (done: number, all: number) => void): Promise<void> {
    const { signal } = this.aborter;
    const { realm, realmId, name, id } = this.town;
    const named = known.flatMap((person) => {
      const recipe = this.provider.recipeOf(person.row, realm.culture, realmId);
      return recipe ? [{ person, recipe }] : [];
    });
    const strangers = this.provider.strangers(name, realm.culture, Math.min(STRANGER_LOOKS, quality.others));
    const copies = strangers.length > 0 ? Math.ceil(quality.others / strangers.length) : 0;
    const orders: { recipe: Recipe; who: (PlannedPerson | null)[] }[] = [
      ...named.slice(0, 8).map(({ person, recipe }) => ({ recipe, who: [person] })),
      ...strangers.map((recipe) => ({ recipe, who: Array<null>(copies).fill(null) })),
      ...named.slice(8).map(({ person, recipe }) => ({ recipe, who: [person] }))
    ];
    let done = 0;
    for (let i = 0; i < orders.length && !signal.aborted; i += BATCH) {
      const batch = orders.slice(i, i + BATCH);
      const looks = await Promise.all(batch.map(async ({ recipe, who }) => {
        try {
          return { recipe, look: await this.provider.look(recipe, i === 0 ? 'close' : 'warm', signal), who };
        } catch (error) {
          if (!signal.aborted) console.warn('A body could not be built', error);
          return null;
        }
      }));
      if (signal.aborted) return;
      this.admit(looks.filter((l): l is { recipe: Recipe; look: CrowdLook; who: (PlannedPerson | null)[] } => l !== null), id);
      done += batch.length;
      onProgress(done, orders.length);
    }
  }

  private admit(looks: readonly { readonly recipe: Recipe; readonly look: CrowdLook; readonly who: readonly (PlannedPerson | null)[] }[], seed: string): void {
    if (looks.length === 0) return;
    const crowd = this.provider.crowd(looks.map((l) => l.look), Math.max(...looks.map((l) => l.who.length)));
    this.crowds.push(crowd);
    this.object.add(crowd);
    looks.forEach(({ who, recipe }, look) => who.forEach((person, copy) => {
      const roll = dice(`${seed}:${person?.row.id ?? `other:${this.people.length}`}:${copy}`);
      const { dna } = looks[look].look;
      if (!('wear' in dna)) throw new Error('Expected a resident body.');
      const member = crowd.join(look, 0, roll());
      const walker = new Walker(this.town.layout.streets, this.staysOf(person, roll, null), member.motion.pace || 1.3, roll);
      member.yaw = walker.yaw;
      if ('npcId' in recipe) this.detail?.watch({
        member,recipe,parent:crowd,id:person?.row.id ?? recipe.npcId+'-'+copy,
        ground:()=>({height:this.town.height(),normal:[0,1,0]})
      });
      this.people.push({ id: person?.row.id ?? null, member, walker, crowd, wear: dna.wear });
    }));
  }

  /** After months have passed: who has died or left goes, who changed work walks there, plotters meet where they plot. */
  public follow(known: readonly PlannedPerson[], meetings: ReadonlyMap<string, string>): PlannedPerson[] {
    const present = new Map(known.map((p) => [p.row.id, p]));
    const shown = new Set<string>();
    for (const inhabitant of [...this.people]) {
      if (inhabitant.id === null) continue;
      const person = present.get(inhabitant.id);
      if (!person) {
        this.activities.remove(inhabitant.member);
        this.detail?.remove(inhabitant.member);
        inhabitant.crowd.leave(inhabitant.member);
        this.people.splice(this.people.indexOf(inhabitant), 1);
        continue;
      }
      shown.add(inhabitant.id);
      inhabitant.walker.setStays(this.staysOf(person, dice(`${this.town.id}:${inhabitant.id}`), meetings.get(inhabitant.id) ?? null));
    }
    return known.filter((p) => !shown.has(p.row.id));
  }

  public update(seconds: number, camera: Camera): void {
    const y = this.town.height();
    for (const { member, walker, wear } of this.people) {
      walker.update(seconds);
      Object.assign(member, { x: walker.x, y, z: walker.z });
      if (walker.doing === 'walk' || member.doing === 'walk') member.yaw = walker.yaw;
      this.activities.set(member, walker.doing, wear);
      member.speed = walker.doing === 'walk' ? member.motion.pace : undefined;
    }
    this.activities.step(seconds);
    this.detail?.update(seconds,camera);
    for (const crowd of this.crowds) crowd.update(seconds, camera);
  }

  private selection:string|null=null;
  public select(id:string|null):void {
    if (this.selection===id) return;
    this.selection=id;
    this.detail?.select(id===null?undefined:this.people.find(p=>p.id===id)?.member);
  }

  public placeOf(id: string): { readonly x: number; readonly y: number; readonly z: number } | null {
    const found = this.people.find((p) => p.id === id);
    return found ? { x: found.walker.x, y: this.town.height() + 1.9, z: found.walker.z } : null;
  }

  public get known(): readonly string[] {
    return this.people.flatMap((p) => (p.id === null ? [] : [p.id]));
  }

  public dispose(): void {
    this.detail?.dispose();
    this.aborter.abort();
    for (const { member } of this.people) this.activities.remove(member);
    this.people.length = 0;
    this.crowds.forEach((c) => c.dispose());
    this.object.removeFromParent();
  }
}

export type { PersonRow };
