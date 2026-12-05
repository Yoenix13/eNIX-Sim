import { ISLAND } from './generateIsland';
import type { IslandTerrain } from './IslandTerrain';
import { forestAt, splatAt } from './landcover';

/**
 * The island's terrain cut into square chunks, each drawn at a level of detail that depends on
 * its distance from the camera. Renderer-free: this builds plain vertex arrays that the
 * Babylon.js terrain uploads (and another engine could too).
 *
 * Vertex positions use the virtual world's Y-up axes: x = east, y = height, z = south (−north).
 */

/** Grid cells along a chunk's side at full detail. */
export const CHUNK_CELLS = 128;
/** Chunks along each side of the map (16 × 16 chunks of about 3.75 km). */
export const CHUNKS_PER_SIDE = (ISLAND.size - 1) / CHUNK_CELLS;
/** Samples skipped per vertex at each level of detail: level 0 is every sample (≈ 29 m). */
export const LOD_STEPS = [1, 2, 4, 8, 16] as const;
/** Farthest distance (m) from the camera to a chunk for each level, at the High preset. */
const LOD_DISTANCES = [3_000, 7_000, 14_000, 26_000];

/**
 * Level of detail for a chunk `distance` meters from the camera. `detail` scales the distances
 * (more than 1 keeps fine detail further away), `bias` coarsens every chunk by that many levels.
 */
export function lodForDistance(distance: number, detail = 1, bias = 0): number {
  let lod = LOD_DISTANCES.findIndex((d) => distance < d * detail);
  if (lod < 0) lod = LOD_STEPS.length - 1;
  return Math.min(lod + bias, LOD_STEPS.length - 1);
}

export interface ChunkMeshData {
  positions: Float32Array;
  normals: Float32Array;
  /** Ground cover weights per vertex (grass, rock, sand, farm), see landcover.ts. */
  splats: Float32Array;
  /** How wooded the ground is per vertex (0…1, see `forestAt`): the terrain paints a canopy. */
  forests: Float32Array;
  indices: Uint32Array;
}

/**
 * Builds chunk (cx, cy) at level `lod`: cx counts eastward from the west edge, cy southward
 * from the north edge. Each cell is split along its north-west to south-east diagonal, exactly as
 * `IslandTerrain.heightAt` interpolates, so at level 0 the physics rolls on the drawn surface.
 *
 * Neighbouring chunks at different levels do not share every edge vertex, which would leave
 * thin cracks; a skirt (a strip hanging down from each edge) hides them.
 */
export function buildChunkMesh(terrain: IslandTerrain, cx: number, cy: number, lod: number): ChunkMeshData {
  const step = LOD_STEPS[lod];
  const side = CHUNK_CELLS / step + 1;
  const col0 = cx * CHUNK_CELLS;
  const row0 = cy * CHUNK_CELLS;
  const skirtDepth = 6 + 10 * step;
  const count = side * side + 4 * side;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const splats = new Float32Array(count * 4);
  const forests = new Float32Array(count);

  // Written out by hand (no small arrays per vertex): a full-detail chunk has 17,000 vertices
  // and is rebuilt while flying.
  const half = terrain.extent / 2;
  const spacing = terrain.spacing;
  const twoStep = 2 * step * spacing;
  const put = (v: number, col: number, row: number, drop: number) => {
    const h = terrain.sample(col, row);
    const e = -half + col * spacing;
    const n = half - row * spacing;
    // The normal as in IslandTerrain.normalAt, inlined.
    const dhdE = (terrain.sample(col + step, row) - terrain.sample(col - step, row)) / twoStep;
    const dhdN = (terrain.sample(col, row - step) - terrain.sample(col, row + step)) / twoStep;
    const inv = 1 / Math.sqrt(dhdE * dhdE + 1 + dhdN * dhdN); // (Math.hypot is several times slower)
    const p = v * 3;
    positions[p] = e;
    positions[p + 1] = h - drop;
    positions[p + 2] = -n;
    normals[p] = -dhdE * inv;
    normals[p + 1] = inv;
    normals[p + 2] = dhdN * inv;
    const w = splatAt(h, 1 - inv, e, n);
    forests[v] = forestAt(h, 1 - inv, e, n);
    const q = v * 4;
    splats[q] = w[0];
    splats[q + 1] = w[1];
    splats[q + 2] = w[2];
    splats[q + 3] = w[3];
  };

  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) put(j * side + i, col0 + i * step, row0 + j * step, 0);

  // Skirt vertices: under the north, south, west and east edges, in that order.
  const edges: [number, number][][] = [
    Array.from({ length: side }, (_, i) => [i, 0]),
    Array.from({ length: side }, (_, i) => [i, side - 1]),
    Array.from({ length: side }, (_, j) => [0, j]),
    Array.from({ length: side }, (_, j) => [side - 1, j]),
  ];
  let v = side * side;
  const skirtStart: number[] = [];
  for (const edge of edges) {
    skirtStart.push(v);
    for (const [i, j] of edge) put(v++, col0 + i * step, row0 + j * step, skirtDepth);
  }

  const quads = (side - 1) * (side - 1);
  // Skirt quads are drawn from both sides (cheap, and no winding to get wrong).
  const indices = new Uint32Array(quads * 6 + 4 * (side - 1) * 12);
  let k = 0;
  for (let j = 0; j < side - 1; j++) {
    for (let i = 0; i < side - 1; i++) {
      const a = j * side + i; // north-west
      const b = a + 1; // north-east
      const c = a + side; // south-west
      const d = c + 1; // south-east
      // Clockwise seen from above: Babylon.js's front faces, in its right-handed mode too (checked
      // on screen: the other order showed the terrain's underside only).
      indices.set([a, d, c, a, b, d], k);
      k += 6;
    }
  }
  edges.forEach((edge, s) => {
    for (let m = 0; m < side - 1; m++) {
      const [i0, j0] = edge[m];
      const [i1, j1] = edge[m + 1];
      const t0 = j0 * side + i0;
      const t1 = j1 * side + i1;
      const b0 = skirtStart[s] + m;
      const b1 = b0 + 1;
      indices.set([t0, b0, b1, t0, b1, t1, t0, b1, b0, t0, t1, b1], k);
      k += 12;
    }
  });
  return { positions, normals, splats, forests, indices };
}

/** Lowest and highest ground in a chunk, m: its bounding box for the distance to the camera. */
export function chunkHeightRange(terrain: IslandTerrain, cx: number, cy: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j <= CHUNK_CELLS; j += 4) {
    for (let i = 0; i <= CHUNK_CELLS; i += 4) {
      const h = terrain.sample(cx * CHUNK_CELLS + i, cy * CHUNK_CELLS + j);
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return [min, max];
}
