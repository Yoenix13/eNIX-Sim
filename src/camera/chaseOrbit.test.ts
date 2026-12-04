import { describe, expect, it } from 'vitest';
import { CAMERA_MODES, CHASE_FOV, nextCameraMode, towerFov } from './cameraModes';
import { ChaseOrbit, wrapPi } from './chaseOrbit';

describe('camera modes', () => {
  it('cycles chase → cockpit → tower → chase', () => {
    expect(CAMERA_MODES.map(nextCameraMode)).toEqual(['cockpit', 'tower', 'chase']);
  });

  it('zooms the tower view in on far aircraft, within limits', () => {
    expect(towerFov(1)).toBe(CHASE_FOV);
    expect(towerFov(3000)).toBeLessThan(towerFov(300));
    expect(towerFov(1e7)).toBeCloseTo((1.5 * Math.PI) / 180, 9);
  });
});

describe('ChaseOrbit', () => {
  it('wraps angles to -π … π', () => {
    expect(wrapPi(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 12);
    expect(wrapPi(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(wrapPi(0.5)).toBeCloseTo(0.5, 12);
  });

  it('starts straight behind the aircraft, then swings round the short way', () => {
    const c = new ChaseOrbit();
    expect(c.update(1, 1 / 60).heading).toBe(1);
    // Aircraft turns from 350° to 10°: the camera turns right through north, not left all the way round.
    c.snap();
    c.update((350 * Math.PI) / 180, 0.01);
    const next = c.update((10 * Math.PI) / 180, 0.1).heading;
    expect(next).toBeGreaterThan((350 * Math.PI) / 180);
  });

  it('orbits and zooms within limits, and resets', () => {
    const c = new ChaseOrbit();
    c.orbit(100, 0);
    c.zoom(1e6);
    c.orbit(0, -1e6);
    const v = c.update(0, 0);
    expect(v.heading).toBeCloseTo(0.6, 12);
    expect(v.range).toBe(400);
    expect(v.pitch).toBe(0.35);
    c.resetOrbit();
    expect(c.update(0, 0)).toEqual({ heading: 0, pitch: (-11 * Math.PI) / 180, range: 26 });
  });
});
