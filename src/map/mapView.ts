import type { MapPoint } from './projection';

/**
 * The maths of a moving map, without the drawing: what part of the world the screen shows, how
 * zooming and dragging change it, a scale bar with round numbers and the colours of the track.
 */

/** Map meters at the middle of the screen, and meters per screen pixel. */
export interface MapView {
  center: MapPoint;
  metersPerPixel: number;
}

/** From a hangar's width to the whole island and its sea. */
export const MIN_METERS_PER_PIXEL = 1.5;
export const MAX_METERS_PER_PIXEL = 400;

const NM = 1852;

export function toScreen(view: MapView, p: MapPoint, width: number, height: number): { x: number; y: number } {
  return {
    x: width / 2 + (p.e - view.center.e) / view.metersPerPixel,
    y: height / 2 - (p.n - view.center.n) / view.metersPerPixel,
  };
}

export function toMapPoint(view: MapView, x: number, y: number, width: number, height: number): MapPoint {
  return {
    e: view.center.e + (x - width / 2) * view.metersPerPixel,
    n: view.center.n - (y - height / 2) * view.metersPerPixel,
  };
}

/** Zooms by `factor` (above 1 = in) keeping the point under the screen spot (x, y) still. */
export function zoomAt(view: MapView, factor: number, x: number, y: number, width: number, height: number): MapView {
  const mpp = Math.min(MAX_METERS_PER_PIXEL, Math.max(MIN_METERS_PER_PIXEL, view.metersPerPixel / factor));
  const under = toMapPoint(view, x, y, width, height);
  return {
    metersPerPixel: mpp,
    center: { e: under.e - (x - width / 2) * mpp, n: under.n + (y - height / 2) * mpp },
  };
}

/** Moves the map with the pointer: dragging right shows what is further west. */
export function pan(view: MapView, dx: number, dy: number): MapView {
  return { ...view, center: { e: view.center.e - dx * view.metersPerPixel, n: view.center.n + dy * view.metersPerPixel } };
}

/** The longest round distance (in nautical miles, or meters when short) that fits in `maxPixels`. */
export function scaleBar(metersPerPixel: number, maxPixels: number): { label: string; pixels: number } {
  const steps: [number, string][] = [
    [100, '100 m'],
    [200, '200 m'],
    [500, '500 m'],
    ...[1, 2, 5, 10, 20, 50].map((nm): [number, string] => [nm * NM, `${nm} NM`]),
  ];
  let best = steps[0];
  for (const s of steps) if (s[0] / metersPerPixel <= maxPixels) best = s;
  return { label: best[1], pixels: best[0] / metersPerPixel };
}

/**
 * Colour of the track by altitude above sea level, like a GPS logger's: low in cyan, through
 * green and yellow to orange, magenta above 9,000 ft. On the ground: grey.
 */
export function altitudeColor(altitudeM: number, onGround: boolean): string {
  if (onGround) return 'rgb(150, 160, 170)';
  const stops: [number, [number, number, number]][] = [
    [0, [70, 220, 235]],
    [2_500, [90, 225, 120]],
    [5_000, [245, 220, 70]],
    [7_500, [250, 150, 60]],
    [10_000, [235, 80, 200]],
  ];
  const ft = altitudeM / 0.3048;
  if (ft <= 0) return `rgb(${stops[0][1].join(', ')})`;
  for (let i = 1; i < stops.length; i++) {
    const [f1, c1] = stops[i];
    const [f0, c0] = stops[i - 1];
    if (ft <= f1) {
      const t = (ft - f0) / (f1 - f0);
      return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * t)).join(', ')})`;
    }
  }
  return `rgb(${stops[stops.length - 1][1].join(', ')})`;
}

/** "45 s", "12 min", "1 h 05 min". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Latitude or longitude as degrees and decimal minutes, the way charts and GPS units show it. */
export function formatCoordinate(deg: number, kind: 'lat' | 'lon'): string {
  const hemi = kind === 'lat' ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  const a = Math.abs(deg);
  let d = Math.floor(a);
  let m = (a - d) * 60;
  if (m >= 59.995) {
    d += 1;
    m = 0;
  }
  return `${hemi} ${String(d).padStart(kind === 'lat' ? 2 : 3, '0')}° ${m.toFixed(2).padStart(5, '0')}′`;
}
