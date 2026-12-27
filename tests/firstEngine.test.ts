import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Rules } from '../src/library/world/types';
import { CASES, playCase } from './support/firstEngine';

const { rules, digests } = JSON.parse(readFileSync(new URL('./fixtures/first-engine.json', import.meta.url), 'utf8')) as { rules: Rules; digests: Record<string, string[]> };

test.each(CASES)('lives as under the first engine: $name', (one) => {
  expect(playCase(one, rules)).toEqual(digests[one.name]);
});
