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
 * A slow noise precomputed on a 100 m grid over the map (and a little beyond), then interpolated:
 * the terrain and the tree placement ask for it at every vertex and every tree while flying.
 */
const GRID_CELL = 100;
const GRID_SIDE = Math.ceil(ISLAND.extent / GRID_CELL) + 3;
function gridSampler(noise: (e: number, n: number) => number): (e: number, n: number) => number {
  let grid: Float32Array | null = null;
  const origin = -ISLAND.extent / 2 - GRID_CELL;
  return (e, n) => {
    if (!grid) {
      grid = new Float32Array(GRID_SIDE * GRID_SIDE);
      for (let j = 0; j < GRID_SIDE; j++)
        for (let i = 0; i < GRID_SIDE; i++) grid[j * GRID_SIDE + i] = noise(origin + i * GRID_CELL, origin + j * GRID_CELL);
    }
    const x = Math.min(Math.max((e - origin) / GRID_CELL, 0), GRID_SIDE - 1.001);
    const y = Math.min(Math.max((n - origin) / GRID_CELL, 0), GRID_SIDE - 1.001);
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const g = grid;
    const top = g[j * GRID_SIDE + i] * (1 - fx) + g[j * GRID_SIDE + i + 1] * fx;
    const bottom = g[(j + 1) * GRID_SIDE + i] * (1 - fx) + g[(j + 1) * GRID_SIDE + i + 1] * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

const patchesAt = gridSampler(patchNoise);

const forestNoise = createNoise(ISLAND.seed + 12);
/** Where woods grow: large stands a few kilometers across with ragged edges. */
const forestNoiseAt = gridSampler((e, n) => fbm(forestNoise, e / 2_600, n / 2_600, 4) + 0.35 * fbm(forestNoise, e / 450 + 31.7, n / 450 - 12.3, 2));

/** How much of the gentle lowland is farmland at a point (0…1, before sand and rock). */
function farmWeight(height: number, slope: number, e: number, n: number): number {
  const ae = e - ISLAND.airport.e;
  const an = n - ISLAND.airport.n;
  const airportDistance = Math.sqrt(ae * ae + an * an);
  const farm =
    (1 - smoothstep(0.03, 0.07, slope)) *
    smoothstep(6, 12, height) *
    (1 - smoothstep(330, 420, height)) *
    smoothstep(ISLAND.airport.flatRadius, ISLAND.airport.flatRadius + 600, airportDistance);
  return farm > 0 ? farm * smoothstep(0.06, 0.2, patchesAt(e, n)) : 0;
}

/**
 * 0 where nothing tall may grow near an airport, 1 elsewhere: the main airport's whole plateau,
 * and around each small airfield its graded strip plus an approach funnel off both runway ends
 * (widening 15 % each side, 1.2 km long), so trees never stand in a landing path.
 */
export function airportClearance(e: number, n: number): number {
  const ae = e - ISLAND.airport.e;
  const an = n - ISLAND.airport.n;
  let clear = smoothstep(ISLAND.airport.flatRadius + 150, ISLAND.airport.flatRadius + 650, Math.sqrt(ae * ae + an * an));
  for (const field of ISLAND.airfields) {
    const h = (field.headingDeg * Math.PI) / 180;
    const de = e - field.e;
    const dn = n - field.n;
    const u = de * Math.sin(h) + dn * Math.cos(h);
    const v = -de * Math.cos(h) + dn * Math.sin(h);
    const first = field.profileFt[0][0];
    const last = field.profileFt[field.profileFt.length - 1][0];
    const beyond = Math.max(first - u, u - last, 0);
    const sideMargin = Math.abs(v) - (field.halfWidth + 40 + 0.15 * beyond);
    const endMargin = beyond - 1_200;
    clear = Math.min(clear, smoothstep(0, 80, Math.max(sideMargin, endMargin)));
  }
  return clear;
}

/**
 * How wooded the ground is at a point, 0…1: woods on the hills and the mountain's lower flanks,
 * in patches, never on beaches, farmland, cliffs, above the treeline (about 1,000 m) or near an
 * airport. The terrain paints a canopy where this is high; the 3D trees grow with this density.
 */
export function forestAt(height: number, slope: number, e: number, n: number): number {
  if (height < 5) return 0;
  // More woods higher up, where the land is not farmed.
  const noise = forestNoiseAt(e, n) + 0.22 * smoothstep(120, 520, height);
  let f = smoothstep(0.02, 0.16, noise);
  if (f <= 0) return 0;
  f *= smoothstep(6, 22, height) * (1 - smoothstep(900, 1_080, height)) * (1 - smoothstep(0.2, 0.3, slope));
  if (f <= 0) return 0;
  f *= 1 - smoothstep(0.1, 0.45, farmWeight(height, slope, e, n));
  return f > 0 ? f * airportClearance(e, n) : 0;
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
  const farm = farmWeight(height, slope, e, n);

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
