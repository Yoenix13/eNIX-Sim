/**
 * An airport file in island-map meters, ready for the code that places things on it (lights,
 * signs): the runways as frames, the taxiway edges, and the runway-holding positions with the
 * way to the runway. Pure and renderer-free.
 */
import { gridToMap, type AirportFile } from './airportLayout';

export type P = [number, number];

export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
export const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
export const len = (a: P) => Math.hypot(a[0], a[1]);
export const unit = (a: P): P => mul(a, 1 / (len(a) || 1));
/** 90° to the left of a direction (east, north axes). */
export const leftOf = (d: P): P => [-d[1], d[0]];

export interface RunwayFrame {
  /** "09/27". */
  name: string;
  ends: [string, string];
  /** Thresholds, map meters. */
  t0: P;
  t1: P;
  /** Unit direction from t0 to t1. */
  d: P;
  length: number;
  widthM: number;
  shoulderM: number;
  approach: AirportFile['runways'][number]['approach'];
}

export interface TaxiEdge {
  taxiway: string;
  a: string;
  b: string;
  pa: P;
  pb: P;
  width: number;
}

export interface HoldPosition {
  node: string;
  p: P;
  runway: RunwayFrame;
  /** Unit direction along the taxiway towards the runway. */
  toward: P;
  /** Paved width of the taxiway there, m. */
  width: number;
  /** The taxiway the hold is on. */
  taxiway: string;
}

export interface AirportGraph {
  at(x: number, y: number): P;
  nodeAt(id: string): P;
  runways: RunwayFrame[];
  edges: TaxiEdge[];
  /** Edges meeting at each node. */
  edgesAt: Map<string, TaxiEdge[]>;
  holds: HoldPosition[];
}

export function airportGraph(file: AirportFile): AirportGraph {
  const at = (x: number, y: number): P => {
    const m = gridToMap(file, [x, y]);
    return [m.e, m.n];
  };
  const nodeAt = (id: string): P => {
    const node = file.nodes[id];
    if (!node) throw new Error(`${file.icao}: unknown taxiway node ${id}`);
    return at(node.x, node.y);
  };
  const runways: RunwayFrame[] = file.runways.map((rwy) => {
    const [t0, t1] = rwy.thresholds.map(([x, y]) => at(x, y));
    return {
      name: rwy.ends.join('/'),
      ends: rwy.ends,
      t0,
      t1,
      d: unit(sub(t1, t0)),
      length: len(sub(t1, t0)),
      widthM: rwy.widthM,
      shoulderM: rwy.shoulderM,
      approach: rwy.approach,
    };
  });
  const edges: TaxiEdge[] = [];
  const edgesAt = new Map<string, TaxiEdge[]>();
  for (const twy of file.taxiways) {
    for (let i = 1; i < twy.path.length; i++) {
      const [a, b] = [twy.path[i - 1], twy.path[i]];
      const edge = { taxiway: twy.name, a, b, pa: nodeAt(a), pb: nodeAt(b), width: twy.widthM };
      edges.push(edge);
      for (const id of [a, b]) edgesAt.set(id, [...(edgesAt.get(id) ?? []), edge]);
    }
  }
  const holds: HoldPosition[] = [];
  for (const [id, node] of Object.entries(file.nodes)) {
    if (!node.hold) continue;
    const runway = runways.find((r) => r.name === node.hold);
    if (!runway) throw new Error(`${file.icao}: hold ${id} is for unknown runway ${node.hold}`);
    const p = nodeAt(id);
    const here = edgesAt.get(id) ?? [];
    if (here.length === 0) continue;
    const distanceToRunway = (q: P) => Math.abs(cross(runway.d, sub(q, runway.t0)));
    // Of the edges at the hold, the one whose other end is nearer the runway's centerline.
    const other = (e: TaxiEdge) => (e.a === id ? e.pb : e.pa);
    const best = here.reduce((x, y) => (distanceToRunway(other(y)) < distanceToRunway(other(x)) ? y : x));
    holds.push({
      node: id,
      p,
      runway,
      toward: unit(sub(other(best), p)),
      width: Math.max(...here.map((e) => e.width)),
      taxiway: best.taxiway,
    });
  }
  return { at, nodeAt, runways, edges, edgesAt, holds };
}
