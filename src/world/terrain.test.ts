import { describe, expect, it } from 'vitest';
import { nextGroundHeight } from './terrain';

describe('nextGroundHeight', () => {
  it('follows the terrain directly in the air', () => {
    expect(nextGroundHeight(100, 140, false, 1 / 120)).toBe(140);
  });

  it('glides to a new height on the ground', () => {
    const next = nextGroundHeight(100, 90, true, 1 / 120);
    expect(next).toBeLessThan(100);
    expect(next).toBeGreaterThan(99.9);
    expect(nextGroundHeight(100, 100.01, true, 1 / 120)).toBeCloseTo(100.01, 6);
  });

  it('keeps the last height when nothing is loaded', () => {
    expect(nextGroundHeight(100, undefined, true, 1 / 120)).toBe(100);
    expect(nextGroundHeight(100, Number.NaN, false, 1 / 120)).toBe(100);
  });
});
