/**
 * eNIX Island: the virtual world's terrain, generated from a fixed seed.
 *
 * Plain TypeScript with no imports at all, so that both the app and the build script
 * (`scripts/build-island.ts`, run directly by Node) can use it, and so a port to another engine
 * only has to read the shipped heightmap. Map coordinates are meters east (`e`) and north (`n`)
 * of the island's origin (the start runway's threshold); heights are meters above sea level.
 *
 * The island, 60 × 60 km of map:
 * - a coast with coves, sloping into the sea floor;
 * - farm plains rising gently inland to the airport plateau;
 * - rolling hills to the north-east;
 * - a 1,500 m mountain on the north-west coast, rocky and ridged;
 * - a river that starts on the mountain's flank and winds through a valley to the south-west coast;
 * - a flat plateau around the airport at exactly the runway's elevation;
 * - two smaller airfields cut into the slopes (`ISLAND.airfields`): a grass strip in the hills and
 *   a mountain altiport whose short runway climbs at 10 %.
 */

/** What the generator makes and the app reads. */
export const ISLAND = {
  seed: 1907,
  /**
   * Where the map's origin is on the globe (degrees): the flight model flies in latitude and
   * longitude, so the island needs an anchor. For now the start runway's threshold (GMMN 35R
   * coordinates, the aircraft's start point); the island's own airport replaces it in A4.
   */
  origin: { latitude: 33.351799, longitude: -7.582489 },
  /** Samples along each side of the square heightmap. */
  size: 2049,
  /** Width of the map, m (centered on the origin). */
  extent: 60_000,
  /** Height of the flat area around the airport, m: the start runway's 656 ft. */
  airportElevation: 656 * 0.3048,
  airport: { e: 0, n: 1800, flatRadius: 3200, blendRadius: 1800 },
  mountain: { e: -15_000, n: 13_000, peak: 1500 },
  /**
   * Ground graded for the smaller airfields: a strip along `headingDeg` (true) through (e, n),
   * `halfWidth` m each side of its centerline, whose height follows `profileFt` (distance along
   * the heading from (e, n) in m, height in feet; straight between the points, flat beyond the
   * ends), blended into the land around over `blend` m. The airport files put their runways on
   * these strips, at these heights (checked in `islandAirports.test.ts`).
   */
  airfields: [
    // ENXH, eNIX Hills: a level grass strip in a hollow of the hills.
    { icao: 'ENXH', e: 6_500, n: 8_000, headingDeg: 100, halfWidth: 110, blend: 300, profileFt: [[-480, 960], [480, 960]] },
    // ENXM, eNIX Altiport: on a shelf of the mountain's west flank; the runway climbs 60 m in
    // 600 m towards the peak, to a level parking area at the top.
    {
      icao: 'ENXM', e: -16_750, n: 13_000, headingDeg: 75, halfWidth: 60, blend: 250,
      profileFt: [[-340, 3177], [-300, 3190], [300, 3387], [440, 3387]],
    },
  ],
  /** Heights are stored as whole decimeters. */
  heightScale: 10,
} as const;

/** Distance between two samples of the heightmap, m (about 29 m). */
export const SPACING = ISLAND.extent / (ISLAND.size - 1);

export interface RiverPoint {
  e: number;
  n: number;
  /** Height of the water surface there, m above sea level. */
  h: number;
}

// ---------------------------------------------------------------------------------------------
// Noise

/** A small fast deterministic random generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2D gradient (Perlin) noise from a seed: smooth values in about -1…1. */
export function createNoise(seed: number): (x: number, y: number) => number {
  const random = seededRandom(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const gx = new Float64Array(256);
  const gy = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const a = random() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const dot = (ix: number, iy: number, dx: number, dy: number) => {
      const g = perm[perm[ix] + iy];
      return gx[g] * dx + gy[g] * dy;
    };
    const n00 = dot(X, Y, xf, yf);
    const n10 = dot(X + 1, Y, xf - 1, yf);
    const n01 = dot(X, Y + 1, xf, yf - 1);
    const n11 = dot(X + 1, Y + 1, xf - 1, yf - 1);
    const u = fade(xf);
    const v = fade(yf);
    return 1.414 * ((n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v);
  };
}

/** Fractal noise: several octaves of `noise`, each twice as fine and half as strong. */
export function fbm(noise: (x: number, y: number) => number, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq + i * 17.3, y * freq - i * 9.1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Ridged fractal noise (0…1): sharp crests like eroded mountain ridges. */
export function ridged(noise: (x: number, y: number) => number, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let r = 1 - Math.abs(noise(x * freq + i * 31.7, y * freq + i * 11.3));
    r *= r * weight;
    weight = Math.min(1, r * 2);
    sum += amp * r;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------
// The landscape

/** The river's course before carving, from the mountain to the sea (m). */
/** Distance between the river's points, m. */
const RIVER_STEP = 60;

const RIVER_COURSE: [number, number][] = [
  [-10_500, 8_500],
  [-8_200, 5_200],
  [-6_400, 2_400],
  [-6_700, -1_500],
  [-8_600, -5_200],
  [-11_800, -8_400],
  [-15_000, -11_500],
  [-18_500, -15_500],
  [-21_500, -19_500],
];

interface Landscape {
  /** Terrain height before the river is carved, m. */
  base(e: number, n: number): number;
}

function createLandscape(seed: number): Landscape {
  const coastNoise = createNoise(seed);
  const landNoise = createNoise(seed + 1);
  const hillNoise = createNoise(seed + 2);
  const rockNoise = createNoise(seed + 3);
  const { airport, mountain } = ISLAND;

  return {
    base(e, n) {
      const km = 1 / 1000;
      // Island outline: an ellipse whose edge wanders (domain warp) to make bays and capes.
      const de = (e - 1_000) / 24_000;
      const dn = (n - 2_000) / 22_000;
      const warp = 0.19 * fbm(coastNoise, e * km / 9, n * km / 9, 3) + 0.035 * fbm(coastNoise, e * km / 1.6, n * km / 1.6, 3);
      const d = Math.hypot(de, dn) + warp;

      // Land: a low bluff behind the beach, then plains rising gently inland.
      const inland = smoothstep(0.95, 0.45, d);
      let h = 5 + 28 * smoothstep(0.95, 0.86, d) + 220 * inland + 22 * inland * fbm(landNoise, e * km / 4, n * km / 4, 4);
      // Small undulations everywhere on land.
      h += 14 * smoothstep(0.95, 0.8, d) * fbm(landNoise, e * km / 1.2, n * km / 1.2, 3);

      // Rolling hills to the north-east.
      const hr = Math.hypot(e - 12_000, n - 11_000) / 9_000;
      h += 340 * Math.exp(-hr * hr) * ridged(hillNoise, e * km / 3.2, n * km / 3.2, 4);

      // The mountain, ridged near its top.
      const mr = Math.hypot(e - mountain.e, n - mountain.n);
      const cone = Math.exp(-((mr / 4_600) ** 2));
      const rocky = 0.72 + 0.4 * ridged(rockNoise, e * km / 2.4, n * km / 2.4, 5);
      h += 1_220 * cone * rocky + 180 * Math.exp(-((mr / 9_000) ** 2));

      // The shore: a narrow beach where the land meets the sea floor, which deepens offshore.
      const shore = smoothstep(0.935, 0.985, d);
      h = lerp(h, -5 - 140 * smoothstep(0.985, 1.5, d), shore);

      // The airport plateau: exactly flat at the runway's elevation.
      const ar = Math.hypot(e - airport.e, n - airport.n);
      const flat = 1 - smoothstep(airport.flatRadius, airport.flatRadius + airport.blendRadius, ar);
      h = lerp(h, ISLAND.airportElevation, flat);

      // The airfields' graded strips.
      for (const field of ISLAND.airfields) h = lerp(h, ...airfieldGrade(field, e, n));
      return h;
    },
  };
}

type Airfield = (typeof ISLAND.airfields)[number];

/** The graded height of an airfield's strip at (e, n), and how much it replaces the land there (0–1). */
export function airfieldGrade(field: Airfield, e: number, n: number): [number, number] {
  const h = (field.headingDeg * Math.PI) / 180;
  const [de, dn] = [e - field.e, n - field.n];
  const u = de * Math.sin(h) + dn * Math.cos(h);
  const v = -de * Math.cos(h) + dn * Math.sin(h);
  const profile = field.profileFt;
  const [u0, u1] = [profile[0][0], profile[profile.length - 1][0]];
  const outside = Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(Math.abs(v) - field.halfWidth, 0));
  const weight = 1 - smoothstep(0, field.blend, outside);
  if (weight <= 0) return [0, 0];
  const at = Math.min(Math.max(u, u0), u1);
  let k = 1;
  while (k < profile.length - 1 && profile[k][0] < at) k++;
  const [[ua, fa], [ub, fb]] = [profile[k - 1], profile[k]];
  const feet = fa + ((fb - fa) * (at - ua)) / (ub - ua);
  return [feet * 0.3048, weight];
}

/** Densifies the course and smooths it into gentle meanders. */
function riverPath(seed: number): { e: number; n: number }[] {
  const meander = createNoise(seed + 4);
  const out: { e: number; n: number }[] = [];
  const step = RIVER_STEP;
  for (let i = 0; i < RIVER_COURSE.length - 1; i++) {
    const [e0, n0] = RIVER_COURSE[i];
    const [e1, n1] = RIVER_COURSE[i + 1];
    const len = Math.hypot(e1 - e0, n1 - n0);
    const count = Math.ceil(len / step);
    for (let k = 0; k < count; k++) {
      const t = k / count;
      // Catmull-Rom through the neighbours for a smooth curve.
      const p0 = RIVER_COURSE[Math.max(i - 1, 0)];
      const p3 = RIVER_COURSE[Math.min(i + 2, RIVER_COURSE.length - 1)];
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      const e = cr(p0[0], e0, e1, p3[0]);
      const n = cr(p0[1], n0, n1, p3[1]);
      // Meanders: a sideways offset that wanders along the course.
      const s = out.length * step;
      const off = 420 * meander(s / 2_600, 0.5);
      const nx = -(n1 - n0) / len;
      const ny = (e1 - e0) / len;
      out.push({ e: e + nx * off, n: n + ny * off });
    }
  }
  const last = RIVER_COURSE[RIVER_COURSE.length - 1];
  out.push({ e: last[0], n: last[1] });
  return out;
}

/**
 * The river with its water heights. Water must always flow downhill and sit in the ground: the
 * height along the course is the terrain's, kept falling (a running minimum), a few meters lower.
 */
export function generateRiver(seed = ISLAND.seed): RiverPoint[] {
  const land = createLandscape(seed);
  const path = riverPath(seed);
  let level = Infinity;
  const raw = path.map((p) => {
    level = Math.min(level, land.base(p.e, p.n) - 5);
    return { ...p, h: level };
  });
  // Smooth the profile so it has no steps, keeping it falling.
  const out: RiverPoint[] = raw.map((p, i) => {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(raw.length - 1, i + 6); k++) {
      sum += raw[k].h;
      count++;
    }
    return { e: p.e, n: p.n, h: sum / count };
  });
  for (let i = 1; i < out.length; i++) out[i].h = Math.min(out[i].h, out[i - 1].h);
  // Below sea level the sea takes over: keep the river surface at sea level there.
  for (const p of out) p.h = Math.max(p.h, 0.3);
  return out;
}

/** Closest point of the river to (e, n): its distance and the water height there. */
function nearestOnRiver(river: RiverPoint[], e: number, n: number): { dist: number; h: number; along: number } {
  let best = Infinity;
  let h = 0;
  let along = 0;
  for (let i = 0; i < river.length - 1; i++) {
    const a = river[i];
    const b = river[i + 1];
    const abE = b.e - a.e;
    const abN = b.n - a.n;
    const t = Math.min(Math.max(((e - a.e) * abE + (n - a.n) * abN) / (abE * abE + abN * abN), 0), 1);
    const dE = a.e + abE * t - e;
    const dN = a.n + abN * t - n;
    const dist = dE * dE + dN * dN;
    if (dist < best) {
      best = dist;
      h = lerp(a.h, b.h, t);
      along = i + t;
    }
  }
  // `along` in meters from the source (the points are about 60 m apart).
  return { dist: Math.sqrt(best), h, along: along * RIVER_STEP };
}

/** Half the width of the river channel, m. */
export const RIVER_HALF_WIDTH = 22;

/**
 * The whole heightmap, row by row from the north-west corner (row 0 = north edge, column 0 =
 * west edge), as heights in meters. Takes a few seconds: it is run at build time.
 */
export function generateHeights(seed = ISLAND.seed): { heights: Float32Array; river: RiverPoint[] } {
  const { size, extent } = ISLAND;
  const land = createLandscape(seed);
  const river = generateRiver(seed);
  // River bounding box, to skip the distance search far from it.
  const margin = 2_500;
  const minE = Math.min(...river.map((p) => p.e)) - margin;
  const maxE = Math.max(...river.map((p) => p.e)) + margin;
  const minN = Math.min(...river.map((p) => p.n)) - margin;
  const maxN = Math.max(...river.map((p) => p.n)) + margin;

  const heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    const n = extent / 2 - row * SPACING;
    for (let col = 0; col < size; col++) {
      const e = -extent / 2 + col * SPACING;
      let h = land.base(e, n);
      if (e > minE && e < maxE && n > minN && n < maxN) {
        const r = nearestOnRiver(river, e, n);
        // The valley: banks rising from the water, about 2 km wide, cut into higher ground only.
        // It fades out sideways (so it does not slice the mountain) and near the spring.
        const strength = smoothstep(0, 1_800, r.along) * (1 - smoothstep(1_400, 2_400, r.dist));
        h = lerp(h, Math.min(h, r.h + 1.2 + 110 * (r.dist / 1_900) ** 1.5), strength);
        // The channel itself, a couple of meters below the water.
        if (r.dist < RIVER_HALF_WIDTH * 1.6) h = Math.min(h, r.h - 2.5 * (1 - r.dist / (RIVER_HALF_WIDTH * 1.6)));
      }
      heights[row * size + col] = h;
    }
  }
  return { heights, river };
}

// ---------------------------------------------------------------------------------------------
// The file format

/**
 * Encodes heights for shipping: whole decimeters as 16-bit integers, each stored as the
 * difference from the sample before it (in reading order), so smooth terrain is mostly small
 * numbers that compress very well. The caller gzips the result.
 */
export function encodeHeights(heights: Float32Array): Uint8Array {
  const out = new Int16Array(heights.length);
  let previous = 0;
  for (let i = 0; i < heights.length; i++) {
    const q = Math.round(heights[i] * ISLAND.heightScale);
    out[i] = q - previous; // wraps on overflow, and decoding wraps back
    previous = q;
  }
  return new Uint8Array(out.buffer);
}

/** Inverse of `encodeHeights` (after gunzip). Little-endian, like every browser. */
export function decodeHeights(bytes: Uint8Array): Float32Array {
  const deltas = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const out = new Float32Array(deltas.length);
  let q = 0;
  for (let i = 0; i < deltas.length; i++) {
    q = (q + deltas[i]) << 16 >> 16; // back into 16-bit range
    out[i] = q / ISLAND.heightScale;
  }
  return out;
}
