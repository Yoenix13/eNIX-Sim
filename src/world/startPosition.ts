/**
 * Where a flight starts in each world: the Virtual world at one of eNIX Island's airports (eNIX
 * International, ENXI, unless `?airport=` names another), the Real world at Casablanca Mohammed V
 * (GMMN). `?spawn=` picks a runway (`27`, `rwy09`) or a parking stand (`stand3`) at that airport.
 * Pure, so it can be tested.
 */
import { finalPosition, GMMN, lineUpPosition, overheadPosition, type Airport, type SpawnPoint } from './airports';
import type { WorldKind } from './graphicsSettings';
import { standPosition } from './island/airportLayout';
import { ISLAND_AIRPORT_LIST } from './island/islandAirports';

export interface StartPosition {
  airport: Airport;
  spawn: SpawnPoint;
}

/** The airports a flight can start from in each world, the default one first. */
export const START_AIRPORTS: Record<WorldKind, readonly Airport[]> = {
  virtual: ISLAND_AIRPORT_LIST,
  real: [GMMN],
};

/**
 * The runway a flight starts on when the address names none: into the island's westerly wind,
 * and at the altiport downhill (it lands uphill on 08 and takes off down 26).
 */
const DEFAULT_RUNWAY: Record<string, string> = { ENXI: '27', ENXH: '28', ENXM: '26', GMMN: '35R' };

/**
 * The spawn point a `?spawn=` value names at an airport, or null when it names nothing there.
 * Runways: `27`, `rwy27`, `RWY 35R`. Stands: `stand3`, `stand-3`, `s3`, `gate 3`.
 */
export function spawnFromParam(airport: Airport, value: string): SpawnPoint | null {
  const text = value.trim().toUpperCase().replace(/[\s_-]+/g, '');
  const stand = /^(?:STAND|GATE|S)(\w+)$/.exec(text);
  if (stand && airport.stands?.[stand[1]]) return standPosition(airport, stand[1]);
  const final = /^FINAL(\w+)$/.exec(text);
  if (final && airport.runways[final[1]]) return finalPosition(airport, final[1]);
  if (text === 'OVERHEAD' || text === 'AIR') return overheadPosition(airport, DEFAULT_RUNWAY[airport.icao] ?? Object.keys(airport.runways)[0]);
  const runway = text.replace(/^RWY/, '');
  if (airport.runways[runway]) return lineUpPosition(airport, runway);
  return null;
}

/** The airport and spawn point for a world, from the address's `?airport=` and `?spawn=` when valid. */
export function startPosition(world: WorldKind, search: string): StartPosition {
  const params = new URLSearchParams(search);
  const airports = START_AIRPORTS[world];
  const wanted = params.get('airport')?.trim().toUpperCase();
  const airport = airports.find((a) => a.icao === wanted) ?? airports[0];
  const asked = params.get('spawn');
  const runway = DEFAULT_RUNWAY[airport.icao] ?? Object.keys(airport.runways)[0];
  const spawn = (asked && spawnFromParam(airport, asked)) || lineUpPosition(airport, runway);
  return { airport, spawn };
}

/** The address that starts a flight at `airport` on a runway end or at a stand (`27`, `stand3`). */
export function startUrl(href: string, airport: string, spawn: string): string {
  const url = new URL(href);
  url.searchParams.set('airport', airport);
  url.searchParams.set('spawn', spawn);
  return url.toString();
}
