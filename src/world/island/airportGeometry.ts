/**
 * The flat surfaces of an airport, from its JSON layout: paved runways, shoulders, taxiways with
 * filleted junctions, aprons, and the paint on them (ICAO Annex 14 markings).
 *
 * The output is plain triangles on the island map (meters east, north), sorted into layers that
 * the renderer draws in order with one material each. Pure: no Babylon.js, so it is tested.
 *
 * Runway markings for a 45 m precision runway (Annex 14, chapter 5):
 *   threshold:   12 stripes 30 m × 1.8 m, starting 6 m in, a wider gap on the centerline
 *   designation: magnetic heading / 10, 9 m tall, 12 m past the stripes
 *   centerline:  30 m stripes, 20 m gaps, 0.9 m wide (0.45 m on non-precision runways)
 *   aiming point: 60 m × 9 m bars 400 m in (45 m × 6 m at 300 m on runways under 2,400 m)
 *   touchdown zone: pairs of 3, 3, 2, 2, 1, 1 stripes 22.5 m × 3 m every 150 m
 *   side stripes: 0.9 m along both edges
 * Taxiways (yellow): a 0.15 m centerline that curves into every turn and onto the runway
 * centerline, and runway-holding position markings (pattern A: two solid lines on the holding
 * side, two dashed on the runway side). Stands: a lead-in line, a stop bar and the stand number.
 * Grass runways, taxiways and parking are a mown strip with no paint; grass runways get white
 * edge and threshold markers instead (`grassRunwayMarkers`, boxes for the renderer).
 */
import { gridToMap, type AirportFile } from './airportLayout';
import { textStrokes } from './paintFont';

export type P = [number, number];

/** Layers, bottom to top. */
export const SURFACE_LAYERS = ['grass', 'shoulder', 'taxiway', 'apron', 'runway', 'rubber', 'white', 'yellow'] as const;
export type SurfaceLayer = (typeof SURFACE_LAYERS)[number];

export interface LayerGeometry {
  /** Triangles: three (east, north) vertices each, flattened. */
  positions: number[];
  /** Texture coordinates for each vertex (only the rubber layer has its own; others use the map). */
  uvs: number[];
}

export type AirportGeometry = Record<SurfaceLayer, LayerGeometry>;

/** Longest triangle edge, m: kilometer-long triangles break the depth buffer's interpolation. */
const MAX_EDGE = 40;
const WHITE_STRIPE = 1.8;
/** Taxiway centerline, m (ICAO: at least 0.15). Apron lead-in lines are drawn wider to be seen from a cockpit. */
const TAXI_LINE = 0.15;
const APRON_LINE = 0.25;
const lineWidth = (b1: { width: number; runway: boolean }, b2: { width: number; runway: boolean }) =>
  (b1.width > 0 || b1.runway) && (b2.width > 0 || b2.runway) ? TAXI_LINE : APRON_LINE;

const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
const len = (a: P) => Math.hypot(a[0], a[1]);
const unit = (a: P): P => mul(a, 1 / (len(a) || 1));
/** 90° to the left of a direction (east, north axes). */
const left = (d: P): P => [-d[1], d[0]];

/** Collects triangles by layer. */
class Builder {
  readonly layers = Object.fromEntries(SURFACE_LAYERS.map((l) => [l, { positions: [], uvs: [] }])) as unknown as AirportGeometry;

  triangle(layer: SurfaceLayer, a: P, b: P, c: P, uv?: [P, P, P]): void {
    const ab = len(sub(a, b));
    const bc = len(sub(b, c));
    const ca = len(sub(c, a));
    const longest = Math.max(ab, bc, ca);
    if (longest > MAX_EDGE) {
      // Split the longest edge at its middle, recursively (texture coordinates follow).
      const mid = (p: P, q: P): P => mul(add(p, q), 0.5);
      const t = uv ?? [a, b, c];
      if (longest === ab) {
        const m = mid(a, b);
        const mu = mid(t[0], t[1]);
        this.triangle(layer, a, m, c, uv && [t[0], mu, t[2]]);
        this.triangle(layer, m, b, c, uv && [mu, t[1], t[2]]);
      } else if (longest === bc) {
        const m = mid(b, c);
        const mu = mid(t[1], t[2]);
        this.triangle(layer, a, b, m, uv && [t[0], t[1], mu]);
        this.triangle(layer, a, m, c, uv && [t[0], mu, t[2]]);
      } else {
        const m = mid(c, a);
        const mu = mid(t[2], t[0]);
        this.triangle(layer, a, b, m, uv && [t[0], t[1], mu]);
        this.triangle(layer, m, b, c, uv && [mu, t[1], t[2]]);
      }
      return;
    }
    const g = this.layers[layer];
    g.positions.push(a[0], a[1], b[0], b[1], c[0], c[1]);
    const t = uv ?? [a, b, c];
    g.uvs.push(t[0][0], t[0][1], t[1][0], t[1][1], t[2][0], t[2][1]);
  }

  /** A rectangle from `start` along unit direction `d`, `length` long and `width` wide (centered). */
  rect(layer: SurfaceLayer, start: P, d: P, length: number, width: number, uv?: [P, P, P, P]): void {
    const l = mul(left(d), width / 2);
    const end = add(start, mul(d, length));
    const [p0, p1, p2, p3] = [add(start, l), sub(start, l), sub(end, l), add(end, l)];
    this.triangle(layer, p0, p1, p2, uv && [uv[0], uv[1], uv[2]]);
    this.triangle(layer, p0, p2, p3, uv && [uv[0], uv[2], uv[3]]);
  }

  /** A straight painted segment with square ends (half a width past each end point). */
  segment(layer: SurfaceLayer, a: P, b: P, width: number): void {
    const d = unit(sub(b, a));
    this.rect(layer, sub(a, mul(d, width / 2)), d, len(sub(b, a)) + width, width);
  }

  /** A painted line along a polyline, mitred at the bends (for curves made of many short pieces). */
  polyline(layer: SurfaceLayer, points: P[], width: number): void {
    const half = width / 2;
    const offsets = points.map((_, i) => {
      const prev = points[Math.max(i - 1, 0)];
      const next = points[Math.min(i + 1, points.length - 1)];
      const n = left(unit(sub(next, prev)));
      return mul(n, half);
    });
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      this.triangle(layer, add(a, offsets[i - 1]), sub(a, offsets[i - 1]), sub(b, offsets[i]));
      this.triangle(layer, add(a, offsets[i - 1]), sub(b, offsets[i]), add(b, offsets[i]));
    }
  }

  /** A filled disc (closes taxiway corners). */
  disc(layer: SurfaceLayer, centre: P, radius: number, sides = 16): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * 2 * Math.PI;
      const a1 = ((i + 1) / sides) * 2 * Math.PI;
      this.triangle(layer, centre, add(centre, [Math.cos(a0) * radius, Math.sin(a0) * radius]), add(centre, [Math.cos(a1) * radius, Math.sin(a1) * radius]));
    }
  }

  /** A simple polygon (any winding, no holes), by ear clipping. */
  polygon(layer: SurfaceLayer, points: P[]): void {
    const pts = signedArea(points) < 0 ? [...points].reverse() : [...points];
    let guard = pts.length * pts.length;
    while (pts.length > 3 && guard-- > 0) {
      for (let i = 0; i < pts.length; i++) {
        const [a, b, c] = [pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]];
        if (cross(sub(b, a), sub(c, b)) <= 0) continue; // a reflex corner is no ear
        if (pts.some((p) => p !== a && p !== b && p !== c && inTriangle(p, a, b, c))) continue;
        this.triangle(layer, a, b, c);
        pts.splice(i, 1);
        break;
      }
    }
    if (pts.length === 3) this.triangle(layer, pts[0], pts[1], pts[2]);
  }
}

const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
/** Point in polygon (even-odd rule). */
export function insidePolygon(p: P, polygon: P[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, c] = [polygon[i], polygon[j]];
    if (a[1] > p[1] !== c[1] > p[1] && p[0] < ((c[0] - a[0]) * (p[1] - a[1])) / (c[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function signedArea(points: P[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) area += cross(points[i], points[(i + 1) % points.length]);
  return area / 2;
}
function inTriangle(p: P, a: P, b: P, c: P): boolean {
  return cross(sub(b, a), sub(p, a)) >= 0 && cross(sub(c, b), sub(p, b)) >= 0 && cross(sub(a, c), sub(p, c)) >= 0;
}

/** Points along a circular arc from angle a0 to a1 (radians, the short way), at most 5° apart. */
function arc(centre: P, radius: number, a0: number, a1: number): P[] {
  let delta = a1 - a0;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(delta) / (5 * (Math.PI / 180))));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = a0 + (delta * i) / steps;
    return add(centre, [Math.cos(a) * radius, Math.sin(a) * radius]);
  });
}

/**
 * The curve joining two straight lines leaving a corner point along unit directions d1 and d2:
 * a circle of the given radius tangent to both. Returns the tangent distance from the corner and
 * the arc's points from the d1 side to the d2 side, or null for lines (nearly) in a straight line.
 */
export function cornerArc(corner: P, d1: P, d2: P, radius: number): { tangent: number; points: P[] } | null {
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2))));
  if (theta > (170 * Math.PI) / 180 || theta < (5 * Math.PI) / 180) return null;
  const tangent = radius / Math.tan(theta / 2);
  const bisector = unit(add(d1, d2));
  const centre = add(corner, mul(bisector, radius / Math.sin(theta / 2)));
  const t1 = add(corner, mul(d1, tangent));
  const t2 = add(corner, mul(d2, tangent));
  const angle = (p: P) => Math.atan2(p[1] - centre[1], p[0] - centre[0]);
  return { tangent, points: arc(centre, radius, angle(t1), angle(t2)) };
}

interface Branch {
  /** Unit direction away from the node. */
  dir: P;
  /** Paved width (0 = paint only), m. */
  width: number;
  radius: number;
  /** True for the runway itself (paved and painted by the runway, never as a taxiway). */
  runway: boolean;
  /** The taxiway edge this branch belongs to (index into `edges`), for trimming its centerline. */
  edge: number;
  /** Which end of that edge is at this node. */
  end: 0 | 1;
  length: number;
  /** Mown grass: no paint, and its pavement is the grass layer. */
  grass: boolean;
}

/** Builds every surface and marking of an airport file. */
export function buildAirportGeometry(file: AirportFile): AirportGeometry {
  const b = new Builder();
  const at = (x: number, y: number): P => {
    const m = gridToMap(file, [x, y]);
    return [m.e, m.n];
  };
  const nodeAt = (id: string): P => {
    const node = file.nodes[id];
    if (!node) throw new Error(`${file.icao}: unknown taxiway node ${id}`);
    return at(node.x, node.y);
  };

  const runways = file.runways.map((rwy) => {
    const [t0, t1] = rwy.thresholds.map(([x, y]) => at(x, y));
    const d = unit(sub(t1, t0));
    return { ...rwy, name: rwy.ends.join('/'), t0, t1, d, length: len(sub(t1, t0)) };
  });

  // ---- Runways: pavement, shoulders, rubber and markings ----
  for (const rwy of runways) {
    if (rwy.surface === 'grass') {
      b.rect('grass', rwy.t0, rwy.d, rwy.length, rwy.widthM);
      continue;
    }
    // Shoulders only beside the runway (not under it: less to draw), overlapping it by 0.5 m.
    if (rwy.shoulderM > 0) {
      for (const side of [1, -1]) {
        const offset = side * (rwy.widthM / 2 + rwy.shoulderM / 2 - 0.25);
        b.rect('shoulder', add(rwy.t0, mul(left(rwy.d), offset)), rwy.d, rwy.length, rwy.shoulderM + 0.5);
      }
    }
    b.rect('runway', rwy.t0, rwy.d, rwy.length, rwy.widthM);
    paintRunway(b, rwy, rwy.t0, rwy.d, rwy.ends[0]);
    paintRunway(b, rwy, rwy.t1, mul(rwy.d, -1), rwy.ends[1]);
  }

  // ---- Taxiway graph ----
  const edges: { a: string; b: string; width: number; radius: number; grass: boolean }[] = [];
  for (const twy of file.taxiways) {
    for (let i = 1; i < twy.path.length; i++) {
      edges.push({ a: twy.path[i - 1], b: twy.path[i], width: twy.widthM, radius: twy.turnRadiusM, grass: twy.surface === 'grass' });
    }
  }
  const branches = new Map<string, Branch[]>();
  const branchList = (id: string) => branches.get(id) ?? (branches.set(id, []), branches.get(id)!);
  edges.forEach((edge, index) => {
    const [pa, pb] = [nodeAt(edge.a), nodeAt(edge.b)];
    const length = len(sub(pb, pa));
    const dir = unit(sub(pb, pa));
    const grass = edge.grass;
    branchList(edge.a).push({ dir, width: edge.width, radius: edge.radius, runway: false, edge: index, end: 0, length, grass });
    branchList(edge.b).push({ dir: mul(dir, -1), width: edge.width, radius: edge.radius, runway: false, edge: index, end: 1, length, grass });
  });
  // Where a taxiway meets a runway, the runway's centerline both ways is a branch too (if the
  // runway goes on far enough), so the centerline curves onto it and the pavement is filleted.
  for (const [id, node] of Object.entries(file.nodes)) {
    if (!node.runway) continue;
    const rwy = runways.find((r) => r.name === node.runway);
    if (!rwy) throw new Error(`${file.icao}: node ${id} is on unknown runway ${node.runway}`);
    const p = nodeAt(id);
    const along = dot(sub(p, rwy.t0), rwy.d);
    const list = branchList(id);
    const radius = Math.max(...list.map((br) => br.radius), 0);
    for (const [dir, room] of [[rwy.d, rwy.length - along], [mul(rwy.d, -1), along]] as [P, number][]) {
      if (room > radius + 5) list.push({ dir, width: rwy.widthM, radius, runway: true, edge: -1, end: 0, length: room, grass: rwy.surface === 'grass' });
    }
  }

  // Pavement: each edge, a disc at each paved node to close the outer corners, fillets inside.
  edges.forEach((edge) => {
    if (edge.width <= 0) return;
    const [pa, pb] = [nodeAt(edge.a), nodeAt(edge.b)];
    b.rect(edge.grass ? 'grass' : 'taxiway', pa, unit(sub(pb, pa)), len(sub(pb, pa)), edge.width);
  });
  const trims = edges.map(() => [0, 0]);
  for (const [id, list] of branches) {
    const p = nodeAt(id);
    const paved = list.filter((br) => br.width > 0 && !br.runway);
    if (paved.length > 0) b.disc(paved.every((br) => br.grass) ? 'grass' : 'taxiway', p, Math.max(...paved.map((br) => br.width)) / 2);
    // Neighbouring branches by angle: each pair gets a fillet and a centerline curve.
    const sorted = [...list].sort((u, v) => Math.atan2(u.dir[1], u.dir[0]) - Math.atan2(v.dir[1], v.dir[0]));
    const onRunway = Boolean(file.nodes[id].runway);
    for (let i = 0; i < sorted.length && sorted.length > 1; i++) {
      const [b1, b2] = [sorted[i], sorted[(i + 1) % sorted.length]];
      if (sorted.length === 2 && i === 1) break; // two branches make one pair
      if (b1.runway && b2.runway) continue;
      // Only the corner between them on the inside (under 180°) gets a curve.
      const gap = (Math.atan2(b2.dir[1], b2.dir[0]) - Math.atan2(b1.dir[1], b1.dir[0]) + 2 * Math.PI) % (2 * Math.PI);
      if (sorted.length > 2 && gap >= Math.PI - 0.01) continue;
      const radius = Math.min(b1.radius || b2.radius, b2.radius || b1.radius);
      if (b1.width > 0 && b2.width > 0) fillet(b, p, b1, b2, radius * 0.6, b1.grass && b2.grass ? 'grass' : 'taxiway');
      // Grass is not painted.
      if (b1.grass || b2.grass) continue;
      const curve = cornerArc(p, b1.dir, b2.dir, radius);
      if (!curve) continue;
      // Keep the curve within both branches.
      if (curve.tangent > 0.9 * Math.min(b1.length, b2.length)) continue;
      b.polyline('yellow', curve.points, lineWidth(b1, b2));
      // At a simple corner, or where a taxiway joins a runway, the straight line stops where the
      // curve starts (no sharp corner left inside the curve).
      if (sorted.length === 2 || onRunway) {
        for (const br of [b1, b2]) if (br.edge >= 0) trims[br.edge][br.end] = Math.max(trims[br.edge][br.end], curve.tangent);
      }
    }
  }
  // Straight centerlines, trimmed where curves replace them.
  edges.forEach((edge, i) => {
    if (edge.grass) return;
    const [pa, pb] = [nodeAt(edge.a), nodeAt(edge.b)];
    const d = unit(sub(pb, pa));
    const from = add(pa, mul(d, trims[i][0]));
    const to = sub(pb, mul(d, trims[i][1]));
    if (dot(sub(to, from), d) > 0.5) b.rect('yellow', from, d, len(sub(to, from)), edge.width > 0 ? TAXI_LINE : APRON_LINE);
  });

  // Runway-holding positions, across the taxiway, solid lines on the side away from the runway.
  for (const [id, node] of Object.entries(file.nodes)) {
    if (!node.hold) continue;
    const rwy = runways.find((r) => r.name === node.hold);
    if (!rwy) throw new Error(`${file.icao}: hold ${id} is for unknown runway ${node.hold}`);
    const p = nodeAt(id);
    const list = branches.get(id) ?? [];
    if (list.length === 0) continue;
    const distanceToRunway = (q: P) => Math.abs(cross(rwy.d, sub(q, rwy.t0)));
    // The branch heading towards the runway's centerline.
    const toward = list.reduce((best, br) =>
      distanceToRunway(add(p, br.dir)) < distanceToRunway(add(p, best.dir)) ? br : best,
    );
    const width = Math.max(...list.map((br) => br.width));
    paintHold(b, p, toward.dir, width);
  }

  // ---- Aprons and stands ----
  const grassAprons = file.aprons.filter((apron) => apron.surface === 'grass').map((apron) => apron.polygon.map(([x, y]) => at(x, y)));
  for (const apron of file.aprons) {
    const layer = apron.surface === 'grass' ? 'grass' : apron.landside ? 'taxiway' : 'apron';
    b.polygon(layer, apron.polygon.map(([x, y]) => at(x, y)));
  }
  for (const stand of file.stands) {
    const p = nodeAt(stand.node);
    // Parking on grass is not painted.
    if (grassAprons.some((poly) => insidePolygon(p, poly))) continue;
    const h = (stand.headingDeg * Math.PI) / 180;
    const d: P = [Math.sin(h), Math.cos(h)];
    const large = stand.size === 'large';
    // Stop bar where the nose wheel stops, the stand number ahead of it, read while taxiing in.
    const stop = add(p, mul(d, large ? 5 : 1.5));
    const half = mul(left(d), large ? 3 : 2);
    b.rect('yellow', sub(stop, half), unit(half), (large ? 6 : 4), 0.4);
    paintText(b, add(stop, mul(d, 2.5)), d, stand.name, large ? 3 : 2, large ? 1.8 : 1.2, large ? 0.45 : 0.3);
  }

  return b.layers;
}

/** Pavement fillet in the corner between two branches (the curve keeps the wheels on asphalt). */
function fillet(b: Builder, node: P, b1: Branch, b2: Branch, radius: number, layer: SurfaceLayer): void {
  const n1 = unit(sub(b2.dir, mul(b1.dir, dot(b1.dir, b2.dir))));
  const n2 = unit(sub(b1.dir, mul(b2.dir, dot(b1.dir, b2.dir))));
  // Where the two pavement edges on this side meet.
  const p1 = add(node, mul(n1, b1.width / 2));
  const p2 = add(node, mul(n2, b2.width / 2));
  const denom = cross(b1.dir, b2.dir);
  if (Math.abs(denom) < 1e-6) return;
  const s = cross(sub(p2, p1), b2.dir) / denom;
  const corner = add(p1, mul(b1.dir, s));
  const curve = cornerArc(corner, b1.dir, b2.dir, radius);
  if (!curve) return;
  if (curve.tangent + s > 0.9 * b1.length) return;
  for (let i = 1; i < curve.points.length; i++) b.triangle(layer, corner, curve.points[i - 1], curve.points[i]);
  // Under the runway's own pavement, the part of a fillet on the runway is hidden; the rest
  // widens the taxiway mouth.
}

/** Pattern A across a taxiway at `p`; `toward` points to the runway. */
function paintHold(b: Builder, p: P, toward: P, width: number): void {
  const across = left(toward);
  const start = sub(p, mul(across, width / 2));
  const line = 0.3;
  // Solid, solid (holding side), dashed, dashed (runway side); 0.3 m lines, 0.3 m apart.
  [-0.9, -0.3].forEach((offset) => b.rect('yellow', add(start, mul(toward, offset)), across, width, line));
  for (const offset of [0.3, 0.9]) {
    for (let s = 0; s < width - 0.5; s += 2) {
      b.rect('yellow', add(add(start, mul(toward, offset)), mul(across, s)), across, Math.min(1, width - s), line);
    }
  }
}

/** Text on the ground at `base` (bottom centre), reading upward along direction `up`. */
function paintText(b: Builder, base: P, up: P, text: string, height: number, charWidth: number, stroke: number, layer: SurfaceLayer = 'yellow'): void {
  const right: P = [up[1], -up[0]];
  const toMap = ([x, y]: [number, number]): P => add(base, add(mul(right, x), mul(up, y)));
  for (const seg of textStrokes(text, charWidth, height, stroke, charWidth * 0.5)) {
    b.segment(layer, toMap(seg.from), toMap(seg.to), stroke);
  }
}

interface RunwayInfo {
  widthM: number;
  length: number;
  approach: AirportFile['runways'][number]['approach'];
}

/** Threshold, designation, centerline (to the middle), aiming point, touchdown zone, side stripes. */
function paintRunway(b: Builder, rwy: RunwayInfo, threshold: P, d: P, designation: string): void {
  const l = left(d);
  const at = (s: number, t: number): P => add(threshold, add(mul(d, s), mul(l, t)));
  const stripe = (s: number, t: number, length: number, width: number) => b.rect('white', at(s, t), d, length, width);
  const half = rwy.widthM / 2;
  const precision = rwy.approach === 'precision';

  // Threshold stripes: 1.8 m wide and 1.8 m apart, with a double gap on the centerline.
  const stripes = rwy.widthM >= 45 ? 12 : rwy.widthM >= 30 ? 8 : rwy.widthM >= 23 ? 6 : 4;
  for (let i = 0; i < stripes / 2; i++) {
    const t = WHITE_STRIPE * 1.5 + i * 2 * WHITE_STRIPE;
    stripe(6, t, 30, WHITE_STRIPE);
    stripe(6, -t, 30, WHITE_STRIPE);
  }
  // Designation, 12 m past the stripes.
  paintText(b, at(48, 0), d, designation, 9, 3, 0.9, 'white');

  // Centerline from past the numbers to the middle (the other end paints the other half).
  const clWidth = precision ? 0.9 : 0.45;
  const middle = rwy.length / 2;
  // Measured from the middle so both halves meet in one gap-and-stripe rhythm.
  for (let s = middle - 10 - 30; s >= 69; s -= 50) stripe(s, 0, 30, clWidth);

  // Aiming point.
  // Annex 14 table 5-1, by the landing distance available.
  const long = rwy.length >= 2400;
  const short = rwy.length < 800;
  const aimStart = long ? 400 : rwy.length >= 1200 ? 300 : short ? 150 : 250;
  const aimLength = long ? 60 : short ? 30 : 45;
  const aimWidth = long ? 9 : short ? 4 : 6;
  const aimInner = long ? 10 : short ? 6 : 9;
  stripe(aimStart, aimInner + aimWidth / 2, aimLength, aimWidth);
  stripe(aimStart, -(aimInner + aimWidth / 2), aimLength, aimWidth);

  // Touchdown zone (precision runways), skipping the pair the aiming point replaces.
  if (precision) {
    const pattern: [number, number][] = [[150, 3], [300, 3], [600, 2], [750, 2], [900, 1], [1050, 1]];
    for (const [s, count] of pattern) {
      if (s + 22.5 > middle) break;
      for (let k = 0; k < count; k++) {
        const t = aimInner + 1.5 + k * 4.5;
        stripe(s, t, 22.5, 3);
        stripe(s, -t, 22.5, 3);
      }
    }
  }

  // Side stripes along both edges, this end's half.
  const side = rwy.widthM >= 30 ? 0.9 : 0.45;
  for (const t of [half - side / 2, -(half - side / 2)]) stripe(0, t, middle, side);

  // Rubber left by touchdowns, darkest around the aiming point (its own texture runs along).
  if (precision) {
    const [s0, s1, w] = [180, 1000, 16];
    const quad = [at(s0, w / 2), at(s0, -w / 2), at(s1, -w / 2), at(s1, w / 2)];
    const uv: [P, P, P, P] = [[0, 0], [1, 0], [1, (s1 - s0) / 30], [0, (s1 - s0) / 30]];
    b.triangle('rubber', quad[0], quad[1], quad[2], [uv[0], uv[1], uv[2]]);
    b.triangle('rubber', quad[0], quad[2], quad[3], [uv[0], uv[2], uv[3]]);
  }
}

/** A white marker board lying on a grass runway's edge or end: map middle, the way it runs, size. */
export interface RunwayMarker {
  e: number;
  n: number;
  /** Unit direction of its long side (east, north). */
  along: P;
  length: number;
  width: number;
  height: number;
}

/** Edge markers along a grass runway's sides (every 90 m or so, ICAO: 3 m × 1 m boards) */
const MARKER_SPACING = 90;

/**
 * The markers of every grass runway: boards along both edges, a metre outside, and a row across
 * each end, so a pilot can see where the mown strip that is a runway begins and ends.
 */
export function grassRunwayMarkers(file: AirportFile): RunwayMarker[] {
  const markers: RunwayMarker[] = [];
  for (const rwy of file.runways) {
    if (rwy.surface !== 'grass') continue;
    const [t0, t1] = rwy.thresholds.map((point) => {
      const m = gridToMap(file, point);
      return [m.e, m.n] as P;
    });
    const d = unit(sub(t1, t0));
    const l = left(d);
    const length = len(sub(t1, t0));
    const put = (s: number, t: number, along: P, long: number) => {
      const p = add(t0, add(mul(d, s), mul(l, t)));
      markers.push({ e: p[0], n: p[1], along, length: long, width: 1, height: 0.3 });
    };
    const count = Math.max(1, Math.round(length / MARKER_SPACING));
    for (let i = 0; i <= count; i++) {
      for (const side of [1, -1]) put((length * i) / count, side * (rwy.widthM / 2 + 1), d, 3);
    }
    // Across each end: boards lying across the runway, between the corner markers.
    for (const s of [1.5, length - 1.5]) {
      for (let k = 1; k <= 3; k++) put(s, -rwy.widthM / 2 + (rwy.widthM * k) / 4, l, 3);
    }
  }
  return markers;
}
