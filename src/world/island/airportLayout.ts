/**
 * Airports of the virtual world, described in JSON (see `airports/enxi.json`).
 *
 * An airport file is drawn on its own "airport grid", the way airport planners work: a local
 * x/y in meters with x along `grid.headingDeg` (true) and y 90° to the LEFT of it, placed at
 * (`originE`, `originN`) on the island map (meters east/north of the island's origin). So a
 * runway along the grid is simply y = 0, a parallel taxiway is y = 180, and so on.
 *
 * This module turns a file into map coordinates and into the app's `Airport` (latitude and
 * longitude, for the simulator and the tower camera). Pure: no Babylon.js, no DOM, tested.
 */
import type { Airport, Runway, SpawnPoint } from '../airports';
import { ISLAND } from './generateIsland';

export type GridPoint = [number, number];

/**
 * Taxiway sign styles (ICAO): mandatory = white on red (a runway ahead: do not pass without a
 * clearance), location = yellow on black (where you are), direction = black on yellow (where a
 * turn leads).
 */
export type SignKind = 'mandatory' | 'location' | 'direction';

export type BuildingKind = 'terminal' | 'hangar' | 'fuel' | 'tanks' | 'clubhouse';

/** What a runway, taxiway or apron is made of. Missing: paved. */
export type Surface = 'paved' | 'grass';

export interface AirportFile {
  icao: string;
  name: string;
  elevationFt: number;
  /** Magnetic variation, degrees, east positive. Runways are named for their MAGNETIC heading. */
  magneticVariationDeg: number;
  /** False for an unlit airfield (day only): no runway, taxiway or apron lights. Missing: lit. */
  lit?: boolean;
  grid: { originE: number; originN: number; headingDeg: number };
  runways: {
    /** The two designations, in the order of `thresholds`. */
    ends: [string, string];
    thresholds: [GridPoint, GridPoint];
    widthM: number;
    /** Paved shoulder on each side, m (0 = none). */
    shoulderM: number;
    /** Precision runways get touchdown zone markings and the wider centerline. */
    approach: 'precision' | 'non-precision' | 'visual';
    /** Grass runways get no paint: white markers along the edges and across the ends instead. */
    surface?: Surface;
    /** Elevation of each threshold, feet, on a sloped runway. Missing: the airport's elevation. */
    thresholdElevationsFt?: [number, number];
  }[];
  taxiways: {
    name: string;
    /** Paved width, m. 0 = a painted line on an apron only (no pavement of its own). */
    widthM: number;
    /** Radius of the painted centerline curves and of the pavement fillets at junctions, m. */
    turnRadiusM: number;
    /** Node ids, in order. */
    path: string[];
    surface?: Surface;
  }[];
  /**
   * Taxiway nodes. `runway` marks a node on a runway's centerline (where a taxiway joins it);
   * `hold` marks a runway holding position (painted across the taxiway) for that runway.
   */
  nodes: Record<string, { x: number; y: number; runway?: string; hold?: string }>;
  /**
   * Aprons (concrete, edge-lit), mown grass parking (`surface: 'grass'`) and, with `landside`,
   * car parks (asphalt, unlit).
   */
  aprons: { name: string; polygon: GridPoint[]; landside?: boolean; surface?: Surface }[];
  /** Parking stands: `node` is where the main wheels stop, `headingDeg` (true) the way the nose points. */
  stands: { name: string; node: string; size: 'small' | 'large'; headingDeg: number }[];
  /**
   * Signs beyond the ones made automatically at every holding position: placed on the left of a
   * taxiway, 30 m before `node` for an aircraft coming from node `from`, read left to right.
   */
  signs: { node: string; from: string; panels: [SignKind, string][] }[];
  /** Wind cones, grid points. */
  windsocks: GridPoint[];
  /**
   * Buildings, each on the airport grid with its front (doors, glass, gates) facing grid -y,
   * towards the runway: `x`, `y` are the middle of the front, `width` along x, `depth` back from
   * the front, `height` to the top of the walls or the roof's highest point.
   */
  buildings: { kind: BuildingKind; x: number; y: number; width: number; depth: number; height: number }[];
  /** The control tower: the tower view's eye is in the cab, `heightM` over the ground. */
  /**
   * The tower view's eye: in a control tower's cab, `heightM` over the ground, or with
   * `kind: 'viewpoint'` a spot of an airfield without a tower (a clubhouse terrace), where no
   * tower is built.
   */
  tower: { x: number; y: number; heightM: number; kind?: 'tower' | 'viewpoint' };
}

/** A point on the island map, meters east and north of the island's origin. */
export interface MapPoint {
  e: number;
  n: number;
}

const DEG = Math.PI / 180;
/** The same mean radius as the virtual world's flat frame (`virtual/localFrame.ts`). */
const EARTH_RADIUS = 6_371_000;

/** The airport grid of a file: grid (x, y) → island map (east, north). */
export function gridToMap(file: AirportFile, [x, y]: GridPoint): MapPoint {
  const h = file.grid.headingDeg * DEG;
  const [s, c] = [Math.sin(h), Math.cos(h)];
  // x runs along the heading (east = sin, north = cos); y runs 90° to its left.
  return { e: file.grid.originE + x * s - y * c, n: file.grid.originN + x * c + y * s };
}

/** Island map → latitude/longitude in degrees: the exact inverse of the virtual world's frame. */
export function mapToGeo({ e, n }: MapPoint): { latitude: number; longitude: number } {
  const lat0 = ISLAND.origin.latitude * DEG;
  return {
    latitude: ISLAND.origin.latitude + (n / EARTH_RADIUS) / DEG,
    longitude: ISLAND.origin.longitude + (e / (EARTH_RADIUS * Math.cos(lat0))) / DEG,
  };
}

/** True heading from one map point to another, degrees 0–360. */
export function mapHeadingDeg(a: MapPoint, b: MapPoint): number {
  return ((Math.atan2(b.e - a.e, b.n - a.n) / DEG) % 360 + 360) % 360;
}

/**
 * The designation a runway end should carry: its magnetic heading (true minus an east
 * variation) in tens of degrees, 01–36.
 */
export function designationFor(trueHeadingDeg: number, variationDeg: number): string {
  const magnetic = (((trueHeadingDeg - variationDeg) % 360) + 360) % 360;
  const tens = Math.round(magnetic / 10) || 36;
  return String(tens > 36 ? tens - 36 : tens).padStart(2, '0');
}

/** The file as the app's `Airport` (degrees), with the runways by end and the tower. */
export function toAirport(file: AirportFile): Airport {
  const runways: Record<string, Runway> = {};
  for (const rwy of file.runways) {
    const ends = rwy.thresholds.map((t, i) => ({
      ident: rwy.ends[i],
      ...mapToGeo(gridToMap(file, t)),
      elevationFt: rwy.thresholdElevationsFt?.[i] ?? file.elevationFt,
    }));
    runways[rwy.ends[0]] = { from: ends[0], to: ends[1], widthM: rwy.widthM };
    runways[rwy.ends[1]] = { from: ends[1], to: ends[0], widthM: rwy.widthM };
  }
  const stands: NonNullable<Airport['stands']> = {};
  for (const stand of file.stands) {
    const node = file.nodes[stand.node];
    if (!node) throw new Error(`${file.icao}: stand ${stand.name} uses unknown node ${stand.node}`);
    stands[stand.name] = { ...mapToGeo(gridToMap(file, [node.x, node.y])), headingDeg: stand.headingDeg };
  }
  return {
    icao: file.icao,
    name: file.name,
    elevationFt: file.elevationFt,
    runways,
    stands,
    tower: { ...mapToGeo(gridToMap(file, [file.tower.x, file.tower.y])), heightAboveGround: file.tower.heightM, kind: file.tower.kind ?? 'tower' },
  };
}

/** Parking at a stand: main wheels on the stand's stop point, nose the stand's way. */
export function standPosition(airport: Airport, name: string): SpawnPoint {
  const stand = airport.stands?.[name];
  if (!stand) throw new Error(`Unknown stand ${name} at ${airport.icao}`);
  return {
    latitude: stand.latitude * DEG,
    longitude: stand.longitude * DEG,
    heading: stand.headingDeg * DEG,
    elevationMsl: airport.elevationFt * 0.3048,
    label: `${airport.icao} STAND ${name}`,
    parked: true,
  };
}
