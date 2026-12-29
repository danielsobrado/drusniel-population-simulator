/** Bodies from @drusniel/procedural-npc for the people of the simulation. */
import type { PersonRow } from '@drusniel/population-simulator';
import { CULTURE_IDS, PROFESSION_IDS, RACE_IDS, normalizeNpcRecipe, recipeOfResident, type CultureId } from '@drusniel/procedural-npc';
import { townsfolk } from '@drusniel/procedural-npc/presets';
import { ResidentDetail, createNpcBuilder, createNpcCrowd, type CrowdLook, type NpcBuilder, type NpcCrowd } from '@drusniel/procedural-npc/three';
import { restingWorker } from '../restingWorker';
import { DRESSING, overridden } from '../../town/dressing';

export type Recipe = Parameters<NpcBuilder['look']>[0];
export type { CrowdLook, NpcCrowd };

export const peopleCatalogue = (): { readonly cultures: readonly string[]; readonly races: readonly string[]; readonly professions: readonly string[] } =>
  ({ cultures: CULTURE_IDS, races: RACE_IDS, professions: PROFESSION_IDS });

const revisionFor = (race: string) => DRESSING.realismRaces.includes(race) ? 4 as const : DRESSING.anatomy.includes(race) ? 3 as const : 2 as const;

const cultureOr = (wish: string): CultureId => (CULTURE_IDS as readonly string[]).includes(wish) ? (wish as CultureId) : CULTURE_IDS[0];

export class PeopleProvider {
  private readonly builder: NpcBuilder;

  public constructor(workers: number) {
    this.builder = createNpcBuilder({ workers, createWorker: () => restingWorker(() => new Worker(new URL('@drusniel/procedural-npc/worker', import.meta.url), { type: 'module' })), cacheBytes: 96 * 1024 * 1024, queue: 512 });
  }

  /** Somebody known, by their race, age and trade. */
  public recipeOf(row: PersonRow, wish: string, realm: string): Recipe | null {
    const races = RACE_IDS as readonly string[];
    const mapped = races.includes(row.ancestry) ? row.ancestry : DRESSING.bodies[row.ancestry] ?? 'human';
    const race = races.includes(mapped) ? mapped : 'human';
    const recipe = recipeOfResident({ ...row, revision: revisionFor(race), identity: { ancestryId: race } }, cultureOr(wish));
    if (!recipe) return null;
    const right = row.profession && DRESSING.tools[row.profession];
    const equipped = right
      ? { ...recipe, overrides: { wear: { right, left: 'none' } } as const }
      : recipe;
    return overridden('people', realm, equipped);
  }

  /** A few of the many without a name. */
  public strangers(town: string, wish: string, count: number): readonly Recipe[] {
    return count > 0 ? townsfolk(town, cultureOr(wish), count).map(recipe => ({ ...recipe, revision: revisionFor(normalizeNpcRecipe(recipe).race) })) : [];
  }

  public look(recipe: Recipe, priority: 'close' | 'warm', signal: AbortSignal): Promise<CrowdLook> {
    return this.builder.look(recipe, { priority, signal });
  }

  public crowd(looks: readonly CrowdLook[], copies: number): NpcCrowd {
    return createNpcCrowd(looks, { copies, gone: 220, materialMode: DRESSING.materialMode, materialOwner: this });
  }

  public details(): ResidentDetail {
    return new ResidentDetail(this.builder,{ materialOwner:this, materialMode:DRESSING.materialMode });
  }

  public dispose(): void {
    this.builder.dispose();
  }
}
