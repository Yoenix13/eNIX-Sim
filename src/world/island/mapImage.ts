import { ISLAND, smoothstep } from './generateIsland';
import type { IslandTerrain } from './IslandTerrain';
import { forestAt, splatAt } from './landcover';

/**
 * eNIX Island as a picture for the moving map: a VFR-chart-like relief map, renderer-free.
 * Sea in blues that deepen offshore, land tinted by height (lowland green, hills tan, the mountain
 * brown, bare rock grey), woods darker green, farmland paler, beaches sand-coloured, all lit by a
 * hillshade from the north-west (the cartographers' convention) so the relief reads at a glance.
 *
 * Row 0 is the north edge, column 0 the west edge; each pixel covers `ISLAND.extent / size` m.
 * Rivers, runways and labels are drawn on top by the map itself (as vectors, sharp at any zoom).
 */

type RGB = [number, number, number];

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Land colour by height (before ground cover and shading). */
function landTint(h: number): RGB {
  const stops: [number, RGB][] = [
    [0, [126, 168, 104]],
    [150, [150, 178, 112]],
    [400, [190, 184, 128]],
    [750, [176, 146, 104]],
    [1_100, [150, 122, 98]],
    [1_500, [214, 208, 200]],
  ];
  for (let i = 1; i < stops.length; i++) {
    if (h <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], (h - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  }
  return stops[stops.length - 1][1];
}

const SHALLOW: RGB = [84, 150, 192];
const DEEP: RGB = [30, 70, 116];
const FOREST: RGB = [70, 110, 66];
const FARM: RGB = [196, 202, 132];
const ROCK: RGB = [150, 146, 140];
const SAND: RGB = [226, 212, 160];

/** RGBA pixels of the island map, `size` × `size`. */
export function islandMapPixels(terrain: IslandTerrain, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const cell = ISLAND.extent / size;
  // Light from the north-west, 45° up: (east, north, up) components.
  const light = [-0.5, 0.5, Math.SQRT1_2];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const e = -ISLAND.extent / 2 + (col + 0.5) * cell;
      const n = ISLAND.extent / 2 - (row + 0.5) * cell;
      const h = terrain.heightAt(e, n);
      let c: RGB;
      if (h <= 0) {
        c = mix(SHALLOW, DEEP, Math.sqrt(smoothstep(0, 90, -h)));
      } else {
        const d = cell / 2;
        const sE = (terrain.heightAt(e + d, n) - terrain.heightAt(e - d, n)) / (2 * d);
        const sN = (terrain.heightAt(e, n + d) - terrain.heightAt(e, n - d)) / (2 * d);
        const len = Math.sqrt(sE * sE + sN * sN + 1);
        const slope = 1 - 1 / len;
        const [, rock, sand, farm] = splatAt(h, slope, e, n);
        const forest = smoothstep(0.05, 0.6, forestAt(h, slope, e, n));
        c = landTint(h);
        c = mix(c, FARM, farm * 0.55);
        c = mix(c, FOREST, forest * 0.75);
        c = mix(c, ROCK, rock * 0.7);
        c = mix(c, SAND, sand);
        // Hillshade, exaggerated 3× so gentle hills still show; flat ground keeps its colour.
        const nx = (-sE * 3) / len;
        const ny = (-sN * 3) / len;
        const nz = 1 / len;
        const nl = Math.hypot(nx, ny, nz);
        const lit = (nx * light[0] + ny * light[1] + nz * light[2]) / nl;
        const shade = 0.55 + 0.45 * (lit / light[2]);
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
      }
      const i = (row * size + col) * 4;
      out[i] = c[0];
      out[i + 1] = c[1];
      out[i + 2] = c[2];
      out[i + 3] = 255;
    }
  }
  return out;
}
