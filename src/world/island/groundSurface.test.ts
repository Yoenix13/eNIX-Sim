import { describe, expect, it } from 'vitest';
import { buildAirportGeometry } from './airportGeometry';
import { gridToMap } from './airportLayout';
import { ENXI_FILE } from './enxi';
import { SurfaceMap } from './groundSurface';
import { ENXH_FILE, ISLAND_AIRPORTS } from './islandAirports';

const map = new SurfaceMap(ISLAND_AIRPORTS.map(buildAirportGeometry));
const at = (file: typeof ENXI_FILE, x: number, y: number) => {
  const m = gridToMap(file, [x, y]);
  return map.surfaceAt(m.e, m.n);
};

describe('ground surface', () => {
  it('is paved on the runways, taxiways and apron of ENXI, up to their edges', () => {
    expect(at(ENXI_FILE, 0, 0)).toBe('paved');
    expect(at(ENXI_FILE, -1400, 22)).toBe('paved');
    expect(at(ENXI_FILE, 0, 300)).toBe('paved'); // the apron
    // Past the shoulder (22.5 + 7.5 m): grass.
    expect(at(ENXI_FILE, 0, -31)).toBe('grass');
  });

  it('is grass on the hills strip and everywhere off the airports', () => {
    expect(at(ENXH_FILE, 0, 0)).toBe('grass');
    expect(map.surfaceAt(20_000, -15_000)).toBe('grass');
  });
});
