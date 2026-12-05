import { describe, expect, it } from 'vitest';
import { IslandTerrain } from './IslandTerrain';
import { buildChunkMesh, CHUNK_CELLS, CHUNKS_PER_SIDE, lodForDistance, LOD_STEPS } from './terrainMesh';
import { ISLAND } from './generateIsland';

// A small synthetic terrain: a tilted plane plus a bump, so heights differ everywhere.
const size = ISLAND.size;
const heights = new Float32Array(size * size);
for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) heights[r * size + c] = 0.05 * c - 0.02 * r + 10 * Math.sin(c / 37) * Math.cos(r / 23);
const terrain = new IslandTerrain(heights);

describe('chunks', () => {
  it('tile the map', () => {
    expect(CHUNKS_PER_SIDE).toBe(16);
    expect(CHUNKS_PER_SIDE * CHUNK_CELLS).toBe(size - 1);
  });

  it('pick finer levels near the camera', () => {
    expect(lodForDistance(500)).toBe(0);
    expect(lodForDistance(5_000)).toBe(1);
    expect(lodForDistance(100_000)).toBe(LOD_STEPS.length - 1);
    expect(lodForDistance(500, 1, 1)).toBe(1);
    expect(lodForDistance(5_000, 2)).toBe(0);
  });

  it('put vertices on the samples, in the scene axes (x east, z south)', () => {
    const m = buildChunkMesh(terrain, 3, 5, 0);
    const side = CHUNK_CELLS + 1;
    expect(m.positions.length / 3).toBe(side * side + 4 * side);
    const { e, n } = terrain.position(3 * CHUNK_CELLS, 5 * CHUNK_CELLS);
    expect(m.positions[0]).toBeCloseTo(e, 3);
    expect(m.positions[1]).toBeCloseTo(terrain.sample(3 * CHUNK_CELLS, 5 * CHUNK_CELLS), 4);
    expect(m.positions[2]).toBeCloseTo(-n, 3);
    // The next vertex is one sample east.
    expect(m.positions[3] - m.positions[0]).toBeCloseTo(terrain.spacing, 6);
  });

  it('match heightAt inside a cell at level 0 (same triangles as the physics)', () => {
    const m = buildChunkMesh(terrain, 0, 0, 0);
    const side = CHUNK_CELLS + 1;
    const p = (v: number) => [m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]];
    // Cell (10, 10): triangles (a, d, c) and (a, b, d) by the index layout.
    const a = 10 * side + 10;
    const tri = [a, a + side + 1, a + side];
    const idx = Array.from(m.indices);
    const at = idx.findIndex((_, i) => i % 3 === 0 && idx[i] === tri[0] && idx[i + 1] === tri[1] && idx[i + 2] === tri[2]);
    expect(at).toBeGreaterThanOrEqual(0);
    // A point in that south-west triangle, interpolated on the triangle's plane.
    const [A, D, C] = tri.map(p);
    const w = [0.5, 0.3, 0.2];
    const x = w[0] * A[0] + w[1] * C[0] + w[2] * D[0];
    const y = w[0] * A[1] + w[1] * C[1] + w[2] * D[1];
    const z = w[0] * A[2] + w[1] * C[2] + w[2] * D[2];
    expect(terrain.heightAt(x, -z)).toBeCloseTo(y, 4);
  });

  it('hang skirts below the edges', () => {
    const m = buildChunkMesh(terrain, 7, 7, 2);
    const side = CHUNK_CELLS / 4 + 1;
    const top = m.positions[1];
    const skirt = m.positions[side * side * 3 + 1];
    expect(skirt).toBeLessThan(top - 10);
    expect(Math.max(...m.indices)).toBeLessThan(m.positions.length / 3);
  });
});
