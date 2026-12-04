import { describe, expect, it } from 'vitest';
import { GMMN, lineUpPosition } from './airports';

describe('lineUpPosition', () => {
  it('puts the aircraft on 35R facing up the runway', () => {
    const spawn = lineUpPosition(GMMN, '35R');
    const headingDeg = (spawn.heading * 180) / Math.PI;
    // Runway 35R at GMMN runs 344° true (it is named for the magnetic heading, rounded).
    expect(headingDeg).toBeGreaterThan(340);
    expect(headingDeg).toBeLessThan(348);
    // 40 m past the threshold, so slightly north of it.
    expect((spawn.latitude * 180) / Math.PI).toBeGreaterThan(GMMN.runways['35R'].from.latitude);
    expect(spawn.elevationMsl).toBeCloseTo(200, 0);
  });
});
