import { describe, expect, it } from 'vitest';
import type { AircraftState } from '../physics/types';
import { mapToGeo } from '../world/island/airportLayout';
import { ISLAND } from '../world/island/generateIsland';
import { distanceBetween, FlightTrack, MAX_TRACK_POINTS, trackToCsv, trackToGpx, trackToKml } from './flightTrack';
import { altitudeColor, formatCoordinate, formatDuration, pan, scaleBar, toMapPoint, toScreen, zoomAt, type MapView } from './mapView';
import { MapProjection } from './projection';

const DEG = Math.PI / 180;

function state(over: Partial<AircraftState> = {}): AircraftState {
  return {
    latitude: 33.35 * DEG, longitude: -7.58 * DEG, height: 200, altitudeMsl: 200, altitudeAgl: 0, heading: 0, pitch: 0, roll: 0,
    indicatedAirspeed: 0, trueAirspeed: 0, groundSpeed: 0, verticalSpeed: 0, alpha: 0, beta: 0, throttle: 0, flapsDeg: 0,
    flapsNotch: 0, pitchTrim: 0, brakes: 0, engineRpm: 0, phase: 'ground', stallWarning: false, lastTouchdownRate: null,
    surfaces: { aileronLeft: 0, aileronRight: 0, elevator: 0, rudder: 0, flapLeft: 0, flapRight: 0, noseWheel: 0, wheelRotation: 0, propeller: 0 },
    ...over,
  } as AircraftState;
}

describe('map projection', () => {
  it('matches the island\'s own map meters exactly', () => {
    const p = new MapProjection(ISLAND.origin.latitude, ISLAND.origin.longitude);
    for (const [e, n] of [[0, 0], [12_345, -6_789], [-25_000, 20_000]]) {
      const g = mapToGeo({ e, n });
      const back = p.toMap(g.latitude, g.longitude);
      expect(back.e).toBeCloseTo(e, 6);
      expect(back.n).toBeCloseTo(n, 6);
      expect(p.toGeo(back).latitude).toBeCloseTo(g.latitude, 9);
    }
  });

  it('agrees with great-circle distances over the island', () => {
    const p = new MapProjection(33.35, -7.58);
    const a = p.toGeo({ e: -20_000, n: -10_000 });
    const b = p.toGeo({ e: 20_000, n: 15_000 });
    // Within 0.05 % (a flat map of a round Earth).
    expect(Math.abs(distanceBetween(a.latitude, a.longitude, b.latitude, b.longitude) - Math.hypot(40_000, 25_000))).toBeLessThan(25);
  });
});

describe('map view', () => {
  const view: MapView = { center: { e: 1_000, n: 2_000 }, metersPerPixel: 10 };

  it('goes from map to screen and back, north up', () => {
    const s = toScreen(view, { e: 1_100, n: 2_200 }, 800, 600);
    expect(s).toEqual({ x: 410, y: 280 });
    expect(toMapPoint(view, s.x, s.y, 800, 600)).toEqual({ e: 1_100, n: 2_200 });
  });

  it('zooms around the pointer and pans with the drag', () => {
    const z = zoomAt(view, 2, 600, 100, 800, 600);
    expect(z.metersPerPixel).toBe(5);
    const before = toMapPoint(view, 600, 100, 800, 600);
    const after = toMapPoint(z, 600, 100, 800, 600);
    expect(after.e).toBeCloseTo(before.e);
    expect(after.n).toBeCloseTo(before.n);
    expect(zoomAt(view, 1e6, 0, 0, 800, 600).metersPerPixel).toBe(1.5);
    expect(pan(view, 10, 10).center).toEqual({ e: 900, n: 2_100 });
  });

  it('picks round scale bars', () => {
    expect(scaleBar(10, 150)).toEqual({ label: '500 m', pixels: 50 });
    const nm = scaleBar(100, 150);
    expect(nm.label).toBe('5 NM');
    expect(nm.pixels).toBeCloseTo(92.6, 1);
  });

  it('colours the track by altitude, grey on the ground', () => {
    expect(altitudeColor(0, true)).toBe('rgb(150, 160, 170)');
    expect(altitudeColor(0, false)).toBe('rgb(70, 220, 235)');
    expect(altitudeColor(5_000 * 0.3048, false)).toBe('rgb(245, 220, 70)');
    expect(altitudeColor(20_000, false)).toBe('rgb(235, 80, 200)');
  });

  it('formats times and coordinates like a GPS', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(725)).toBe('12 min');
    expect(formatDuration(3_900)).toBe('1 h 05 min');
    expect(formatCoordinate(33.351799, 'lat')).toBe('N 33° 21.11′');
    expect(formatCoordinate(-7.582489, 'lon')).toBe('W 007° 34.95′');
  });
});

describe('flight track', () => {
  /** A flight north at 50 m/s for `seconds`, 60 frames a second. */
  function fly(track: FlightTrack, from: number, seconds: number, over: Partial<AircraftState> = {}): number {
    let t = from;
    for (let i = 0; i < seconds * 60; i++) {
      t += 1 / 60;
      const north = (t * 50) / 6_371_000 / DEG;
      track.record(state({ latitude: (33.35 + north) * DEG, groundSpeed: 50, phase: 'air', altitudeMsl: 600, ...over }), t);
    }
    return t;
  }

  it('keeps few points for a straight line and sums the distance', () => {
    const track = new FlightTrack();
    fly(track, 0, 120);
    // 6 km in 2 min: a point every 150 m at most, so about 40, never one per frame.
    expect(track.points.length).toBeGreaterThan(30);
    expect(track.points.length).toBeLessThan(50);
    const first = track.points[0];
    const last = track.points[track.points.length - 1];
    expect(track.distanceFlown).toBeCloseTo(distanceBetween(first.latitude, first.longitude, last.latitude, last.longitude), 3);
    expect(track.distanceFlown).toBeGreaterThan(5_800);
    expect(track.duration).toBeGreaterThan(115);
    expect(track.highest).toBe(600);
  });

  it('keeps nothing new while parked, and records takeoffs and landings', () => {
    const track = new FlightTrack();
    for (let i = 0; i < 600; i++) track.record(state(), i / 60);
    expect(track.points.length).toBe(1);
    let t = fly(track, 10, 30);
    expect(track.events.map((e) => e.kind)).toEqual(['takeoff']);
    track.record(state({ phase: 'ground', lastTouchdownRate: 1.2 }), t + 0.02);
    t += 0.04;
    track.record(state({ phase: 'ground', lastTouchdownRate: 1.2 }), t);
    expect(track.events.map((e) => e.kind)).toEqual(['takeoff', 'landing']);
    expect(track.events[1].touchdownRate).toBe(1.2);
    const v = track.version;
    track.clear();
    expect(track.points.length).toBe(0);
    expect(track.version).toBeGreaterThan(v);
  });

  it('thins old points past the limit, keeping the start and the recent track', () => {
    const track = new FlightTrack();
    let t = 0;
    for (let i = 0; i < MAX_TRACK_POINTS + 10; i++) {
      t += 11; // past MAX_INTERVAL: every call is kept
      track.record(state({ phase: 'air', latitude: (33 + i * 1e-3) * DEG }), t);
    }
    expect(track.points.length).toBeLessThanOrEqual(MAX_TRACK_POINTS);
    expect(track.points[0].t).toBe(11);
    expect(track.points[track.points.length - 1].t).toBe(t);
  });

  it('exports GPX, KML and CSV', () => {
    const track = new FlightTrack();
    fly(track, 0, 20);
    const gpx = trackToGpx(track, 'ENXI <local>', new Date('2026-12-05T10:00:00Z'));
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('ENXI &lt;local&gt;');
    expect(gpx.match(/<trkpt /g)?.length).toBe(track.points.length);
    expect(gpx).toContain('<time>2026-12-05T10:00:');
    const kml = trackToKml(track, 'flight');
    expect(kml).toContain('<altitudeMode>absolute</altitudeMode>');
    const csv = trackToCsv(track).trim().split('\n');
    expect(csv[0]).toBe('time_s,latitude,longitude,altitude_ft,groundspeed_kt,heading_deg,phase');
    expect(csv.length).toBe(track.points.length + 1);
    expect(csv[1].split(',')[3]).toBe('1969');
  });
});

describe('map data', () => {
  it('draws each runway once, with the right number at each end', async () => {
    const { mapDataFor } = await import('./mapData');
    const { START_AIRPORTS } = await import('../world/startPosition');
    const virtual = mapDataFor('virtual', START_AIRPORTS.virtual, START_AIRPORTS.virtual[0], '/w/');
    expect(virtual.background).toEqual({ url: '/w/map.png', extent: ISLAND.extent });
    expect(virtual.airports.map((a) => a.icao)).toEqual(['ENXI', 'ENXH', 'ENXM']);
    for (const airport of virtual.airports) {
      for (const rw of airport.runways) {
        // You take off from end a towards b: a's number is that heading, magnetic, in tens.
        const trueDeg = ((Math.atan2(rw.b.e - rw.a.e, rw.b.n - rw.a.n) / DEG) + 360) % 360;
        const named = parseInt(rw.identA, 10) * 10;
        expect(Math.abs(((named - trueDeg + 540) % 360) - 180), `${airport.icao} ${rw.identA}`).toBeLessThan(8);
      }
    }
    // The start airport is home, near the island's middle.
    expect(Math.hypot(virtual.home.e, virtual.home.n - 1_800)).toBeLessThan(2_500);
    const real = mapDataFor('real', START_AIRPORTS.real, START_AIRPORTS.real[0], '/w/');
    expect(real.background).toBeNull();
    expect(real.airports[0].runways.length).toBe(2);
  });
});
