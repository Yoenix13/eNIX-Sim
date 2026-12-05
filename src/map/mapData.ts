import type { Airport } from '../world/airports';
import type { WorldKind } from '../world/graphicsSettings';
import { ISLAND } from '../world/island/generateIsland';
import { MapProjection, type MapPoint } from './projection';

/** What a world's map shows besides the aircraft and its track. */
export interface MapData {
  projection: MapProjection;
  airports: MapAirport[];
  /** A picture under everything (eNIX Island's relief map), covering `extent` m square centered on the origin. */
  background: { url: string; extent: number } | null;
  /** Where the map opens when nothing else says: the start airport. */
  home: MapPoint;
}

export interface MapAirport {
  icao: string;
  name: string;
  elevationFt: number;
  /** Middle of the airport (the mean of its runway ends), map meters. */
  center: MapPoint;
  /** Runway ends `a` and `b` with the designation painted at each (`identA` at `a`). */
  runways: { a: MapPoint; b: MapPoint; identA: string; identB: string; widthM: number }[];
}

/**
 * The map of a world: eNIX Island on its own relief picture, in the island's own map meters; the
 * Real world as a local chart around the start airport (no picture yet: a grid).
 */
export function mapDataFor(world: WorldKind, airports: readonly Airport[], start: Airport, islandUrl: string): MapData {
  const projection =
    world === 'virtual'
      ? new MapProjection(ISLAND.origin.latitude, ISLAND.origin.longitude)
      : new MapProjection(start.runways[Object.keys(start.runways)[0]].from.latitude, start.runways[Object.keys(start.runways)[0]].from.longitude);
  const list = airports.map((airport) => mapAirport(airport, projection));
  const home = list.find((a) => a.icao === start.icao)?.center ?? { e: 0, n: 0 };
  return {
    projection,
    airports: list,
    background: world === 'virtual' ? { url: `${islandUrl}map.png`, extent: ISLAND.extent } : null,
    home,
  };
}

/** An airport's runways as map segments, each runway once (the data lists both directions). */
export function mapAirport(airport: Airport, projection: MapProjection): MapAirport {
  const seen = new Set<string>();
  const runways: MapAirport['runways'] = [];
  for (const rw of Object.values(airport.runways)) {
    const key = [rw.from.ident, rw.to.ident].sort().join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    runways.push({
      a: projection.toMap(rw.from.latitude, rw.from.longitude),
      b: projection.toMap(rw.to.latitude, rw.to.longitude),
      identA: rw.from.ident,
      identB: rw.to.ident,
      widthM: rw.widthM,
    });
  }
  const ends = runways.flatMap((r) => [r.a, r.b]);
  const center = ends.length
    ? { e: ends.reduce((s, p) => s + p.e, 0) / ends.length, n: ends.reduce((s, p) => s + p.n, 0) / ends.length }
    : projection.toMap(airport.tower.latitude, airport.tower.longitude);
  return { icao: airport.icao, name: airport.name, elevationFt: airport.elevationFt, center, runways };
}
