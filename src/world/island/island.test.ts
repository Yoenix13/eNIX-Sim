import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeHeights, encodeHeights, generateRiver, ISLAND } from './generateIsland';
import { IslandTerrain } from './IslandTerrain';
import { splatAt } from './landcover';

const bytes = gunzipSync(readFileSync(new URL('../../../public/worlds/enix-island/heights.bin.gz', import.meta.url)));
const terrain = IslandTerrain.fromBytes(bytes);
const meta = JSON.parse(readFileSync(new URL('../../../public/worlds/enix-island/island.json', import.meta.url), 'utf8')) as {
  size: number;
  maxHeight: number;
  river: [number, number, number][];
};

describe('height file', () => {
  it('round-trips heights to the decimeter, negative ones too', () => {
    const h = new Float32Array([0, 12.34, -150.06, 1543.2, 1543.1, -0.04]);
    const back = decodeHeights(encodeHeights(h));
    h.forEach((v, i) => expect(back[i]).toBeCloseTo(Math.round(v * 10) / 10, 4));
  });

  it('is the shipped island, made by the current generator', () => {
    expect(meta.size).toBe(ISLAND.size);
    // The river course is computed without the full map: a cheap check that the file was
    // rebuilt (npm run island:build) after the generator last changed.
    const river = generateRiver();
    const first = river[0];
    expect(meta.river[0][0]).toBe(Math.round(first.e));
    expect(meta.river[0][2]).toBeCloseTo(first.h, 0);
  });
});

describe('eNIX Island', () => {
  it('has the airport plateau flat at the runway elevation', () => {
    for (const [e, n] of [
      [0, 0],
      [-1030, 3570],
      [-1400, 3570],
      [280, 1670],
      [1500, 1800],
    ]) {
      expect(terrain.heightAt(e, n)).toBeCloseTo(ISLAND.airportElevation, 0);
    }
  });

  it('has a mountain of about 1,500 m and a sea around', () => {
    expect(meta.maxHeight).toBeGreaterThan(1450);
    expect(meta.maxHeight).toBeLessThan(1600);
    expect(terrain.heightAt(0, -29_000)).toBeLessThan(-50);
    expect(terrain.heightAt(29_000, 0)).toBeLessThan(-20);
  });

  it('lets the river flow downhill to the sea', () => {
    const r = meta.river;
    for (let i = 1; i < r.length; i++) expect(r[i][2]).toBeLessThanOrEqual(r[i - 1][2]);
    expect(r[0][2]).toBeGreaterThan(40);
    expect(r[r.length - 1][2]).toBeLessThan(1);
    // The water sits in its channel: the ground under the middle is below the surface.
    for (let i = 10; i < r.length; i += 25) expect(terrain.heightAt(r[i][0], r[i][1])).toBeLessThan(r[i][2]);
  });

  it('interpolates on the drawn triangles (exact at samples, linear along edges)', () => {
    const { e, n } = terrain.position(1200, 800);
    expect(terrain.heightAt(e, n)).toBeCloseTo(terrain.sample(1200, 800), 5);
    const mid = terrain.heightAt(e + terrain.spacing / 2, n);
    expect(mid).toBeCloseTo((terrain.sample(1200, 800) + terrain.sample(1201, 800)) / 2, 4);
  });

  it('gives upward normals that tilt away from rising ground', () => {
    const flat = terrain.normalAt(1024, 966);
    expect(flat[1]).toBeCloseTo(1, 6);
    const n = terrain.normalAt(560, 540); // mountain flank
    expect(n[1]).toBeLessThan(0.999);
    expect(Math.hypot(...n)).toBeCloseTo(1, 9);
  });
});

describe('splatAt', () => {
  it('sums to 1', () => {
    for (const [h, s] of [
      [1, 0],
      [50, 0.01],
      [800, 0.4],
      [1400, 0.1],
    ]) {
      const w = splatAt(h, s, 5000, -8000);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    }
  });

  it('puts sand on the beach, rock on cliffs, grass on the airport plateau', () => {
    expect(splatAt(1, 0.01, 0, -20_000)[2]).toBeGreaterThan(0.9);
    expect(splatAt(300, 0.4, 0, 0)[1]).toBeGreaterThan(0.9);
    expect(splatAt(ISLAND.airportElevation, 0, 0, 1800)[0]).toBe(1);
  });

  it('grows fields somewhere on the lowland', () => {
    let farm = 0;
    for (let e = -15_000; e <= 15_000; e += 1000) for (let n = -15_000; n <= 0; n += 1000) farm += splatAt(60, 0.01, e, n)[3];
    expect(farm).toBeGreaterThan(30);
  });
});
