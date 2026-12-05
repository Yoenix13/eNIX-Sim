import { describe, expect, it } from 'vitest';
import { windsockAxis, windsockDroopDeg } from './windsock';

describe('windsock', () => {
  it('hangs in calm air and stands straight out from 15 kt', () => {
    expect(windsockDroopDeg(0)).toBeGreaterThan(70);
    expect(windsockDroopDeg(15)).toBe(0);
    expect(windsockDroopDeg(30)).toBe(0);
    expect(windsockDroopDeg(6)).toBeLessThan(windsockDroopDeg(3));
  });

  it('points downwind: a wind from the west blows the sock to the east', () => {
    const [e, n, up] = windsockAxis(270, 20);
    expect(e).toBeCloseTo(1, 9);
    expect(n).toBeCloseTo(0, 9);
    expect(up).toBeCloseTo(0, 9);
    expect(Math.hypot(...windsockAxis(40, 4))).toBeCloseTo(1, 9);
  });
});
