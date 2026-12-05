import { createNoise, fbm, ISLAND, smoothstep } from './generateIsland';

/**
 * What covers the ground where: how much grass, rock, sand and farmland to blend at a point.
 * Renderer-free (the Babylon.js terrain shader blends its textures with these weights; another
 * engine can paint its own the same way).
 */
export type Splat = [grass: number, rock: number, sand: number, farm: number];

const fieldNoise = createNoise(ISLAND.seed + 10);
const dryNoise = createNoise(ISLAND.seed + 11);

/** Where farm patches grow: smooth noise over kilometers. */
function patchNoise(e: number, n: number): number {
  return fbm(fieldNoise, e / 3_200, n / 3_200, 3) + 0.15 * fbm(dryNoise, e / 700, n / 700, 2);
}

/**
 * `patchNoise` precomputed on a 100 m grid over the map (and a little beyond), then interpolated:
 * the terrain asks for it at every vertex while flying, and the noise itself is slow.
 */
const PATCH_CELL = 100;
const PATCH_SIDE = Math.ceil(ISLAND.extent / PATCH_CELL) + 3;
let patchGrid: Float32Array | null = null;
function patchesAt(e: number, n: number): number {
  const origin = -ISLAND.extent / 2 - PATCH_CELL;
  if (!patchGrid) {
    patchGrid = new Float32Array(PATCH_SIDE * PATCH_SIDE);
    for (let j = 0; j < PATCH_SIDE; j++)
      for (let i = 0; i < PATCH_SIDE; i++) patchGrid[j * PATCH_SIDE + i] = patchNoise(origin + i * PATCH_CELL, origin + j * PATCH_CELL);
  }
  const x = Math.min(Math.max((e - origin) / PATCH_CELL, 0), PATCH_SIDE - 1.001);
  const y = Math.min(Math.max((n - origin) / PATCH_CELL, 0), PATCH_SIDE - 1.001);
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const g = patchGrid;
  const top = g[j * PATCH_SIDE + i] * (1 - fx) + g[j * PATCH_SIDE + i + 1] * fx;
  const bottom = g[(j + 1) * PATCH_SIDE + i] * (1 - fx) + g[(j + 1) * PATCH_SIDE + i + 1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * @param height meters above sea level
 * @param slope  1 − the normal's upward part: 0 flat, about 0.3 at 45°
 * @param e, n   map position, m (field patches)
 * Weights add up to 1.
 */
export function splatAt(height: number, slope: number, e: number, n: number): Splat {
  // Beaches, and the sea floor seen through shallow water.
  const sand = 1 - smoothstep(2.2, 4.5, height);
  // Cliffs and steep slopes, and bare rock high on the mountain.
  const rock = Math.max(smoothstep(0.16, 0.32, slope), smoothstep(900, 1250, height) * smoothstep(0.05, 0.12, slope));
  // Farm fields on the gentle lowland, in patches, never on the airport's plateau.
  const ae = e - ISLAND.airport.e;
  const an = n - ISLAND.airport.n;
  const airportDistance = Math.sqrt(ae * ae + an * an);
  let farm =
    (1 - smoothstep(0.03, 0.07, slope)) *
    smoothstep(6, 12, height) *
    (1 - smoothstep(330, 420, height)) *
    smoothstep(ISLAND.airport.flatRadius, ISLAND.airport.flatRadius + 600, airportDistance);
  if (farm > 0) farm *= smoothstep(0.06, 0.2, patchesAt(e, n));

  // Sand first, then rock over what is left, then farmland; grass takes the rest.
  let rest = 1;
  const s = sand;
  rest -= s;
  const r = rock * rest;
  rest -= r;
  const f = farm * rest;
  rest -= f;
  return [rest, r, s, f];
}
