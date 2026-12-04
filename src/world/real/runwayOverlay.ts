import { Cartesian3, Color, PolygonHierarchy, type Viewer } from 'cesium';
import type { Airport } from '../airports';

const DEG = Math.PI / 180;

/**
 * Draws the airport's runways as flat grey strips with a white centerline.
 * Only used without a Cesium ion token: with satellite imagery the real runways are visible.
 */
export function drawRunways(viewer: Viewer, airport: Airport): void {
  const seen = new Set<string>();
  for (const rwy of Object.values(airport.runways)) {
    const key = [rwy.from.ident, rwy.to.ident].sort().join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    viewer.entities.add({
      name: `RWY ${key}`,
      polygon: { hierarchy: strip(rwy.from, rwy.to, rwy.widthM), material: Color.fromCssColorString('#3a3f46') },
    });
    viewer.entities.add({
      polygon: { hierarchy: strip(rwy.from, rwy.to, 1), material: Color.WHITE.withAlpha(0.85) },
    });
  }
}

function strip(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }, width: number) {
  const mPerDegLat = 111_320;
  const mPerDegLon = 111_320 * Math.cos(a.latitude * DEG);
  const dx = (b.longitude - a.longitude) * mPerDegLon;
  const dy = (b.latitude - a.latitude) * mPerDegLat;
  const len = Math.hypot(dx, dy);
  // Unit vector across the runway, in degrees per meter.
  const ox = ((-dy / len) * width) / 2 / mPerDegLon;
  const oy = ((dx / len) * width) / 2 / mPerDegLat;
  return new PolygonHierarchy(
    Cartesian3.fromDegreesArray([
      a.longitude + ox, a.latitude + oy,
      b.longitude + ox, b.latitude + oy,
      b.longitude - ox, b.latitude - oy,
      a.longitude - ox, a.latitude - oy,
    ]),
  );
}
