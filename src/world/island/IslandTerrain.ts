import { decodeHeights, ISLAND, SPACING } from './generateIsland';

/**
 * eNIX Island's ground, read from the shipped heightmap. Renderer-free: the Babylon.js terrain
 * draws exactly these triangles, and the physics asks `heightAt` for the ground under the wheels,
 * so the aircraft rolls on the surface you see.
 *
 * Map coordinates: meters east (`e`) and north (`n`) of the island's origin; heights in meters
 * above sea level. Outside the map the sea floor continues at the map's edge depth.
 */
export class IslandTerrain {
  readonly size = ISLAND.size;
  readonly spacing = SPACING;
  readonly extent = ISLAND.extent;

  constructor(readonly heights: Float32Array) {
    if (heights.length !== this.size * this.size) throw new Error(`Island heightmap has ${heights.length} samples, expected ${this.size ** 2}`);
  }

  /** From the shipped file's bytes once un-gzipped. */
  static fromBytes(bytes: Uint8Array): IslandTerrain {
    return new IslandTerrain(decodeHeights(bytes));
  }

  /** Height of sample (col, row): col 0 = west edge, row 0 = north edge. Clamped to the map. */
  sample(col: number, row: number): number {
    const c = col < 0 ? 0 : col >= this.size ? this.size - 1 : col;
    const r = row < 0 ? 0 : row >= this.size ? this.size - 1 : row;
    return this.heights[r * this.size + c];
  }

  /** Map position of a sample. */
  position(col: number, row: number): { e: number; n: number } {
    return { e: -this.extent / 2 + col * this.spacing, n: this.extent / 2 - row * this.spacing };
  }

  /**
   * Ground height at (e, n), on the same triangles the renderer draws at full detail: each grid
   * cell is split along its north-west to south-east diagonal.
   */
  heightAt(e: number, n: number): number {
    const x = (e + this.extent / 2) / this.spacing;
    const y = (this.extent / 2 - n) / this.spacing;
    const col = Math.floor(x);
    const row = Math.floor(y);
    const fx = x - col;
    const fy = y - row;
    const a = this.sample(col, row); // north-west
    const b = this.sample(col + 1, row); // north-east
    const c = this.sample(col, row + 1); // south-west
    const d = this.sample(col + 1, row + 1); // south-east
    return fy > fx ? a + (d - c) * fx + (c - a) * fy : a + (b - a) * fx + (d - b) * fy;
  }

  /**
   * Upward unit normal at sample (col, row), from the slope across `step` samples each side
   * (a coarser terrain level uses its own spacing, so its light matches its shape).
   */
  normalAt(col: number, row: number, step = 1): [number, number, number] {
    const dhdE = (this.sample(col + step, row) - this.sample(col - step, row)) / (2 * step * this.spacing);
    const dhdN = (this.sample(col, row - step) - this.sample(col, row + step)) / (2 * step * this.spacing);
    // Normal of the surface h(e, n) in (east, up, north).
    const len = Math.hypot(dhdE, 1, dhdN);
    return [-dhdE / len, 1 / len, -dhdN / len];
  }
}
