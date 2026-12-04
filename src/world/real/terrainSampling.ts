import { Cartographic, sampleTerrainMostDetailed, type TerrainProvider } from 'cesium';

/**
 * Ground heights (meters above the ellipsoid) at the given points, at the best detail the
 * terrain has. The smooth globe used without a token has no terrain data: height 0 everywhere.
 */
export async function sampleGroundHeights(provider: TerrainProvider, points: Cartographic[]): Promise<number[]> {
  if (!provider.availability) return points.map(() => 0);
  const sampled = await sampleTerrainMostDetailed(provider, points.map((p) => Cartographic.clone(p)));
  return sampled.map((p) => p.height ?? 0);
}
