import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ISLAND } from './generateIsland';
import { IslandTerrain } from './IslandTerrain';
import { gridToMap } from './airportLayout';
import { ISLAND_AIRPORTS } from './islandAirports';
import { airportClearance, forestAt } from './landcover';
import { cellOrigin, RiverMask, spotHash, TREE_CELL, TREE_CELLS_PER_SIDE, TREE_STRIDE, treesInCell } from './trees';

const base = new URL('../../../public/worlds/enix-island/', import.meta.url);
const terrain = IslandTerrain.fromBytes(gunzipSync(readFileSync(new URL('heights.bin.gz', base))));
const river = (JSON.parse(readFileSync(new URL('island.json', base), 'utf8')) as { river: [number, number, number][] }).river;
const mask = new RiverMask(river);
const clear = (e: number, n: number) => !mask.near(e, n);

/** Cell containing map point (e, n). */
const cellAt = (e: number, n: number): [number, number] => [Math.floor((e + ISLAND.extent / 2) / TREE_CELL), Math.floor((n + ISLAND.extent / 2) / TREE_CELL)];

describe('trees', () => {
  it('hash spots evenly and repeatably', () => {
    let sum = 0;
    for (let i = 0; i < 10_000; i++) sum += spotHash(i, i * 7 + 3, 2);
    expect(sum / 10_000).toBeCloseTo(0.5, 1);
    expect(spotHash(12, 34, 5)).toBe(spotHash(12, 34, 5));
  });

  it('cells tile the map', () => {
    expect(TREE_CELLS_PER_SIDE * TREE_CELL).toBeGreaterThanOrEqual(ISLAND.extent);
    expect(cellOrigin(0, 0)).toEqual({ e: -ISLAND.extent / 2, n: -ISLAND.extent / 2 });
  });

  it('grow on the ground, inside their cell, with sane sizes; the same every time', () => {
    const [cx, cy] = cellAt(4_000, 10_500);
    const trees = treesInCell(terrain, cx, cy, clear);
    expect(trees.length / TREE_STRIDE).toBeGreaterThan(100);
    expect(treesInCell(terrain, cx, cy, clear)).toEqual(trees);
    const o = cellOrigin(cx, cy);
    for (let k = 0; k < trees.length; k += TREE_STRIDE) {
      const [e, n, h, height, width, , kind] = trees.subarray(k, k + TREE_STRIDE);
      expect(e).toBeGreaterThanOrEqual(o.e - 5);
      expect(e).toBeLessThan(o.e + TREE_CELL + 5);
      expect(n).toBeGreaterThanOrEqual(o.n - 5);
      expect(n).toBeLessThan(o.n + TREE_CELL + 5);
      expect(h).toBeCloseTo(terrain.heightAt(e, n), 3);
      expect(h).toBeGreaterThan(3);
      expect(height).toBeGreaterThan(5);
      expect(height).toBeLessThan(25);
      expect(width).toBeGreaterThan(0.8);
      expect([0, 1]).toContain(kind);
    }
  });

  it('fill the woods densely and leave open grass nearly bare', () => {
    let wood = 0;
    let woodSpots = 0;
    let open = 0;
    let openSpots = 0;
    for (let cy = 20; cy < 40; cy += 4) {
      for (let cx = 20; cx < 40; cx += 4) {
        const trees = treesInCell(terrain, cx, cy, clear);
        const o = cellOrigin(cx, cy);
        // Classify by a 100 m grid of the cell.
        const count = new Map<number, number>();
        for (let k = 0; k < trees.length; k += TREE_STRIDE) {
          const key = Math.floor((trees[k] - o.e) / 100) * 10 + Math.floor((trees[k + 1] - o.n) / 100);
          count.set(key, (count.get(key) ?? 0) + 1);
        }
        for (let i = 0; i < 10; i++) {
          for (let j = 0; j < 10; j++) {
            const e = o.e + i * 100 + 50;
            const n = o.n + j * 100 + 50;
            const h = terrain.heightAt(e, n);
            if (h < 20) continue;
            const f = forestAt(h, 0, e, n);
            const c = count.get(i * 10 + j) ?? 0;
            if (f > 0.9) { wood += c; woodSpots++; } else if (f === 0) { open += c; openSpots++; }
          }
        }
      }
    }
    expect(woodSpots).toBeGreaterThan(20);
    expect(openSpots).toBeGreaterThan(20);
    // Per hectare: a closed wood holds over 100 trees, open ground a handful at most.
    expect(wood / woodSpots).toBeGreaterThan(100);
    expect(open / openSpots).toBeLessThan(3);
  });

  it('keep clear of the sea, the river, every runway and the approaches', () => {
    for (const [e, n] of [[0, 1_800], [6_500, 8_000], [-16_750, 13_000]]) expect(airportClearance(e, n)).toBe(0);
    // Runway ends and 1 km out along the approaches.
    for (const file of ISLAND_AIRPORTS) {
      for (const rw of file.runways) {
        const [a, b] = rw.thresholds.map((t) => gridToMap(file, t));
        const len = Math.hypot(b.e - a.e, b.n - a.n);
        for (const [from, to] of [[a, b], [b, a]]) {
          // From the far end, past this threshold, 1 km out along the approach.
          for (let d = -len; d <= 1_000; d += 100) {
            const e = from.e + ((from.e - to.e) / len) * d;
            const n = from.n + ((from.n - to.n) / len) * d;
            expect(airportClearance(e, n), `${file.icao} ${d} m`).toBe(0);
          }
        }
      }
    }
    // No tree in the river channel or the sea, over a band of cells across the river's course.
    const seen = new Set<string>();
    for (const [e, n] of river.filter((_, k) => k % 25 === 0)) {
      const [cx, cy] = cellAt(e, n);
      if (seen.has(`${cx},${cy}`)) continue;
      seen.add(`${cx},${cy}`);
      const trees = treesInCell(terrain, cx, cy, clear);
      for (let k = 0; k < trees.length; k += TREE_STRIDE) {
        expect(mask.near(trees[k], trees[k + 1])).toBe(false);
        expect(trees[k + 2]).toBeGreaterThan(3);
      }
    }
  });

  it('are quick to generate (a cell while flying)', () => {
    const [cx, cy] = cellAt(4_000, 10_500);
    const start = performance.now();
    for (let i = 0; i < 3; i++) treesInCell(terrain, cx + i, cy, clear);
    const ms = (performance.now() - start) / 3;
    console.log(`tree cell: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(150);
  });
});
