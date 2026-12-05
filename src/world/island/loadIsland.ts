import { IslandTerrain } from './IslandTerrain';

export interface IslandData {
  terrain: IslandTerrain;
  /** River course: [east m, north m, water height m] from the spring to the sea. */
  river: [number, number, number][];
}

/** First two bytes of every gzip file. */
const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/**
 * Downloads eNIX Island's heightmap (about 2 MB) and river. Works offline in the desktop app
 * (the files ship with it). Some servers already un-gzip the file on the way (Content-Encoding),
 * so it is only decompressed here when it still starts like a gzip file.
 */
export async function loadIsland(baseUrl: string): Promise<IslandData> {
  const [heights, meta] = await Promise.all([
    fetch(`${baseUrl}heights.bin.gz`).then((r) => {
      if (!r.ok) throw new Error(`eNIX Island heightmap: HTTP ${r.status}`);
      return r.arrayBuffer();
    }),
    fetch(`${baseUrl}island.json`).then((r) => {
      if (!r.ok) throw new Error(`eNIX Island data: HTTP ${r.status}`);
      return r.json() as Promise<{ river: [number, number, number][] }>;
    }),
  ]);
  let bytes = new Uint8Array(heights);
  if (isGzip(bytes)) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return { terrain: IslandTerrain.fromBytes(bytes), river: meta.river };
}
