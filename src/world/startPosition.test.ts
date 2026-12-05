import { describe, expect, it } from 'vitest';
import { GMMN } from './airports';
import { ENXI } from './island/enxi';
import { spawnFromParam, startPosition } from './startPosition';

const toDeg = (rad: number) => (rad * 180) / Math.PI;

describe('startPosition', () => {
  it('starts the Virtual world on ENXI runway 27 and the Real world on GMMN 35R', () => {
    const virtual = startPosition('virtual', '');
    expect(virtual.airport).toBe(ENXI);
    expect(virtual.spawn.label).toBe('ENXI RWY 27');
    expect(toDeg(virtual.spawn.heading)).toBeCloseTo(268.5, 0);
    expect(virtual.spawn.elevationMsl).toBeCloseTo(656 * 0.3048, 6);
    const real = startPosition('real', '?world=real');
    expect(real.airport).toBe(GMMN);
    expect(real.spawn.label).toBe('GMMN RWY 35R');
  });

  it('follows ?spawn= to a runway or a stand, and ignores what the airport does not have', () => {
    expect(startPosition('virtual', '?spawn=09').spawn.label).toBe('ENXI RWY 09');
    expect(startPosition('virtual', '?spawn=rwy14').spawn.label).toBe('ENXI RWY 14');
    expect(startPosition('virtual', '?spawn=stand3').spawn.label).toBe('ENXI STAND 3');
    expect(startPosition('virtual', '?spawn=stand3').spawn.parked).toBe(true);
    expect(startPosition('virtual', '?spawn=27').spawn.parked).toBeFalsy();
    expect(startPosition('virtual', '?spawn=35R').spawn.label).toBe('ENXI RWY 27');
    expect(startPosition('real', '?spawn=17L').spawn.label).toBe('GMMN RWY 17L');
  });
});

describe('spawnFromParam', () => {
  it('reads runway and stand names loosely', () => {
    expect(spawnFromParam(ENXI, 'RWY 32')?.label).toBe('ENXI RWY 32');
    expect(spawnFromParam(ENXI, 'stand-7')?.label).toBe('ENXI STAND 7');
    expect(spawnFromParam(ENXI, 'gate 1')?.label).toBe('ENXI STAND 1');
    expect(spawnFromParam(ENXI, 's2')?.label).toBe('ENXI STAND 2');
    expect(spawnFromParam(ENXI, 'stand99')).toBeNull();
  });

  it('parks at a stand facing its heading, at the airport elevation', () => {
    const spawn = spawnFromParam(ENXI, 'stand1')!;
    expect(toDeg(spawn.heading)).toBeCloseTo(358.5, 6);
    expect(toDeg(spawn.latitude)).toBeCloseTo(ENXI.stands!['1'].latitude, 9);
  });
});
