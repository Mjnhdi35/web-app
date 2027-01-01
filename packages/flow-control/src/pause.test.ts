import { describe, expect, it } from 'vitest';
import { pauseAfter } from './pause.ts';

const limits = { firstMs: 10_000, mostMs: 3_600_000 };

describe('pauseAfter', () => {
  it.each([
    [1, 10_000],
    [2, 40_000],
    [3, 160_000],
    [9, 3_600_000],
    [5000, 3_600_000],
  ])('grows with the failures up to the most: %i', (failures, whole) => {
    expect(pauseAfter(failures, limits, () => 1)).toBe(whole);
    expect(pauseAfter(failures, limits, () => 0)).toBe(whole / 2);
  });
});
