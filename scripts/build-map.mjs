/**
 * Renders eNIX Island's moving-map picture into public/worlds/enix-island/map.png (committed): a
 * shaded relief map, 1024 × 1024, north up, 58.6 m per pixel. Run with `npm run map:build` after
 * the island or its ground cover changes. The painting is src/world/island/mapImage.ts (tested);
 * Vite's loader runs it here, since Node alone cannot load the island's TypeScript modules.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'vite';
import { rgbPng } from './png.mjs';

export const MAP_SIZE = 1024;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const islandDir = join(root, 'public', 'worlds', 'enix-island');
const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { IslandTerrain } = await vite.ssrLoadModule('/src/world/island/IslandTerrain.ts');
  const { islandMapPixels } = await vite.ssrLoadModule('/src/world/island/mapImage.ts');
  const terrain = IslandTerrain.fromBytes(gunzipSync(readFileSync(join(islandDir, 'heights.bin.gz'))));
  const png = rgbPng(MAP_SIZE, islandMapPixels(terrain, MAP_SIZE));
  writeFileSync(join(islandDir, 'map.png'), png);
  console.log(`map.png ${MAP_SIZE} × ${MAP_SIZE}, ${(png.length / 1024).toFixed(0)} KB`);
} finally {
  await vite.close();
}
