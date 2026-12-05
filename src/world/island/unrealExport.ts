import { gridToMap } from './airportLayout';
import { ISLAND, smoothstep } from './generateIsland';
import type { IslandTerrain } from './IslandTerrain';
import { ISLAND_AIRPORTS } from './islandAirports';
import { forestAt, splatAt } from './landcover';

/**
 * eNIX Island for Unreal Engine: the same ground, ground cover and airports as the browser's
 * Virtual world, in the shapes Unreal's Landscape importer takes. Renderer-free and Node-free
 * (the PNG files are written by `scripts/export-unreal.mjs`).
 *
 * Unreal's axes: X forward, Y right, Z up, in centimeters. Seen from above in its editor X runs
 * to the right and Y down, so here X = east, Y = south, Z = height above sea level:
 * X = e × 100, Y = −n × 100, Z = h × 100. Image row 0 is the north edge (smallest Y).
 *
 * A Landscape stores heights as 16-bit values: Z (cm) = actor Z + (value − 32768) × zScale / 128,
 * where zScale is the actor's Z scale (100 = ±256 m). The island runs from about −145 m (the sea
 * floor) to 1,500 m (the peak), so Z scale 400 (±1,024 m, 3 cm steps) around 700 m covers it.
 */
export const UNREAL_LANDSCAPE = {
  /** Samples per side: one of Unreal's recommended sizes (16 × 16 components of 2 × 63 quads). */
  size: 2017,
  /** Actor Z scale, percent. */
  zScale: 400,
  /** Height of the middle value (32768), m. */
  centerHeight: 700,
  sectionSize: 63,
  sectionsPerComponent: 2,
  components: 16,
} as const;

/** The ground-cover layers, in order, for the Landscape material's paint layers. */
export const UNREAL_LAYERS = ['Grass', 'Rock', 'Sand', 'Farm', 'Forest'] as const;
export type UnrealLayer = (typeof UNREAL_LAYERS)[number];

/** Distance between Landscape samples, m (also the actor's X and Y scale in cm / 100). */
export const unrealSpacing = (size: number = UNREAL_LANDSCAPE.size): number => ISLAND.extent / (size - 1);

/** Map position of sample (col, row): column east from the west edge, row south from the north edge. */
function samplePosition(col: number, row: number, size: number): { e: number; n: number } {
  const s = unrealSpacing(size);
  return { e: -ISLAND.extent / 2 + col * s, n: ISLAND.extent / 2 - row * s };
}

/** A height in meters as a Landscape value (clamped to 0…65535). */
export function heightToUnreal(h: number): number {
  const { zScale, centerHeight } = UNREAL_LANDSCAPE;
  const v = Math.round(32768 + ((h - centerHeight) * 100 * 128) / zScale);
  return Math.min(65535, Math.max(0, v));
}

/** A Landscape value back to meters (the inverse of `heightToUnreal`). */
export function unrealToHeight(v: number): number {
  const { zScale, centerHeight } = UNREAL_LANDSCAPE;
  return centerHeight + ((v - 32768) * zScale) / 128 / 100;
}

/** The heightmap, row by row from the north-west corner, on the same triangles as the physics. */
export function unrealHeightmap(terrain: IslandTerrain, size: number = UNREAL_LANDSCAPE.size): Uint16Array {
  const out = new Uint16Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { e, n } = samplePosition(col, row, size);
      out[row * size + col] = heightToUnreal(terrain.heightAt(e, n));
    }
  }
  return out;
}

/**
 * One 8-bit weight map per layer (`UNREAL_LAYERS`), the weights adding up to 255 at every sample:
 * `splatAt`'s grass, rock, sand and farm, with the woods taking over grass and farmland where
 * `forestAt` says so, exactly as the browser's terrain shader paints its canopy.
 */
export function unrealWeightmaps(terrain: IslandTerrain, size: number = UNREAL_LANDSCAPE.size): Record<UnrealLayer, Uint8Array> {
  const maps = Object.fromEntries(UNREAL_LAYERS.map((l) => [l, new Uint8Array(size * size)])) as Record<UnrealLayer, Uint8Array>;
  const d = unrealSpacing(size) / 2;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { e, n } = samplePosition(col, row, size);
      const h = terrain.heightAt(e, n);
      const sE = (terrain.heightAt(e + d, n) - terrain.heightAt(e - d, n)) / (2 * d);
      const sN = (terrain.heightAt(e, n + d) - terrain.heightAt(e, n - d)) / (2 * d);
      const slope = 1 - 1 / Math.sqrt(sE * sE + 1 + sN * sN);
      const [grass, rock, sand, farm] = splatAt(h, slope, e, n);
      const wood = smoothstep(0.05, 0.6, forestAt(h, slope, e, n));
      const weights = [grass * (1 - wood), rock, sand, farm * (1 - wood), (grass + farm) * wood];
      // Round to bytes, then give any rounding left-over to the largest layer so the sum is 255.
      const bytes = weights.map((w) => Math.round(w * 255));
      const sum = bytes.reduce((a, b) => a + b, 0);
      let largest = 0;
      for (let k = 1; k < bytes.length; k++) if (bytes[k] > bytes[largest]) largest = k;
      bytes[largest] += 255 - sum;
      const i = row * size + col;
      UNREAL_LAYERS.forEach((layer, k) => (maps[layer][i] = bytes[k]));
    }
  }
  return maps;
}

/** A map point (east, north, height in m) in Unreal's centimeters. */
export function toUnreal(e: number, n: number, h: number): [number, number, number] {
  return [Math.round(e * 100), Math.round(-n * 100), Math.round(h * 100)];
}

/**
 * What the Unreal side needs besides the images: the Landscape's import settings and placement,
 * every runway's thresholds and the river's course, in Unreal's centimeters.
 */
export function unrealManifest(river: readonly (readonly [number, number, number])[]) {
  const L = UNREAL_LANDSCAPE;
  const spacingCm = unrealSpacing() * 100;
  return {
    name: 'eNIX Island',
    units: 'centimeters; X east, Y south, Z up (Unreal axes); origin = island origin at sea level',
    landscape: {
      heightmap: 'heightmap.png',
      resolution: [L.size, L.size],
      sectionSize: `${L.sectionSize}x${L.sectionSize} quads`,
      sectionsPerComponent: `${L.sectionsPerComponent}x${L.sectionsPerComponent}`,
      components: [L.components, L.components],
      location: [Math.round((-ISLAND.extent / 2) * 100), Math.round((-ISLAND.extent / 2) * 100), L.centerHeight * 100],
      scale: [Number(spacingCm.toFixed(4)), Number(spacingCm.toFixed(4)), L.zScale],
      layers: UNREAL_LAYERS.map((name) => ({ name, weightmap: `layer-${name.toLowerCase()}.png` })),
    },
    sea: { z: 0 },
    airports: ISLAND_AIRPORTS.map((file) => ({
      icao: file.icao,
      name: file.name,
      elevationFt: file.elevationFt,
      runways: file.runways.map((rw) => ({
        ends: rw.ends,
        widthM: rw.widthM,
        surface: rw.surface ?? 'paved',
        thresholds: rw.thresholds.map((t, i) => {
          const p = gridToMap(file, t);
          const ft = rw.thresholdElevationsFt?.[i] ?? file.elevationFt;
          return toUnreal(p.e, p.n, ft * 0.3048);
        }),
      })),
    })),
    river: river.map(([e, n, h]) => toUnreal(e, n, h)),
  };
}
