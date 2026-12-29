import { expect, test, vi } from 'vitest';
import { PerspectiveCamera } from 'three/webgpu';
import { bakeMotion, buildMesh, normalizeNpcRecipe, resolveNpc, type NpcRecipeInput } from '@drusniel/procedural-npc';
import type { NpcCrowd } from '@drusniel/procedural-npc/three';
import type { PersonRow } from '@drusniel/population-simulator';
import { PeopleProvider } from '../src/scene/providers/people';
import { TownCrowd } from '../src/scene/TownCrowd';
import { layTown } from '../src/town/layout';
import { DRESSING } from '../src/town/dressing';

test('detailed town residents work at the farm, walk and leave with their simulation records', async () => {
  const provider = new PeopleProvider(1);
  expect(DRESSING.materialMode).toBe("procedural");
  const realm = DRESSING.realms.other;
  const row = { id: 'worker', ancestry: 'human', profession: 'farmhand' } as PersonRow;
  const layout = layTown('local', [{ id: 'field', extent: { minX: -4, minZ: -3, maxX: 4, maxZ: 3 } }]);
  const town = new TownCrowd(provider, { id: 't', name: 'Town', realmId: 'other', realm, layout, height: () => 0 },
    layout.lots.map(lot => ({ lot, kind: 'farm' })));
  try {
    for (const [ancestry, race, revision] of [['goblin','goblin',3], ['orc','orc',3], ['giant','orc',3], ['human','human',2]] as const) {
      expect(provider.recipeOf({ ...row, ancestry }, realm.culture, 'other')).toMatchObject({ race, revision });
    }
    const strangers = provider.strangers('Town', realm.culture, 8);
    expect(strangers).toHaveLength(8);
    for (const stranger of strangers) {
      const recipe = normalizeNpcRecipe(stranger as NpcRecipeInput);
      expect(recipe.revision).toBe(DRESSING.anatomy.includes(recipe.race) ? 3 : 2);
    }
    expect(provider.recipeOf({ ...row, profession: 'woodcutter' }, realm.culture, 'other')).toMatchObject({ overrides: { wear: { right: 'axe' } } });
    vi.spyOn(provider, 'look').mockImplementation(async recipe => {
      expect(recipe).toMatchObject({ npcId: row.id, revision: 2 });
      const dna = resolveNpc(normalizeNpcRecipe(recipe as NpcRecipeInput));
      const far = buildMesh(dna, 'far');
      return { dna, middle: far, far, motion: bakeMotion(dna) };
    });
    await town.fill([{ row, home: null, work: 'field' }], { ...DRESSING.quality.low, others: 0 }, () => {});
    const crowd = town.object.children[0] as NpcCrowd;
    const camera = new PerspectiveCamera();
    const seen = new Set<string>();
    for (let i = 0; i < 800; i++) {
      town.update(0.25, camera);
      seen.add(crowd.people[0].doing);
    }
    expect(seen.has('walk')).toBe(true);
    expect(['dig', 'harvest', 'sow'].some(job => seen.has(job))).toBe(true);
    town.follow([], new Map());
    expect(crowd.people).toHaveLength(0);
  } finally {
    town.dispose();
    provider.dispose();
  }
});

test('realism opts in by mapped race without changing other recipes', () => {
  const provider=new PeopleProvider(1);
  const races=DRESSING.realismRaces as string[];
  const previous=races.slice();
  try {
    races.push('orc');
    const row={id:'preview',ancestry:'giant',profession:'farmhand'} as PersonRow;
    expect(provider.recipeOf(row,DRESSING.realms.other.culture,'other')).toMatchObject({revision:4,race:'orc'});
    expect(provider.recipeOf({...row,ancestry:'human'},DRESSING.realms.other.culture,'other')).toMatchObject({revision:2});
  } finally {
    races.splice(0,races.length,...previous);
    provider.dispose();
  }
});
