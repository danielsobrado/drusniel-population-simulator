import { expect, test } from 'vitest';
import { canonicalJson } from '../src/library/numeric/canonical';
import { sha256Hex } from '../src/library/numeric/hash';
import { fixed, round, sum } from '../src/library/numeric/python';
import { Random } from '../src/library/numeric/random';

test('rounds halves to even, by the exact value of the number', () => {
  expect([0.5, 1.5, 2.5, -0.5].map((x) => round(x))).toEqual([0, 2, 2, 0]);
  expect(round(2.675, 2)).toBe(2.67);
  expect(round(0.125, 2)).toBe(0.12);
  expect(fixed(1234567.891, 1)).toBe('1,234,567.9');
});

test('adds without losing what is small', () => {
  expect(sum([1e16, 1, -1e16])).toBe(1);
});

test('hashes as everybody else does', () => {
  expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(canonicalJson({ b: 1, a: [true, null] })).toBe('{"a":[true,null],"b":1}');
});

test('draws the same numbers from the same seed as Python', () => {
  const random = new Random('1212:42:x');
  expect([random.random(), random.random(), random.int(-5, 900)]).toEqual([0.4278170581200803, 0.09392203126094145, 748]);
  expect(new Random('a').random()).not.toBe(new Random('b').random());
});
