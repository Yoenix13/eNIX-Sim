/**
 * Where an airport's lights are and how each one shines, from its JSON layout (ICAO Annex 14,
 * chapter 5.3, for a CAT I precision runway):
 *
 *   runway edge lights   every 60 m along both edges, white; on a precision runway the last
 *                        600 m ahead of a pilot show yellow ("caution zone")
 *   threshold / end      green across each threshold towards the approach, red towards the
 *                        runway (the end of the runway for an aircraft rolling the other way)
 *   centerline           precision runways, every 15 m in the pavement: white, then alternate
 *                        red and white over the last 900 m, all red over the last 300 m
 *   approach lights      precision runways: a barrette every 30 m out to 900 m, a crossbar at
 *                        300 m, and sequenced flashers (the "rabbit") from 900 m to 330 m
 *   PAPI                 four units on the left of the runway at the aiming point, set at 3.5°,
 *                        3.17°, 2.83°, 2.5° from the runway outwards: on a 3° glide path a
 *                        pilot sees two white and two red
 *   taxiway edge lights  blue, every 30 m along paved taxiways and the aprons
 *   runway guard lights  a pair of yellow lights at each holding position, flashing in turn
 *   aerodrome beacon     white and green flashes from the tower's mast, red obstruction lights
 *
 * An airfield marked `lit: false` has none of them (it is for day flying only), and one without a
 * tower (`kind: 'viewpoint'`) no beacon.
 *
 * Each light is a point the renderer draws as a glow, with a colour, a beam (the directions it
 * is seen from) and, for some, a flash pattern or the PAPI's colour change. Pure and tested.
 */
import type { AirportFile } from './airportLayout';
import { add, airportGraph, dot, leftOf, len, mul, sub, unit, type AirportGraph, type P, type RunwayFrame } from './airportGraph';

export type RGB = [number, number, number];

export const LIGHT_COLORS = {
  white: [1, 0.93, 0.8] as RGB,
  yellow: [1, 0.72, 0.18] as RGB,
  red: [1, 0.06, 0.04] as RGB,
  green: [0.1, 1, 0.42] as RGB,
  blue: [0.12, 0.28, 1] as RGB,
};

export interface AirportLight {
  /** Map meters, and height above the ground there. */
  e: number;
  n: number;
  height: number;
  color: RGB;
  /** Relative brightness (1 = a runway edge light). */
  intensity: number;
  /** The horizontal direction it shines towards (unit), or null for all round. */
  dir: P | null;
  /** Half-width of the beam around `dir`, degrees (full brightness inside, fading 20° beyond). */
  beamDeg: number;
  /** Apparent size of the glow, m. */
  size: number;
  /** PAPI unit: the angle above which it shows white, below which red, degrees. */
  papiDeg?: number;
  /** Flashing: period s, phase 0–1, part of the period it is on. */
  flash?: { period: number; phase: number; duty: number };
}

/** The box each PAPI unit sits in (for the renderer to draw), map meters, facing the approach. */
export interface PapiUnit {
  e: number;
  n: number;
  /** Unit direction the lights shine towards. */
  facing: P;
  angleDeg: number;
}

export interface AirportLighting {
  lights: AirportLight[];
  papi: PapiUnit[];
}

const EDGE_SPACING = 60;
const CENTERLINE_SPACING = 15;
const TAXI_EDGE_SPACING = 30;
/** Settings of the four PAPI units, from the runway outwards, degrees. */
export const PAPI_ANGLES = [3.5, 3 + 1 / 6, 2 + 5 / 6, 2.5];

export function buildAirportLighting(file: AirportFile): AirportLighting {
  const graph = airportGraph(file);
  const lights: AirportLight[] = [];
  const papi: PapiUnit[] = [];
  // A tower carries its beacon; an airfield without one has no beacon either.
  if (file.tower.kind !== 'viewpoint') towerLights(file, graph, lights);
  // An unlit airfield (day use only) has nothing else.
  if (file.lit === false) return { lights, papi };
  for (const rwy of graph.runways) {
    runwayLights(rwy, lights);
    // Each end, as the landing direction.
    for (const [threshold, d, aimingPoint] of [
      [rwy.t0, rwy.d, aimingDistance(rwy)],
      [rwy.t1, mul(rwy.d, -1), aimingDistance(rwy)],
    ] as [P, P, number][]) {
      thresholdLights(rwy, threshold, d, lights);
      papiLights(rwy, threshold, d, aimingPoint, lights, papi);
      if (rwy.approach === 'precision') approachLights(threshold, d, lights);
    }
  }
  taxiwayLights(file, graph, lights);
  guardLights(graph, lights);
  return { lights, papi };
}

/**
 * The aerodrome beacon on the tower's mast (white and green flashes, seen all round, about 15 a
 * minute) and two steady red obstruction lights on the cab roof.
 */
function towerLights(file: AirportFile, graph: AirportGraph, out: AirportLight[]): void {
  const p = graph.at(file.tower.x, file.tower.y);
  const top = file.tower.heightM + 7.8;
  out.push(light(p, top, LIGHT_COLORS.white, null, 180, { intensity: 5, size: 1.5, flash: { period: 4, phase: 0, duty: 0.08 } }));
  out.push(light(p, top, LIGHT_COLORS.green, null, 180, { intensity: 5, size: 1.5, flash: { period: 4, phase: 0.5, duty: 0.08 } }));
  for (const side of [-1, 1]) {
    out.push(light(add(p, [side * 5.4, 0]), file.tower.heightM + 2.9, LIGHT_COLORS.red, null, 180, { intensity: 1.5, size: 0.6 }));
  }
}

function aimingDistance(rwy: RunwayFrame): number {
  return rwy.length >= 2400 ? 400 : rwy.length >= 1200 ? 300 : rwy.length >= 800 ? 250 : 150;
}

const light = (p: P, height: number, color: RGB, dir: P | null, beamDeg: number, extra: Partial<AirportLight> = {}): AirportLight => ({
  e: p[0],
  n: p[1],
  height,
  color,
  intensity: 1,
  dir,
  beamDeg,
  size: 0.5,
  ...extra,
});

/** Edge and centerline lights, both directions (two lights back to back at each place). */
function runwayLights(rwy: RunwayFrame, out: AirportLight[]): void {
  const l = leftOf(rwy.d);
  const at = (s: number, t: number): P => add(rwy.t0, add(mul(rwy.d, s), mul(l, t)));
  const precision = rwy.approach === 'precision';
  // Edge lights stand just outside the runway edge, spaced evenly from end to end.
  const count = Math.ceil(rwy.length / EDGE_SPACING);
  const offset = rwy.widthM / 2 + 1.5;
  for (let i = 0; i <= count; i++) {
    const s = (rwy.length * i) / count;
    for (const t of [offset, -offset]) {
      for (const forward of [1, -1]) {
        // `forward` is the direction of travel the light is meant for; it shines back at the pilot.
        const remaining = forward > 0 ? rwy.length - s : s;
        const color = precision && remaining < 600 ? LIGHT_COLORS.yellow : LIGHT_COLORS.white;
        out.push(light(at(s, t), 0.35, color, mul(rwy.d, -forward), 95));
      }
    }
  }
  if (!precision) return;
  const centerCount = Math.round(rwy.length / CENTERLINE_SPACING);
  for (let i = 0; i < centerCount; i++) {
    const s = CENTERLINE_SPACING / 2 + i * CENTERLINE_SPACING;
    for (const forward of [1, -1]) {
      const remaining = forward > 0 ? rwy.length - s : s;
      const color =
        remaining < 300 ? LIGHT_COLORS.red : remaining < 900 && i % 2 === 1 ? LIGHT_COLORS.red : LIGHT_COLORS.white;
      out.push(light(at(s, 0.6), 0.03, color, mul(rwy.d, -forward), 25, { size: 0.35, intensity: 0.8 }));
    }
  }
}

/** Green threshold lights for the approach and red end lights for the runway, across the end. */
function thresholdLights(rwy: RunwayFrame, threshold: P, d: P, out: AirportLight[]): void {
  const l = leftOf(d);
  const half = rwy.widthM / 2;
  const n = Math.floor(rwy.widthM / 3);
  for (let i = 0; i <= n; i++) {
    const t = -half + (rwy.widthM * i) / n;
    const p = add(add(threshold, mul(d, -1.5)), mul(l, t));
    out.push(light(p, 0.3, LIGHT_COLORS.green, mul(d, -1), 60, { intensity: 1.2 }));
    out.push(light(p, 0.3, LIGHT_COLORS.red, d, 60));
  }
}

/** PAPI: four units 15 m left of the runway edge and 9 m apart, at the aiming point. */
function papiLights(rwy: RunwayFrame, threshold: P, d: P, distance: number, out: AirportLight[], units: PapiUnit[]): void {
  const l = leftOf(d);
  PAPI_ANGLES.forEach((angleDeg, i) => {
    const t = rwy.widthM / 2 + rwy.shoulderM + 15 + i * 9;
    const p = add(threshold, add(mul(d, distance), mul(l, t)));
    units.push({ e: p[0], n: p[1], facing: mul(d, -1), angleDeg });
    out.push(light(p, 0.75, LIGHT_COLORS.white, mul(d, -1), 12, { papiDeg: angleDeg, size: 1.4, intensity: 2.2 }));
  });
}

/**
 * A simple CAT I approach lighting system: a five-light barrette every 30 m out to 900 m, a
 * crossbar 30 m wide at 300 m, and a flasher on every barrette from 900 m in to 330 m, firing
 * in sequence towards the runway twice a second.
 */
function approachLights(threshold: P, d: P, out: AirportLight[]): void {
  const l = leftOf(d);
  const toward = mul(d, -1);
  const at = (back: number, t: number): P => add(threshold, add(mul(d, -back), mul(l, t)));
  for (let back = 30; back <= 900; back += 30) {
    for (const t of [-2, -1, 0, 1, 2]) out.push(light(at(back, t), 1, LIGHT_COLORS.white, toward, 30, { intensity: 1.4 }));
  }
  for (let t = 4.5; t <= 15; t += 1.5) {
    for (const side of [1, -1]) out.push(light(at(300, side * t), 1, LIGHT_COLORS.white, toward, 30, { intensity: 1.4 }));
  }
  const flashers = [];
  for (let back = 900; back >= 330; back -= 30) flashers.push(back);
  flashers.forEach((back, i) =>
    out.push(
      light(at(back, 0), 1.6, [1, 1, 1], toward, 35, {
        intensity: 6,
        size: 1.2,
        flash: { period: 0.5, phase: i / flashers.length, duty: 0.04 },
      }),
    ),
  );
}

/**
 * Blue edge lights every 30 m along both sides of each paved taxiway edge, kept clear of
 * junctions and runways, then around each apron except where a taxiway comes in.
 */
function taxiwayLights(file: AirportFile, graph: AirportGraph, out: AirportLight[]): void {
  const blue = (p: P) => light(p, 0.3, LIGHT_COLORS.blue, null, 180, { intensity: 0.8, size: 0.4 });
  const paved = graph.edges.filter((e) => e.width > 0);
  const clearance = (node: string): number => {
    const runway = file.nodes[node].runway;
    if (runway) {
      const rwy = graph.runways.find((r) => r.name === runway)!;
      return rwy.widthM / 2 + rwy.shoulderM + 10;
    }
    const here = graph.edgesAt.get(node) ?? [];
    if (here.length === 2) {
      // Straight through (a hold, a bend of under 10°): the lights just carry on.
      const dirs = here.map((e) => unit(e.a === node ? sub(e.pb, e.pa) : sub(e.pa, e.pb)));
      if (dot(dirs[0], dirs[1]) < -0.985) return 0;
    }
    const widest = Math.max(...here.map((e) => e.width));
    return here.length === 1 ? 0 : widest / 2 + 20;
  };
  for (const edge of paved) {
    const d = unit(sub(edge.pb, edge.pa));
    const length = len(sub(edge.pb, edge.pa));
    const [s0, s1] = [clearance(edge.a), length - clearance(edge.b)];
    if (s1 - s0 < 5) continue;
    const count = Math.max(1, Math.ceil((s1 - s0) / TAXI_EDGE_SPACING));
    for (let i = 0; i <= count; i++) {
      const s = s0 + ((s1 - s0) * i) / count;
      for (const side of [1, -1]) out.push(blue(add(edge.pa, add(mul(d, s), mul(leftOf(d), side * (edge.width / 2 + 1))))));
    }
  }
  // Apron edges, 1 m outside, skipping the mouths of the taxiways that enter.
  const nearTaxiway = (p: P) =>
    paved.some((edge) => {
      const d = unit(sub(edge.pb, edge.pa));
      const s = Math.max(0, Math.min(len(sub(edge.pb, edge.pa)), dot(sub(p, edge.pa), d)));
      return len(sub(p, add(edge.pa, mul(d, s)))) < edge.width / 2 + 8;
    });
  for (const apron of file.aprons) {
    if (apron.landside) continue;
    const pts = apron.polygon.map(([x, y]) => graph.at(x, y));
    const area = pts.reduce((a, p, i) => a + (p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1]), 0);
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const d = unit(sub(b, a));
      // Outward is to the right of the edge when the polygon runs anticlockwise.
      const out1 = mul(leftOf(d), area > 0 ? -1 : 1);
      const length = len(sub(b, a));
      const count = Math.max(1, Math.ceil(length / TAXI_EDGE_SPACING));
      for (let k = 0; k < count; k++) {
        const p = add(add(a, mul(d, (length * k) / count)), out1);
        if (!nearTaxiway(p)) out.push(blue(p));
      }
    });
  }
}

/** A pair of yellow lights either side of each holding position, flashing alternately. */
function guardLights(graph: AirportGraph, out: AirportLight[]): void {
  for (const hold of graph.holds) {
    const l = leftOf(hold.toward);
    [1, -1].forEach((side, i) =>
      out.push(
        light(add(hold.p, mul(l, side * (hold.width / 2 + 2.5))), 0.7, LIGHT_COLORS.yellow, mul(hold.toward, -1), 60, {
          intensity: 1.6,
          size: 0.6,
          flash: { period: 1.1, phase: i * 0.5, duty: 0.5 },
        }),
      ),
    );
  }
}
