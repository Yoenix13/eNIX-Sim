/**
 * Where a flight starts in each world: the Virtual world at eNIX International (ENXI), the Real
 * world at Casablanca Mohammed V (GMMN). `?spawn=` in the address picks a runway (`27`, `rwy09`)
 * or a parking stand (`stand3`) at that airport. Pure, so it can be tested.
 */
import { GMMN, lineUpPosition, type Airport, type SpawnPoint } from './airports';
import type { WorldKind } from './graphicsSettings';
import { standPosition } from './island/airportLayout';
import { ENXI } from './island/enxi';

export interface StartPosition {
  airport: Airport;
  spawn: SpawnPoint;
}

/** The airport of each world, and the runway a flight starts on when the address names none. */
const HOME: Record<WorldKind, { airport: Airport; runway: string }> = {
  virtual: { airport: ENXI, runway: '27' },
  real: { airport: GMMN, runway: '35R' },
};

/**
 * The spawn point a `?spawn=` value names at an airport, or null when it names nothing there.
 * Runways: `27`, `rwy27`, `RWY 35R`. Stands: `stand3`, `stand-3`, `s3`, `gate 3`.
 */
export function spawnFromParam(airport: Airport, value: string): SpawnPoint | null {
  const text = value.trim().toUpperCase().replace(/[\s_-]+/g, '');
  const stand = /^(?:STAND|GATE|S)(\w+)$/.exec(text);
  if (stand && airport.stands?.[stand[1]]) return standPosition(airport, stand[1]);
  const runway = text.replace(/^RWY/, '');
  if (airport.runways[runway]) return lineUpPosition(airport, runway);
  return null;
}

/** The airport and spawn point for a world, from the address's `?spawn=` if it names a valid one. */
export function startPosition(world: WorldKind, search: string): StartPosition {
  const home = HOME[world];
  const asked = new URLSearchParams(search).get('spawn');
  const spawn = (asked && spawnFromParam(home.airport, asked)) || lineUpPosition(home.airport, home.runway);
  return { airport: home.airport, spawn };
}
