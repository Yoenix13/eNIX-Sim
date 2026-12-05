/**
 * Builds eNIX Island's heightmap into public/worlds/enix-island/:
 *   heights.bin.gz  2049 × 2049 heights (see encodeHeights in src/world/island/generateIsland.ts)
 *   island.json     size, extent, scale, the river course and the main numbers
 * Run with `npm run island:build` (Node runs this TypeScript file directly).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { encodeHeights, generateHeights, ISLAND, SPACING } from '../src/world/island/generateIsland.ts';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'worlds', 'enix-island');
mkdirSync(outDir, { recursive: true });

const started = Date.now();
const { heights, river } = generateHeights();
let max = -Infinity;
let min = Infinity;
let land = 0;
for (const h of heights) {
  max = Math.max(max, h);
  min = Math.min(min, h);
  if (h > 0) land++;
}
const bin = gzipSync(encodeHeights(heights), { level: 9 });
writeFileSync(join(outDir, 'heights.bin.gz'), bin);
const meta = {
  name: 'eNIX Island',
  format: 'int16 decimeters, delta-coded in row order from the north-west corner, gzip',
  seed: ISLAND.seed,
  size: ISLAND.size,
  extent: ISLAND.extent,
  spacing: SPACING,
  heightScale: ISLAND.heightScale,
  airportElevation: ISLAND.airportElevation,
  minHeight: Math.round(min * 10) / 10,
  maxHeight: Math.round(max * 10) / 10,
  landShare: Math.round((land / heights.length) * 1000) / 1000,
  river: river.filter((_, i) => i % 2 === 0 || i === river.length - 1).map((p) => [Math.round(p.e), Math.round(p.n), Math.round(p.h * 10) / 10]),
};
writeFileSync(join(outDir, 'island.json'), JSON.stringify(meta) + '\n');
console.log(
  `eNIX Island: ${ISLAND.size}² samples, ${(bin.length / 1e6).toFixed(2)} MB, heights ${meta.minHeight}…${meta.maxHeight} m, ` +
    `${(meta.landShare * 100).toFixed(0)} % land, river ${river.length} points, ${((Date.now() - started) / 1000).toFixed(1)} s`,
);
