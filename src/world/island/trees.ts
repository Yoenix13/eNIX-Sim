import { ISLAND, RIVER_HALF_WIDTH, smoothstep } from './generateIsland';
import type { IslandTerrain } from './IslandTerrain';
import { airportClearance, forestAt, splatAt } from './landcover';

/**
 * Where eNIX Island's trees stand. Renderer-free: the Babylon.js forest draws what this returns.
 *
 * Trees sit on a jittered grid of candidate spots (one every `TREE_SPACING` m over the whole map,
 * numbered from the map's corner so neighbouring cells join seamlessly). A spot gets a tree with
 * the probability `forestAt` gives there (a closed canopy deep in the woods, thinning at their
 * edges), plus a few lone trees in the open grass. Each spot's own hash decides, so the same
 * trees always grow in the same places.
 */

/** Trees are generated and drawn in square cells of this size, m. */
export const TREE_CELL = 1_000;
/** Distance between candidate spots, m: about 140 trees per hectare in a dense wood. */
export const TREE_SPACING = 8.5;
/** Floats per tree in a cell's list (see `treesInCell`). */
export const TREE_STRIDE = 7;
/** Cells per side over the map. */
export const TREE_CELLS_PER_SIDE = Math.ceil(ISLAND.extent / TREE_CELL);

/** Kinds of tree, as stored in a cell's list. */
export const TreeKind = { Conifer: 0, Broadleaf: 1 } as const;

/** Integer hash of a spot (and a salt), as a number in [0, 1). */
export function spotHash(i: number, j: number, salt: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4_294_967_296;
}

/**
 * Cells of the map close to the river: no tree may stand in its channel (it would poke out of
 * the water). A 20 m grid marks every cell within the channel's half width plus a margin.
 */
export class RiverMask {
  private static readonly CELL = 20;
  private readonly cells = new Set<number>();

  constructor(river: readonly (readonly [number, number, number])[]) {
    const c = RiverMask.CELL;
    const reach = RIVER_HALF_WIDTH + 8;
    for (let k = 0; k < river.length - 1; k++) {
      const [e0, n0] = river[k];
      const [e1, n1] = river[k + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(e1 - e0, n1 - n0) / 5));
      for (let s = 0; s <= steps; s++) {
        const e = e0 + ((e1 - e0) * s) / steps;
        const n = n0 + ((n1 - n0) * s) / steps;
        for (let i = Math.floor((e - reach) / c); i <= Math.floor((e + reach) / c); i++)
          for (let j = Math.floor((n - reach) / c); j <= Math.floor((n + reach) / c); j++)
            if (Math.hypot((i + 0.5) * c - e, (j + 0.5) * c - n) < reach + c * 0.71) this.cells.add(i * 100_003 + j);
      }
    }
  }

  near(e: number, n: number): boolean {
    const c = RiverMask.CELL;
    return this.cells.has(Math.floor(e / c) * 100_003 + Math.floor(n / c));
  }
}

/** Map position of cell (cx, cy)'s south-west corner: cx counts east, cy north, from the south-west. */
export function cellOrigin(cx: number, cy: number): { e: number; n: number } {
  return { e: -ISLAND.extent / 2 + cx * TREE_CELL, n: -ISLAND.extent / 2 + cy * TREE_CELL };
}

/** Probability of a tree at a spot: the woods, plus lone trees scattered over open grassland. */
export function treeDensity(terrain: IslandTerrain, e: number, n: number): { density: number; height: number } {
  const h = terrain.heightAt(e, n);
  if (h < 4) return { density: 0, height: h };
  const d = 4;
  const sE = (terrain.heightAt(e + d, n) - terrain.heightAt(e - d, n)) / (2 * d);
  const sN = (terrain.heightAt(e, n + d) - terrain.heightAt(e, n - d)) / (2 * d);
  const slope = 1 - 1 / Math.sqrt(sE * sE + 1 + sN * sN);
  const forest = forestAt(h, slope, e, n);
  if (forest > 0.3) return { density: forest, height: h };
  // A lone tree here and there on the grass (not on farmland, beaches or rock).
  const grass = splatAt(h, slope, e, n)[0];
  const lone = 0.012 * grass * smoothstep(8, 20, h) * (1 - smoothstep(850, 1_000, h)) * airportClearance(e, n);
  return { density: Math.max(forest, lone), height: h };
}

/**
 * Every tree of cell (cx, cy), as `TREE_STRIDE` floats each:
 * east m, north m, ground height m, tree height m, crown width factor, yaw rad, kind (`TreeKind`).
 * `clear(e, n)` may veto a spot (the river channel).
 */
export function treesInCell(terrain: IslandTerrain, cx: number, cy: number, clear?: (e: number, n: number) => boolean): Float32Array {
  const origin = cellOrigin(cx, cy);
  const half = ISLAND.extent / 2;
  const i0 = Math.ceil((origin.e + half) / TREE_SPACING);
  const i1 = Math.ceil((origin.e + TREE_CELL + half) / TREE_SPACING);
  const j0 = Math.ceil((origin.n + half) / TREE_SPACING);
  const j1 = Math.ceil((origin.n + TREE_CELL + half) / TREE_SPACING);
  const out: number[] = [];
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      const chance = spotHash(i, j, 0);
      // Jitter within the spot's square, so the woods show no rows.
      const e = -half + (i + spotHash(i, j, 1) - 0.5) * TREE_SPACING;
      const n = -half + (j + spotHash(i, j, 2) - 0.5) * TREE_SPACING;
      const { density, height } = treeDensity(terrain, e, n);
      if (chance >= density) continue;
      if (clear && !clear(e, n)) continue;
      // Conifers take over with altitude; broadleaf trees in the lowland, some mixed in.
      const coniferShare = 0.1 + 0.8 * smoothstep(150, 600, height);
      const kind = spotHash(i, j, 3) < coniferShare ? TreeKind.Conifer : TreeKind.Broadleaf;
      const size = spotHash(i, j, 4);
      // Shorter trees towards the treeline and at the woods' ragged edges.
      const vigour = (1 - 0.35 * smoothstep(700, 1_050, height)) * (0.75 + 0.25 * Math.min(1, density * 1.6));
      const treeHeight = (kind === TreeKind.Conifer ? 12 + 12 * size : 8 + 9 * size) * vigour;
      out.push(e, n, height, treeHeight, 0.85 + 0.3 * spotHash(i, j, 5), spotHash(i, j, 6) * Math.PI * 2, kind);
    }
  }
  return Float32Array.from(out);
}
