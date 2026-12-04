import { describe, expect, it } from 'vitest';
import { feet, fpm, headingDeg, knots, percent } from './format';

describe('HUD formatting', () => {
  it('converts units', () => {
    expect(knots(51.4444)).toBe('100');
    expect(feet(200)).toBe('660');
    expect(feet(3048)).toBe('10,000');
    expect(percent(0.756)).toBe('76');
  });

  it('formats heading like a compass', () => {
    expect(headingDeg(0)).toBe('360');
    expect(headingDeg(Math.PI / 2)).toBe('090');
    expect(headingDeg((344 * Math.PI) / 180)).toBe('344');
  });

  it('signs vertical speed', () => {
    expect(fpm(2.54)).toBe('+500');
    expect(fpm(-5.08)).toBe('−1,000');
    expect(fpm(0.01)).toBe('0');
  });
});
