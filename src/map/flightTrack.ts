import type { AircraftState, FlightPhase } from '../physics/types';

/**
 * The flight track recorder: where the aircraft has been, for the map and for export (GPX for
 * Google Earth, Strava-like apps and most flight logbooks; KML for Google Earth in 3D; CSV for a
 * spreadsheet). Renderer-free and UI-free: the simulator feeds it every frame, it keeps a point
 * only when something changed, so a long flight stays small.
 */

const DEG = Math.PI / 180;
const EARTH_RADIUS = 6_371_000;

export interface TrackPoint {
  /** Seconds of flight time since the recording began (paused time does not count). */
  t: number;
  /** Degrees. */
  latitude: number;
  longitude: number;
  /** Meters above sea level. */
  altitude: number;
  /** m/s. */
  groundSpeed: number;
  /** Radians, true. */
  heading: number;
  phase: FlightPhase;
}

export interface TrackEvent {
  kind: 'takeoff' | 'landing';
  t: number;
  latitude: number;
  longitude: number;
  /** For a landing: the sink rate at touchdown, m/s. */
  touchdownRate?: number;
}

/** Keep a point at least this often (s), and at most this often unless the phase changes. */
const MAX_INTERVAL = 10;
const MIN_INTERVAL = 1;
/** Or when the aircraft has moved this far (m), turned this much (rad) or changed height (m). */
const MIN_DISTANCE = 150;
const MIN_TURN = 5 * DEG;
const MIN_CLIMB = 15;
/** At most this many points: past it, every other older point is dropped (hours of flight fit). */
export const MAX_TRACK_POINTS = 20_000;

/** Great-circle distance between two points in degrees, m. */
export function distanceBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dp = p2 - p1;
  const dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)));
}

function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

export class FlightTrack {
  private readonly list: TrackPoint[] = [];
  private readonly eventList: TrackEvent[] = [];
  private distance = 0;
  private maxAltitude = -Infinity;
  private lastPhase: FlightPhase | null = null;
  private lastTouchdown: number | null = null;
  /** Grows with every change, so a view knows when to redraw. */
  version = 0;

  get points(): readonly TrackPoint[] {
    return this.list;
  }

  get events(): readonly TrackEvent[] {
    return this.eventList;
  }

  /** Flight time recorded, s. */
  get duration(): number {
    return this.list.length ? this.list[this.list.length - 1].t - this.list[0].t : 0;
  }

  /** Distance flown or rolled, m (summed between kept points, so turns are slightly cut). */
  get distanceFlown(): number {
    return this.distance;
  }

  /** Highest altitude reached, m above sea level (null before the first point). */
  get highest(): number | null {
    return this.list.length ? this.maxAltitude : null;
  }

  clear(): void {
    this.list.length = 0;
    this.eventList.length = 0;
    this.distance = 0;
    this.maxAltitude = -Infinity;
    this.lastPhase = null;
    this.lastTouchdown = null;
    this.version++;
  }

  /** Called every frame with the flight time `t` (s): keeps the state when it says something new. */
  record(state: AircraftState, t: number): void {
    const point: TrackPoint = {
      t,
      latitude: state.latitude / DEG,
      longitude: state.longitude / DEG,
      altitude: state.altitudeMsl,
      groundSpeed: state.groundSpeed,
      heading: state.heading,
      phase: state.phase,
    };
    this.detectEvents(state, point);
    const last = this.list[this.list.length - 1];
    if (last) {
      const dt = t - last.t;
      if (dt < 0) return;
      const phaseChanged = point.phase !== last.phase;
      if (!phaseChanged && dt < MIN_INTERVAL) return;
      const moved = distanceBetween(last.latitude, last.longitude, point.latitude, point.longitude);
      // Standing still on the ground: nothing to draw, nothing to keep.
      if (!phaseChanged && moved < 1 && point.phase !== 'air') return;
      const changed = phaseChanged || moved >= MIN_DISTANCE || angleDiff(point.heading, last.heading) >= MIN_TURN || Math.abs(point.altitude - last.altitude) >= MIN_CLIMB;
      if (!changed && dt < MAX_INTERVAL) return;
      this.distance += moved;
    }
    this.list.push(point);
    this.maxAltitude = Math.max(this.maxAltitude, point.altitude);
    if (this.list.length > MAX_TRACK_POINTS) this.thin();
    this.version++;
  }

  /** Takeoffs and landings, from the flight phase and the touchdown the flight model reports. */
  private detectEvents(state: AircraftState, point: TrackPoint): void {
    if (this.lastPhase === 'ground' && point.phase === 'air') {
      this.eventList.push({ kind: 'takeoff', t: point.t, latitude: point.latitude, longitude: point.longitude });
      this.version++;
    }
    // A new touchdown rate means the wheels just met the ground (bounces count as landings too).
    if (this.lastPhase !== null && state.lastTouchdownRate !== null && state.lastTouchdownRate !== this.lastTouchdown && point.phase !== 'air') {
      this.eventList.push({ kind: 'landing', t: point.t, latitude: point.latitude, longitude: point.longitude, touchdownRate: state.lastTouchdownRate });
      this.version++;
    }
    this.lastTouchdown = state.lastTouchdownRate;
    this.lastPhase = point.phase;
  }

  /** Drops every other point of the older half, keeping the start, the recent track and phase changes. */
  private thin(): void {
    const half = Math.floor(this.list.length / 2);
    const kept: TrackPoint[] = [];
    for (let i = 0; i < half; i++) {
      const p = this.list[i];
      const phaseEdge = i > 0 && this.list[i - 1].phase !== p.phase;
      if (i === 0 || i % 2 === 0 || phaseEdge) kept.push(p);
    }
    this.list.splice(0, half, ...kept);
  }
}

const iso = (start: Date, t: number) => new Date(start.getTime() + t * 1000).toISOString();
const escapeXml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] ?? c);

/** The track as GPX 1.1 (one track segment; times from `start`, the moment the flight began). */
export function trackToGpx(track: FlightTrack, name: string, start: Date): string {
  const pts = track.points
    .map((p) => `      <trkpt lat="${p.latitude.toFixed(7)}" lon="${p.longitude.toFixed(7)}"><ele>${p.altitude.toFixed(1)}</ele><time>${iso(start, p.t)}</time></trkpt>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="eNIX Sim by YOENIX Labs" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${escapeXml(name)}</name><time>${start.toISOString()}</time></metadata>
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

/** The track as KML: a 3D line at its real altitudes, plus pins for takeoffs and landings. */
export function trackToKml(track: FlightTrack, name: string): string {
  const coords = track.points.map((p) => `${p.longitude.toFixed(7)},${p.latitude.toFixed(7)},${p.altitude.toFixed(1)}`).join(' ');
  const pins = track.events
    .map((e) => {
      const what = e.kind === 'takeoff' ? 'Takeoff' : `Landing (${Math.round((e.touchdownRate ?? 0) * 196.85)} fpm)`;
      return `    <Placemark><name>${what}</name><Point><coordinates>${e.longitude.toFixed(7)},${e.latitude.toFixed(7)},0</coordinates></Point></Placemark>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(name)}</name>
    <Style id="track"><LineStyle><color>ffe6c200</color><width>3</width></LineStyle></Style>
    <Placemark>
      <name>${escapeXml(name)}</name>
      <styleUrl>#track</styleUrl>
      <LineString><altitudeMode>absolute</altitudeMode><coordinates>${coords}</coordinates></LineString>
    </Placemark>
${pins}
  </Document>
</kml>
`;
}

/** The track as CSV: one row per point, in pilots' units. */
export function trackToCsv(track: FlightTrack): string {
  const rows = track.points.map((p) =>
    [p.t.toFixed(1), p.latitude.toFixed(7), p.longitude.toFixed(7), Math.round(p.altitude / 0.3048), Math.round(p.groundSpeed / 0.514444), Math.round(((p.heading / DEG) % 360 + 360) % 360), p.phase].join(','),
  );
  return ['time_s,latitude,longitude,altitude_ft,groundspeed_kt,heading_deg,phase', ...rows].join('\n') + '\n';
}
