import { describe, expect, it } from 'vitest';
import { sunDirection, sunLight } from './sun';

const DEG = Math.PI / 180;

describe('sunDirection', () => {
  it('points straight up at 90° elevation', () => {
    const d = sunDirection(90 * DEG, 0);
    expect(d.y).toBeCloseTo(1, 12);
  });

  it('points north (-z) at azimuth 0 and east (+x) at 90°, on the horizon', () => {
    const n = sunDirection(0, 0);
    expect(n.z).toBeCloseTo(-1, 12);
    const e = sunDirection(0, 90 * DEG);
    expect(e.x).toBeCloseTo(1, 12);
  });

  it('has unit length', () => {
    const d = sunDirection(0.6, 2.4);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 12);
  });
});

describe('sunLight', () => {
  it('is bright and nearly white high in the sky', () => {
    const l = sunLight(70 * DEG);
    expect(l.intensity).toBeGreaterThan(0.95);
    expect(l.color[2]).toBeGreaterThan(0.95);
  });

  it('is dimmer and warmer (less blue) near the horizon', () => {
    const high = sunLight(45 * DEG);
    const low = sunLight(3 * DEG);
    expect(low.intensity).toBeLessThan(high.intensity);
    expect(low.color[2]).toBeLessThan(low.color[1]);
    expect(low.color[2]).toBeLessThan(high.color[2]);
  });

  it('gives no direct light below the horizon', () => {
    expect(sunLight(-5 * DEG).intensity).toBe(0);
  });
});
