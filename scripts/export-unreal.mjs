/**
 * Exports eNIX Island for Unreal Engine into exports/unreal/ (git-ignored):
 *   heightmap.png        2017 × 2017, 16-bit grayscale: Landscape → Import from File
 *   layer-<name>.png     8-bit weight maps for the Landscape material's paint layers
 *   eNIX-Island.json     import settings (location, scale), runway thresholds and the river, in cm
 * Run with `npm run unreal:export` (about a minute). The logic lives in
 * src/world/island/unrealExport.ts (tested); Vite's loader runs it here, since Node alone cannot
 * load the island's TypeScript modules.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'vite';
import { grayPng } from './png.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'exports', 'unreal');
const islandDir = join(root, 'public', 'worlds', 'enix-island');

const started = Date.now();
const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { IslandTerrain } = await vite.ssrLoadModule('/src/world/island/IslandTerrain.ts');
  const X = await vite.ssrLoadModule('/src/world/island/unrealExport.ts');
  const terrain = IslandTerrain.fromBytes(gunzipSync(readFileSync(join(islandDir, 'heights.bin.gz'))));
  const { river } = JSON.parse(readFileSync(join(islandDir, 'island.json'), 'utf8'));
  const size = X.UNREAL_LANDSCAPE.size;
  mkdirSync(outDir, { recursive: true });

  writeFileSync(join(outDir, 'heightmap.png'), grayPng(size, X.unrealHeightmap(terrain), 16));
  console.log(`heightmap.png      ${size} × ${size}, 16-bit`);
  const maps = X.unrealWeightmaps(terrain);
  for (const layer of X.UNREAL_LAYERS) {
    writeFileSync(join(outDir, `layer-${layer.toLowerCase()}.png`), grayPng(size, maps[layer], 8));
    console.log(`layer-${layer.toLowerCase()}.png`);
  }
  writeFileSync(join(outDir, 'eNIX-Island.json'), JSON.stringify(X.unrealManifest(river), null, 2) + '\n');
  console.log(`eNIX-Island.json\nDone in ${((Date.now() - started) / 1000).toFixed(1)} s → ${outDir}`);
} finally {
  await vite.close();
}
