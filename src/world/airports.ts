/**
 * Airport data. Phase 1 only needs one runway, so it lives here as plain numbers.
 * Source: OurAirports runway table (public domain).
 */

export interface RunwayEnd {
  ident: string;
  latitude: number; // degrees
  longitude: number; // degrees
  elevationFt: number;
}

export interface Runway {
  /** The end you take off from. */
  from: RunwayEnd;
  /** The far end. */
  to: RunwayEnd;
  widthM: number;
}

export interface Airport {
  icao: string;
  name: string;
  elevationFt: number;
  runways: Record<string, Runway>;
  /** Where the tower camera stands (approximate, east of the runways), degrees and meters above ground. */
  tower: { latitude: number; longitude: number; heightAboveGround: number; kind?: 'tower' | 'viewpoint' };
  /** Parking stands by name: where the main wheels stop (degrees) and the nose's true heading. */
  stands?: Record<string, { latitude: number; longitude: number; headingDeg: number }>;
}

const RWY_17L = { ident: '17L', latitude: 33.383999, longitude: -7.59352, elevationFt: 633 };
const RWY_35R = { ident: '35R', latitude: 33.351799, longitude: -7.582489, elevationFt: 656 };
const RWY_17R = { ident: '17R', latitude: 33.383099, longitude: -7.597430, elevationFt: 636 };
const RWY_35L = { ident: '35L', latitude: 33.350899, longitude: -7.586420, elevationFt: 656 };

export const GMMN: Airport = {
  icao: 'GMMN',
  name: 'Casablanca Mohammed V',
  elevationFt: 656,
  runways: {
    '35R': { from: RWY_35R, to: RWY_17L, widthM: 45 },
    '17L': { from: RWY_17L, to: RWY_35R, widthM: 45 },
    '35L': { from: RWY_35L, to: RWY_17R, widthM: 45 },
    '17R': { from: RWY_17R, to: RWY_35L, widthM: 45 },
  },
  tower: { latitude: 33.3668, longitude: -7.5795, heightAboveGround: 45 },
};

export interface SpawnPoint {
  latitude: number; // radians
  longitude: number; // radians
  heading: number; // radians, true
  /** Elevation of this point above mean sea level, meters (from the airport data). */
  elevationMsl: number;
  label: string;
  /** Parked at a stand, or lined up on a steep runway: the flight starts with the parking brake set. */
  parked?: boolean;
  /**
   * An airborne start: altitude above sea level (m), indicated airspeed (m/s) and the power set.
   * `elevationMsl` then belongs to `groundPoint` (the runway threshold), where the ground is sampled
   * to work out the height of sea level.
   */
  air?: { altitudeMsl: number; airspeed: number; throttle: number };
  groundPoint?: { latitude: number; longitude: number };
}

const KT = 0.514444;
const FT = 0.3048;
const NM = 1852;

/** An airborne start lined up with a runway, `distanceM` before its threshold (negative: past it). */
function airStart(airport: Airport, runwayIdent: string, distanceM: number, heightFt: number, knots: number, throttle: number, label: string): SpawnPoint {
  const rwy = airport.runways[runwayIdent];
  if (!rwy) throw new Error(`Unknown runway ${runwayIdent} at ${airport.icao}`);
  const { from, to } = rwy;
  const heading = bearing(from.latitude, from.longitude, to.latitude, to.longitude);
  const metersPerDegLat = 111_320;
  const metersPerDegLon = 111_320 * Math.cos(from.latitude * DEG);
  const elevationMsl = from.elevationFt * FT;
  return {
    latitude: (from.latitude - (Math.cos(heading) * distanceM) / metersPerDegLat) * DEG,
    longitude: (from.longitude - (Math.sin(heading) * distanceM) / metersPerDegLon) * DEG,
    heading,
    elevationMsl,
    label,
    air: { altitudeMsl: elevationMsl + heightFt * FT, airspeed: knots * KT, throttle },
    groundPoint: { latitude: from.latitude * DEG, longitude: from.longitude * DEG },
  };
}

/**
 * On final for a runway: 3 NM out, 1,000 ft above its threshold (close to the 3° glide path,
 * 955 ft at 3 NM), 80 kt with the power for a gentle descent. Flaps are the pilot's.
 */
export function finalPosition(airport: Airport, runwayIdent: string): SpawnPoint {
  return airStart(airport, runwayIdent, 3 * NM, 1_000, 80, 0.45, `${airport.icao} FINAL ${runwayIdent}`);
}

/** Over the airport at 3,000 ft above it, flying along a runway at cruise power: to try the autopilot. */
export function overheadPosition(airport: Airport, runwayIdent: string): SpawnPoint {
  return airStart(airport, runwayIdent, 0, 3_000, 100, 0.72, `${airport.icao} OVERHEAD`);
}

const DEG = Math.PI / 180;

/** True bearing from one point to another, radians (good enough over a few km). */
export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin((lon2 - lon1) * DEG) * Math.cos(lat2 * DEG);
  const x =
    Math.cos(lat1 * DEG) * Math.sin(lat2 * DEG) -
    Math.sin(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.cos((lon2 - lon1) * DEG);
  return (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI);
}

/**
 * The point on the runway centerline `distanceM` past the threshold, facing down the runway.
 * That is where a pilot lines up for takeoff.
 */
export function lineUpPosition(airport: Airport, runwayIdent: string, distanceM = 40): SpawnPoint {
  const rwy = airport.runways[runwayIdent];
  if (!rwy) throw new Error(`Unknown runway ${runwayIdent} at ${airport.icao}`);
  const { from, to } = rwy;
  const heading = bearing(from.latitude, from.longitude, to.latitude, to.longitude);
  const metersPerDegLat = 111_320;
  const metersPerDegLon = 111_320 * Math.cos(from.latitude * DEG);
  const lat = from.latitude + (Math.cos(heading) * distanceM) / metersPerDegLat;
  const lon = from.longitude + (Math.sin(heading) * distanceM) / metersPerDegLon;
  // On a sloped runway the elevation changes evenly from one threshold to the other.
  const length = Math.hypot((to.latitude - from.latitude) * metersPerDegLat, (to.longitude - from.longitude) * metersPerDegLon);
  const elevationFt = from.elevationFt + ((to.elevationFt - from.elevationFt) * distanceM) / (length || 1);
  return {
    latitude: lat * DEG,
    longitude: lon * DEG,
    heading,
    elevationMsl: elevationFt * 0.3048,
    label: `${airport.icao} RWY ${runwayIdent}`,
    // On a steep runway (the altiport's 10 %) the aircraft would roll away at once: brakes set.
    parked: Math.abs(((to.elevationFt - from.elevationFt) * 0.3048) / (length || 1)) > 0.03 || undefined,
  };
}
