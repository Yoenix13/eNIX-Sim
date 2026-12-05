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
import { deflateSync, gunzipSync } from 'node:zlib';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'exports', 'unreal');
const islandDir = join(root, 'public', 'worlds', 'enix-island');

/** CRC-32 of a PNG chunk. */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A grayscale PNG (8 or 16 bits per pixel, 16-bit values big-endian as PNG wants). */
function grayPng(size, pixels, bits) {
  const bytesPerPixel = bits / 8;
  const rowBytes = 1 + size * bytesPerPixel;
  const raw = Buffer.alloc(rowBytes * size);
  for (let row = 0; row < size; row++) {
    const o = row * rowBytes; // filter byte 0 (none)
    for (let col = 0; col < size; col++) {
      const v = pixels[row * size + col];
      if (bits === 16) raw.writeUInt16BE(v, o + 1 + col * 2);
      else raw[o + 1 + col] = v;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = bits;
  header[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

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
