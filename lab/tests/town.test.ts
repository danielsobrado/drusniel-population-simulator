import { readFileSync } from 'node:fs';
import { DEFAULT_CONFIG, SimulationHost } from '@drusniel/population-simulator';
import { generateValley, groundHeight } from '@drusniel/procedural-valleys';
import { findValley } from '@drusniel/procedural-valleys';
import { expect, test } from 'vitest';
import measured from '../src/config/extents.generated.json';
import { housesToMeasure, measuredFor } from '../src/scene/measured';
import { merge, realmOf } from '../src/town/dressing';
import { collide, layTown, toLot } from '../src/town/layout';
import { planTown } from '../src/town/plan';
import { Nearby } from '../src/town/Nearby';
import { dice } from '../src/town/random';
import { recipeForTown, settleTown } from '../src/town/settle';
import { toStreet, wayBetween } from '../src/town/streets';
import { Walker } from '../src/town/walker';

const extents = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `b${i}`, extent: { minX: -4 - (i % 3), maxX: 4 + (i % 4), minZ: -4, maxZ: 5 + (i % 5) } }));

test('a town plan holds known people and stays the same', () => {
  const host = new SimulationHost();
  host.loadWorld(readFileSync('public/ilondar.map.json', 'utf8'));
  const { towns } = host.create({ seed: 42 });
  host.step(360);
  for (const { id } of towns) {
    const view = host.town(id);
    const plan = planTown(view, { buildings: 44, named: 26 });
    expect(plan.buildings).toHaveLength(44);
    expect(new Set(plan.buildings.map((b) => b.id)).size).toBe(44);
    expect(plan.people.length).toBeGreaterThan(5);
    expect(plan.people.filter((p) => p.home).length).toBeGreaterThan(plan.people.length * 0.8);
    expect(planTown(host.town(id), { buildings: 44, named: 26 })).toEqual(plan);
    expect(realmOf(view.record, DEFAULT_CONFIG)).not.toBe('other');
  }
});

test('houses keep off the streets and off each other', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
    for (const count of [12, 44, 80]) {
      const { lots, streets, reach } = layTown(seed, extents(count));
      expect(lots).toHaveLength(count);
      expect(reach).toBeLessThan(170);
      lots.forEach((a, i) => {
        expect(toStreet(streets, a.x, a.z)).toBeGreaterThan(0);
        for (const b of lots.slice(i + 1)) expect(collide(a, b, 0)).toBe(false);
      });
    }
  }
});

test('ways follow the streets and never cross a house', () => {
  const { lots, streets } = layTown('ways', extents(60));
  const roll = dice('ways');
  for (let i = 0; i < 200; i += 1) {
    const [a, b] = [lots[Math.floor(roll() * lots.length)], lots[Math.floor(roll() * lots.length)]];
    const way = wayBetween(streets, a.door, b.door);
    expect(way[0]).toBe(a.door);
    expect(way.at(-1)).toBe(b.door);
    for (let j = 1; j < way.length; j += 1) {
      for (const share of [0, 0.5, 1]) {
        const [x, z] = [way[j - 1].x + (way[j].x - way[j - 1].x) * share, way[j - 1].z + (way[j].z - way[j - 1].z) * share];
        expect(toStreet(streets, x, z)).toBeLessThan(0.6);
      }
    }
  }
});

test('a walker arrives and stands at a place', () => {
  const { lots, streets } = layTown('walk', extents(20));
  const stays = lots.slice(0, 3).map(({ door, yaw }) => ({ spot: door, yaw, clips: ['idle'], weight: 1 }));
  const walker = new Walker(streets, stays, 1.4, dice('walker'));
  const seen = new Set<string>();
  for (let i = 0; i < 30_000; i += 1) {
    walker.update(0.05);
    if (walker.doing === 'idle') seen.add(`${walker.x.toFixed(2)},${walker.z.toFixed(2)}`);
  }
  expect(seen.size).toBe(3);
});

test('the ground is level where the town stands, and nothing grows in houses', () => {
  const layout = layTown('ground', extents(24));
  const { recipe } = findValley('oak-vale');
  const wanted = recipeForTown(recipe, layout.reach, 0.5);
  const valley = generateValley(wanted);
  const { meshes, height } = settleTown({ valley, layers: valley.placements.map((placements) => ({ placements, levels: [0] })) }, layout, '#887766');
  for (const lot of layout.lots) expect(groundHeight(meshes.valley.ground, lot.x, lot.z)).toBeCloseTo(height, 3);
  const edge = layout.reach + 60;
  expect(groundHeight(meshes.valley.ground, edge, 0)).toBeCloseTo(groundHeight(valley.ground, edge, 0), 3);
  let plants = 0;
  for (const { items } of meshes.valley.placements) {
    for (let i = 0; i < items.length; i += 9) {
      plants += 1;
      for (const lot of layout.lots) expect(toLot(lot, items[i], items[i + 2])).toBeGreaterThan(0.5);
    }
  }
  expect(plants).toBeGreaterThan(500);
});

test('what is near is found as if all were asked', () => {
  const layout = layTown('near', extents(40));
  const near = new Nearby(layout);
  for (let i = 0; i < 4000; i += 1) {
    const [x, z] = [Math.sin(i * 1.7) * (i % 120), Math.cos(i * 2.3) * (i % 120)];
    const [wall, street] = [Math.min(...layout.lots.map((lot) => toLot(lot, x, z))), toStreet(layout.streets, x, z)];
    if (wall < 7) expect(near.wall(x, z)).toBeCloseTo(wall, 9);
    else expect(near.wall(x, z)).toBeGreaterThanOrEqual(7);
    if (street < 7) expect(near.street(x, z)).toBeCloseTo(street, 9);
    else expect(near.street(x, z)).toBeGreaterThanOrEqual(7);
  }
});

test('overrides reach any depth and leave the rest', () => {
  const base = { land: { relief: 10, size: 5 }, seed: 1 };
  expect(merge(base, { land: { relief: 30 } })).toEqual({ land: { relief: 30, size: 5 }, seed: 1 });
  expect(base.land.relief).toBe(10);
});

test('the sizes of all houses are measured for this library; else run npm run measure:houses', () => {
  expect(measured.basis).toEqual(measuredFor());
  expect(Object.keys(measured.sizes).sort()).toEqual(housesToMeasure().map((h) => h.key).sort());
});
