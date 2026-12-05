import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ISLAND } from './generateIsland';
import { IslandTerrain } from './IslandTerrain';
import {
  heightToUnreal,
  toUnreal,
  UNREAL_LANDSCAPE,
  UNREAL_LAYERS,
  unrealHeightmap,
  unrealManifest,
  unrealSpacing,
  unrealToHeight,
  unrealWeightmaps,
} from './unrealExport';

const base = new URL('../../../public/worlds/enix-island/', import.meta.url);
const terrain = IslandTerrain.fromBytes(gunzipSync(readFileSync(new URL('heights.bin.gz', base))));
const river = (JSON.parse(readFileSync(new URL('island.json', base), 'utf8')) as { river: [number, number, number][] }).river;
const SIZE = 257; // a coarse export keeps the test quick; the real one is 2017

describe('Unreal export', () => {
  it('uses one of Unreal\'s recommended Landscape sizes', () => {
    const L = UNREAL_LANDSCAPE;
    expect(L.components * L.sectionsPerComponent * L.sectionSize + 1).toBe(L.size);
  });

  it('stores heights within 3 cm over the whole island, from the sea floor to the peak', () => {
    for (const h of [-145, 0, 200, 199.987, 700, 1500]) expect(Math.abs(unrealToHeight(heightToUnreal(h)) - h)).toBeLessThan(0.03);
    expect(heightToUnreal(-200)).toBeGreaterThan(0);
    expect(heightToUnreal(1_600)).toBeLessThan(65_535);
  });

  it('samples the same ground as the physics, north edge first', () => {
    const map = unrealHeightmap(terrain, SIZE);
    const s = unrealSpacing(SIZE);
    for (const [col, row] of [[0, 0], [128, 128], [100, 40], [SIZE - 1, SIZE - 1]]) {
      const h = terrain.heightAt(-ISLAND.extent / 2 + col * s, ISLAND.extent / 2 - row * s);
      expect(unrealToHeight(map[row * SIZE + col])).toBeCloseTo(h, 1);
    }
  });

  it('paints weights that add up to 255, with woods, farmland and beaches present', () => {
    const maps = unrealWeightmaps(terrain, SIZE);
    const totals = Object.fromEntries(UNREAL_LAYERS.map((l) => [l, 0]));
    for (let i = 0; i < SIZE * SIZE; i++) {
      let sum = 0;
      for (const l of UNREAL_LAYERS) {
        sum += maps[l][i];
        totals[l] += maps[l][i];
      }
      expect(sum).toBe(255);
    }
    for (const l of UNREAL_LAYERS) expect(totals[l], l).toBeGreaterThan(0);
  });

  it('places the landscape and the airports in Unreal\'s axes (Y south, centimeters)', () => {
    expect(toUnreal(10, 20, 3)).toEqual([1000, -2000, 300]);
    const m = unrealManifest(river);
    expect(m.landscape.location).toEqual([-3_000_000, -3_000_000, 70_000]);
    expect(m.landscape.scale[0]).toBeCloseTo(unrealSpacing() * 100, 3);
    const enxi = m.airports.find((a) => a.icao === 'ENXI');
    expect(enxi).toBeDefined();
    // ENXI's thresholds lie on the plateau at 656 ft.
    for (const t of enxi!.runways[0].thresholds) expect(t[2]).toBeCloseTo(656 * 30.48, -1);
    expect(m.river.length).toBe(river.length);
  });
});
