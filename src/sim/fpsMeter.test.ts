import { describe, expect, it } from 'vitest';
import { FpsMeter } from './fpsMeter';

describe('FpsMeter', () => {
  it('has no reading before the first window ends', () => {
    const m = new FpsMeter(500);
    m.tick(0);
    m.tick(16);
    expect(m.fps).toBeNull();
  });

  it('measures a steady 60 frames per second', () => {
    const m = new FpsMeter(500);
    for (let i = 0; i <= 60; i++) m.tick((i * 1000) / 60);
    expect(m.fps).toBeCloseTo(60, 0);
    expect(m.worstFrameMs).toBeCloseTo(1000 / 60, 3);
  });

  it('reports the longest frame of the window (a stutter)', () => {
    const m = new FpsMeter(500);
    let t = 0;
    m.tick(t);
    for (let i = 0; i < 20; i++) m.tick((t += 16));
    m.tick((t += 120));
    for (let i = 0; i < 30; i++) m.tick((t += 16));
    expect(m.worstFrameMs).toBe(120);
  });
});
