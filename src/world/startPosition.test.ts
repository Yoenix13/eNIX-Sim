import { describe, expect, it } from 'vitest';
import { GMMN } from './airports';
import { ENXI } from './island/enxi';
import { spawnFromParam, startPosition, startUrl } from './startPosition';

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

describe('other airports', () => {
  it('starts at the airport ?airport= names, on its default runway or the ?spawn= one', () => {
    expect(startPosition('virtual', '?airport=enxh').spawn.label).toBe('ENXH RWY 28');
    expect(startPosition('virtual', '?airport=ENXM').spawn.label).toBe('ENXM RWY 26');
    expect(startPosition('virtual', '?airport=ENXM&spawn=stand2').spawn.label).toBe('ENXM STAND 2');
    // An airport of the other world, or none known: the world's home airport.
    expect(startPosition('virtual', '?airport=GMMN').airport).toBe(ENXI);
    expect(startPosition('real', '?airport=ENXH').airport).toBe(GMMN);
  });

  it('lines up on a sloped runway at the height of the slope there', () => {
    // ENXM 26 starts 40 m down from the upper threshold (3,387 ft), on a 10 % slope: 4 m lower.
    const spawn = startPosition('virtual', '?airport=ENXM&spawn=26').spawn;
    expect(spawn.elevationMsl).toBeCloseTo(3387 * 0.3048 - 4, 1);
    expect(spawn.parked).toBe(true); // held on the brakes, or it rolls away downhill
    expect(startPosition('virtual', '?airport=ENXH&spawn=28').spawn.parked).toBeFalsy();
    // Parked on the level platform at the top.
    expect(startPosition('virtual', '?airport=ENXM&spawn=s1').spawn.elevationMsl).toBeCloseTo(3387 * 0.3048, 6);
  });

  it('writes the address of a start', () => {
    expect(startUrl('http://localhost:5173/?world=virtual&spawn=27', 'ENXH', 'stand2')).toBe('http://localhost:5173/?world=virtual&spawn=stand2&airport=ENXH');
  });
});

describe('airborne starts', () => {
  it('starts on final 3 NM out at 1,000 ft, or overhead at 3,000 ft, lined up with the runway', () => {
    const final = startPosition('virtual', '?spawn=final27').spawn;
    expect(final.label).toBe('ENXI FINAL 27');
    expect(toDeg(final.heading)).toBeCloseTo(268.5, 0);
    expect(final.air?.altitudeMsl).toBeCloseTo((656 + 1_000) * 0.3048, 3);
    expect(final.air?.airspeed).toBeCloseTo(80 * 0.514444, 3);
    expect(final.elevationMsl).toBeCloseTo(656 * 0.3048, 6); // the threshold's, sampled there
    const threshold = final.groundPoint!;
    // 3 NM east of the threshold of 27 (the aircraft flies west towards it).
    const east = (final.longitude - threshold.longitude) * 6_371_000 * Math.cos(threshold.latitude);
    const north = (final.latitude - threshold.latitude) * 6_371_000;
    expect(Math.abs(Math.hypot(east, north) - 3 * 1852)).toBeLessThan(20);
    expect(east).toBeGreaterThan(5_500);
    const overhead = startPosition('virtual', '?airport=ENXH&spawn=overhead').spawn;
    expect(overhead.label).toBe('ENXH OVERHEAD');
    expect(overhead.air?.altitudeMsl).toBeCloseTo(overhead.elevationMsl + 3_000 * 0.3048, 3);
    expect(startPosition('virtual', '?spawn=final35R').spawn.label).toBe('ENXI RWY 27');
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
