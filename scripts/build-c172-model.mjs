// Builds public/models/c172.glb: a Cessna 172 generated from code, with its moving parts as
// separate nodes so the sim can animate them from the flight model.
//
//   npm run model:c172
//
// Real dimensions: length 8.28 m, span 11.0 m, height 2.72 m, wheelbase 1.65 m,
// main-gear track 2.54 m, 75-inch (1.9 m) two-blade propeller, wing dihedral 1.73°.
//
// glTF axes (what Cesium expects): +Z = nose, +Y = up, +X = left wing.
// The origin is on the ground under the main wheels, so "aircraft height = ground height"
// puts the wheels exactly on the runway.
//
// Animated nodes. Each one sits on its real hinge line, and the sim turns it about its own
// local X axis. The axis is chosen so a POSITIVE angle means:
//   aileron_left, aileron_right, flap_left, flap_right, elevator   trailing edge down
//   rudder                                                          trailing edge to the right
//   nose_gear                                                       nose wheel steers right
//   wheel_nose, wheel_left, wheel_right                             rolling forward
//   propeller                                                       clockwise seen from the cockpit
// src/aircraft/surfaces.ts relies on this contract.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../public/models/c172.glb');

// ---------- vector helpers ----------

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const normalize = (a) => scale(a, 1 / (length(a) || 1));
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const DEG = Math.PI / 180;

// ---------- meshes ----------

/** Triangles grouped by material, with per-vertex normals. */
class Mesh {
  constructor() {
    this.groups = new Map();
  }

  group(material) {
    if (!this.groups.has(material)) this.groups.set(material, { positions: [], normals: [], indices: [] });
    return this.groups.get(material);
  }

  /** A quad with its own normals per corner; wound so it faces along those normals. */
  quad(material, pts, nrm) {
    const g = this.group(material);
    const face = cross(sub(pts[1], pts[0]), sub(pts[3], pts[0]));
    const avg = nrm.reduce(add, [0, 0, 0]);
    const order = dot(face, avg) >= 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
    const base = g.positions.length / 3;
    for (const i of order) {
      g.positions.push(...pts[i]);
      g.normals.push(...nrm[i]);
    }
    g.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A flat quad facing away from `inside`. */
  flatQuad(material, pts, inside) {
    let n = normalize(cross(sub(pts[1], pts[0]), sub(pts[3], pts[0])));
    const center = scale(pts.reduce(add, [0, 0, 0]), 1 / 4);
    if (dot(n, sub(center, inside)) < 0) n = scale(n, -1);
    this.quad(material, pts, [n, n, n, n]);
  }

  /**
   * Skins a list of closed rings (same number of points each) with smooth normals, the way
   * a fuselage or a wing is lofted from its cross-sections. `material(i, j)` picks the paint of
   * the quad between rings i and i+1, around points j and j+1. Ends are closed with flat caps.
   */
  loft(rings, material, { caps = true } = {}) {
    const n = rings.length;
    const m = rings[0].length;
    const pick = typeof material === 'function' ? material : () => material;
    const centers = rings.map((r) => scale(r.reduce(add, [0, 0, 0]), 1 / m));
    const normals = rings.map((ring, i) =>
      ring.map((p, j) => {
        const around = sub(ring[(j + 1) % m], ring[(j - 1 + m) % m]);
        const along = sub(rings[Math.min(i + 1, n - 1)][j], rings[Math.max(i - 1, 0)][j]);
        let nv = normalize(cross(around, along));
        if (dot(nv, sub(p, centers[i])) < 0) nv = scale(nv, -1);
        return nv;
      }),
    );
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < m; j++) {
        const k = (j + 1) % m;
        this.quad(
          pick(i, j),
          [rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]],
          [normals[i][j], normals[i][k], normals[i + 1][k], normals[i + 1][j]],
        );
      }
    }
    if (!caps) return;
    for (const [ring, c, other] of [
      [rings[0], centers[0], centers[1]],
      [rings[n - 1], centers[n - 1], centers[n - 2]],
    ]) {
      const capMat = pick(rings[0] === ring ? 0 : n - 2, 0);
      for (let j = 0; j < m; j++) this.flatQuad(capMat, [c, ring[j], ring[(j + 1) % m], ring[(j + 1) % m]], other);
    }
  }

  /** A cylinder along `axis` (unit vector) through `center`. */
  cylinder(material, center, axis, radius, len, sides = 18, capMaterial = material) {
    const [u, v] = basis(axis);
    const ring = (off) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        return add(add(center, scale(axis, off)), add(scale(u, Math.cos(a) * radius), scale(v, Math.sin(a) * radius)));
      });
    const a = ring(-len / 2);
    const b = ring(len / 2);
    for (let i = 0; i < sides; i++) {
      const k = (i + 1) % sides;
      const na = normalize(sub(a[i], add(center, scale(axis, -len / 2))));
      const nk = normalize(sub(a[k], add(center, scale(axis, -len / 2))));
      this.quad(material, [a[i], a[k], b[k], b[i]], [na, nk, nk, na]);
    }
    for (const [r, off] of [
      [a, -len / 2],
      [b, len / 2],
    ]) {
      const c = add(center, scale(axis, off));
      for (let i = 0; i < sides; i++) this.flatQuad(capMaterial, [c, r[i], r[(i + 1) % sides], r[(i + 1) % sides]], center);
    }
  }

  /** A box between two corner points, axis-aligned. */
  box(material, min, max) {
    const c = scale(add(min, max), 0.5);
    const P = (x, y, z) => [x ? max[0] : min[0], y ? max[1] : min[1], z ? max[2] : min[2]];
    const faces = [
      [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)],
      [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)],
      [P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)],
      [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)],
      [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)],
      [P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)],
    ];
    for (const f of faces) this.flatQuad(material, f, c);
  }

  /** Every vertex moved into a node's frame: p' = Rᵀ (p − origin). */
  localized(origin, R) {
    const outMesh = new Mesh();
    const toLocal = (p) => [dot(R[0], p), dot(R[1], p), dot(R[2], p)];
    for (const [mat, g] of this.groups) {
      const h = outMesh.group(mat);
      for (let i = 0; i < g.positions.length; i += 3) {
        h.positions.push(...toLocal(sub(g.positions.slice(i, i + 3), origin)));
        h.normals.push(...toLocal(g.normals.slice(i, i + 3)));
      }
      h.indices.push(...g.indices);
    }
    return outMesh;
  }
}

/** Two unit vectors at right angles to `axis` and to each other. */
function basis(axis) {
  const helper = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(axis, helper));
  return [u, normalize(cross(axis, u))];
}

// ---------- airfoils ----------

/**
 * NACA 4-digit section (camber m, camber position p, thickness t), between chord fractions
 * x0 and x1, as a closed outline [u, v] in chords: upper surface front to back, then lower
 * back to front. A piece that does not reach the leading or trailing edge is closed with a
 * straight face there (the spar, or the nose of a control surface).
 */
function airfoil({ m = 0, p = 0.4, t = 0.12 }, x0 = 0, x1 = 1, count = 14) {
  const yt = (x) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const yc = (x) => (m === 0 ? 0 : x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * x - x * x));
  const xs = Array.from({ length: count }, (_, i) => lerp(x0, x1, (1 - Math.cos((i / (count - 1)) * Math.PI)) / 2));
  const upper = xs.map((x) => [x, yc(x) + Math.max(yt(x), 0.002)]);
  const lower = xs.map((x) => [x, yc(x) - Math.max(yt(x), 0.002)]).reverse();

  // Keep the same point count for every piece, so pieces with different ends can be lofted together.
  return [...upper, ...lower];
}

// ---------- the aircraft ----------

const MATERIALS = {
  white: { color: [0.93, 0.94, 0.95, 1], metallic: 0.1, roughness: 0.32 },
  stripe: { color: [0.13, 0.82, 0.71, 1], metallic: 0.1, roughness: 0.32 }, // SkyBrief cyan
  navy: { color: [0.06, 0.15, 0.3, 1], metallic: 0.1, roughness: 0.32 },
  glass: { color: [0.04, 0.07, 0.11, 1], metallic: 0.5, roughness: 0.06 },
  tire: { color: [0.04, 0.04, 0.045, 1], metallic: 0, roughness: 0.9 },
  metal: { color: [0.62, 0.64, 0.67, 1], metallic: 0.8, roughness: 0.35 },
  dark: { color: [0.09, 0.09, 0.1, 1], metallic: 0.2, roughness: 0.6 },
  propTip: { color: [0.95, 0.78, 0.12, 1], metallic: 0.1, roughness: 0.4 },
};

const nodes = []; // { name, mesh, origin, R (rows), parent }

/**
 * Local axes of an animated node on a hinge, as rows [x, y, z] in model space. x lies along
 * `axisHint` (the hinge line), flipped if needed so that a positive turn moves `testPoint` in
 * the direction `wantVelocity` (right-hand rule: velocity = x × (testPoint − origin)).
 */
function hingeFrame(axisHint, testPoint, origin, wantVelocity) {
  let d = normalize(axisHint);
  const v = cross(d, sub(testPoint, origin));
  if (dot(v, wantVelocity) < 0) d = scale(d, -1);
  // Prefer a local Y close to "up" (or forward when the axis itself is vertical).
  const helper = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  const y = normalize(sub(helper, scale(d, dot(helper, d))));
  const z = cross(d, y);
  return [d, y, z]; // rows of Rᵀ = columns of R
}

function addNode(name, meshInModel, origin, R, parent = null) {
  nodes.push({ name, mesh: meshInModel.localized(origin, R), origin, R, parent });
}

// ----- fuselage -----

// Stations from the spinner back to the tail: z, belly height, roof height, half width (m).
const STATIONS = [
  [2.45, 0.86, 1.36, 0.33],
  [2.25, 0.76, 1.42, 0.44],
  [1.85, 0.7, 1.48, 0.52],
  [1.5, 0.68, 1.56, 0.56],
  [0.9, 0.66, 1.86, 0.57],
  [0.55, 0.66, 2.02, 0.57],
  [-0.3, 0.68, 2.04, 0.57],
  [-0.95, 0.76, 2.0, 0.53],
  [-1.6, 0.88, 1.86, 0.45],
  [-2.4, 1.0, 1.7, 0.36],
  [-3.4, 1.12, 1.62, 0.26],
  [-4.5, 1.24, 1.58, 0.16],
  [-5.3, 1.32, 1.54, 0.08],
  [-5.5, 1.38, 1.5, 0.03],
];

/** Catmull-Rom through the stations, so the fuselage flows instead of kinking. */
function station(t) {
  const n = STATIONS.length - 1;
  const f = Math.min(Math.max(t, 0), 1) * n;
  const i = Math.min(Math.floor(f), n - 1);
  const s = f - i;
  const P = (k) => STATIONS[Math.min(Math.max(k, 0), n)];
  return P(i).map((_, c) => {
    const p0 = P(i - 1)[c], p1 = P(i)[c], p2 = P(i + 1)[c], p3 = P(i + 2)[c];
    return 0.5 * (2 * p1 + (-p0 + p2) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s * s + (-p0 + 3 * p1 - 3 * p2 + p3) * s * s * s);
  });
}

const AROUND = 28;
const ALONG = 44;
const EXPONENT = 2.6; // superellipse: between an ellipse (2) and a rounded box
const se = (c) => Math.sign(c) * Math.abs(c) ** (2 / EXPONENT);
const fuselageRings = [];
const ringZ = [];
for (let i = 0; i <= ALONG; i++) {
  const [z, bottom, top, hw] = station(i / ALONG);
  const yc = (bottom + top) / 2;
  const hh = (top - bottom) / 2;
  ringZ.push(z);
  fuselageRings.push(
    Array.from({ length: AROUND }, (_, j) => {
      const phi = (j / AROUND) * Math.PI * 2; // 0 = roof, π/2 = left side, π = belly
      return [hw * se(Math.sin(phi)), yc + hh * se(Math.cos(phi)), z];
    }),
  );
}

/** Paint scheme of the fuselage: windows, the cheat line, white everywhere else. */
function fuselagePaint(i, j) {
  const z = (ringZ[i] + ringZ[i + 1]) / 2;
  let phi = ((j + 0.5) / AROUND) * Math.PI * 2;
  if (phi > Math.PI) phi = 2 * Math.PI - phi; // same on both sides
  const inZ = (a, b) => z >= a && z <= b;
  if (inZ(0.95, 1.5) && phi < 1.12) return 'glass'; // windshield
  if (inZ(-0.25, 0.85) && phi > 0.4 && phi < 1.15) return 'glass'; // door windows
  if (inZ(-1.2, -0.42) && phi > 0.4 && phi < 1.08) return 'glass'; // rear side windows
  if (inZ(-1.95, -1.15) && phi < 0.42) return 'glass'; // rear window
  if (inZ(-5.1, 2.3) && phi > 1.68 && phi < 1.84) return 'stripe';
  if (inZ(-5.1, 2.3) && phi > 1.84 && phi < 1.96) return 'navy';
  if (inZ(1.55, 2.45) && phi < 0.5) return 'dark'; // anti-glare panel on the cowling
  return 'white';
}

const body = new Mesh();
body.loft(fuselageRings, fuselagePaint);

// ----- wing -----

const NACA2412 = { m: 0.02, p: 0.4, t: 0.12 };
const DIHEDRAL = 1.73 * DEG;
const wingY = (x) => 2.06 + Math.max(0, Math.abs(x) - 0.55) * Math.tan(DIHEDRAL);
const wingChord = (x) => (Math.abs(x) <= 2.6 ? 1.63 : lerp(1.63, 1.12, (Math.abs(x) - 2.6) / 2.9));
const wingLE = (x) => (Math.abs(x) <= 2.6 ? 0.78 : lerp(0.78, 0.66, (Math.abs(x) - 2.6) / 2.9));

/** A point on the wing section at span x, chord fraction u, height v (both in chords). */
const wingPoint = (x, u, v, thickness = 1) => [x, wingY(x) + v * wingChord(x) * thickness, wingLE(x) - u * wingChord(x)];
const wingRing = (x, x0, x1, thickness = 1) => airfoil(NACA2412, x0, x1).map(([u, v]) => wingPoint(x, u, v, thickness));

/** Hinge point of a surface at span x and chord fraction f: on the camber line. */
const wingHinge = (x, f) => wingPoint(x, f, 0.02 * 1.1 * (1 - ((f - 0.4) / 0.6) ** 2) * 0.5 + 0.005);

const FLAP = { from: 0.6, to: 2.6, hinge: 0.7 };
const AILERON = { from: 2.85, to: 5.25, hinge: 0.75 };

for (const side of [1, -1]) {
  const X = (x) => side * x;
  // Fixed wing pieces between and around the moving surfaces.
  const segments = [
    [0, FLAP.from, 1],
    [FLAP.from, FLAP.to, FLAP.hinge],
    [FLAP.to, AILERON.from, 1],
    [AILERON.from, AILERON.to, AILERON.hinge],
    [AILERON.to, 5.42, 1],
  ];
  for (const [a, b, aft] of segments) body.loft([wingRing(X(a), 0, aft), wingRing(X(b), 0, aft)], 'white');
  // Rounded wingtip, in the stripe color.
  body.loft([wingRing(X(5.42), 0, 1), wingRing(X(5.5), 0.04, 0.96, 0.6)], 'stripe');

  // Wing strut: a thin streamlined tube from the fuselage to under the wing.
  const root = [X(0.5), 0.95, 0.1];
  const tip = [X(2.55), wingY(2.55) - 0.1, 0.32];
  const strutRings = [0, 1].map((t) => {
    const c = lerp3(root, tip, t);
    return Array.from({ length: 8 }, (_, j) => {
      const a = (j / 8) * Math.PI * 2;
      const along = normalize(sub(tip, root));
      const side2 = normalize(cross(along, [0, 0, 1]));
      return add(c, add(scale([0, 0, 1], Math.cos(a) * 0.06), scale(side2, Math.sin(a) * 0.02)));
    });
  });
  body.loft(strutRings, 'white');

  // Flap: one node per side, turning about its hinge line.
  const flapMesh = new Mesh();
  flapMesh.loft([wingRing(X(FLAP.from + 0.01), FLAP.hinge, 1), wingRing(X(FLAP.to - 0.01), FLAP.hinge, 1)], 'white');
  const flapA = wingHinge(X(FLAP.from), FLAP.hinge);
  const flapB = wingHinge(X(FLAP.to), FLAP.hinge);
  const flapTE = wingPoint(X(1.6), 1, 0);
  const flapR = hingeFrame(sub(flapB, flapA), flapTE, flapA, [0, -1, 0]);
  addNode(side > 0 ? 'flap_left' : 'flap_right', flapMesh, flapA, flapR);

  const ailMesh = new Mesh();
  ailMesh.loft([wingRing(X(AILERON.from + 0.01), AILERON.hinge, 1), wingRing(X(AILERON.to - 0.01), AILERON.hinge, 1)], 'white');
  const ailA = wingHinge(X(AILERON.from), AILERON.hinge);
  const ailB = wingHinge(X(AILERON.to), AILERON.hinge);
  const ailTE = wingPoint(X(4), 1, 0);
  const ailR = hingeFrame(sub(ailB, ailA), ailTE, ailA, [0, -1, 0]);
  addNode(side > 0 ? 'aileron_left' : 'aileron_right', ailMesh, ailA, ailR);
}

// ----- tail -----

const NACA0009 = { m: 0, t: 0.09 };
// Horizontal stabilizer: chord line at y = 1.46, elevator hinge straight across at z = -5.08.
const STAB_Y = 1.46;
const ELEVATOR_HINGE_Z = -5.08;
const stab = (x) => ({ le: lerp(-4.45, -4.75, Math.abs(x) / 1.73), c: lerp(1.05, 0.72, Math.abs(x) / 1.73) });
const stabRing = (x, x0, x1) => {
  const { le, c } = stab(x);
  return airfoil(NACA0009, x0, x1, 10).map(([u, v]) => [x, STAB_Y + v * c, le - u * c]);
};
const stabHingeFrac = (x) => (stab(x).le - ELEVATOR_HINGE_Z) / stab(x).c;
const elevatorMesh = new Mesh();
for (const side of [1, -1]) {
  body.loft([stabRing(0, 0, stabHingeFrac(0)), stabRing(side * 1.73, 0, stabHingeFrac(1.73))], 'white');
  elevatorMesh.loft([stabRing(0, stabHingeFrac(0), 1), stabRing(side * 1.72, stabHingeFrac(1.73), 1)], 'white');
}
const elevatorH = [0, STAB_Y, ELEVATOR_HINGE_Z];
addNode('elevator', elevatorMesh, elevatorH, hingeFrame([1, 0, 0], [0, STAB_Y, -5.45], elevatorH, [0, -1, 0]));

// Fin and rudder: sections in horizontal planes, rudder hinge leaning back slightly.
const finAt = (y) => {
  const t = (y - 1.42) / (2.72 - 1.42);
  return { le: lerp(-3.95, -5.0, t), c: lerp(1.6, 0.62, t) };
};
const rudderHingeZ = (y) => lerp(-5.05, -5.18, (y - 1.42) / (2.72 - 1.42));
const finRing = (y, x0, x1) => {
  const { le, c } = finAt(y);
  return airfoil(NACA0009, x0, x1, 10).map(([u, v]) => [v * c, y, le - u * c]);
};
const finFrac = (y) => (finAt(y).le - rudderHingeZ(y)) / finAt(y).c;
body.loft([finRing(1.42, 0, finFrac(1.42)), finRing(2.72, 0, finFrac(2.72))], 'white');
// Dorsal fin fairing in front of the fin.
body.loft(
  [
    airfoil(NACA0009, 0, 1, 8).map(([u, v]) => [v * 1.4, 1.6, -2.65 - u * 1.4]),
    airfoil(NACA0009, 0, 1, 8).map(([u, v]) => [v * 0.35, 1.9, -3.7 - u * 0.35]),
  ],
  'white',
);
const rudderMesh = new Mesh();
rudderMesh.loft([finRing(1.36, finFrac(1.42), 1), finRing(2.7, finFrac(2.72), 1)], 'white');
// Tail flash on the rudder.
rudderMesh.box('stripe', [-0.035, 2.25, -5.6], [0.035, 2.45, -5.2]);
const rudderA = [0, 1.36, rudderHingeZ(1.36)];
const rudderB = [0, 2.72, rudderHingeZ(2.72)];
addNode('rudder', rudderMesh, rudderA, hingeFrame(sub(rudderB, rudderA), [0, 2.0, -5.55], rudderA, [-1, 0, 0]));

// ----- landing gear -----

/** A wheel at `center` turning about the left-right axis: tire, hub, and spokes you can see turn. */
function wheel(center, radius, width) {
  const w = new Mesh();
  w.cylinder('tire', center, [1, 0, 0], radius, width, 20, 'dark');
  for (const s of [1, -1]) {
    const face = add(center, [s * (width / 2 + 0.004), 0, 0]);
    w.cylinder('metal', face, [1, 0, 0], radius * 0.55, 0.012, 16);
    // Three navy marks on the hub, so the wheel visibly turns.
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const p = add(face, [s * 0.008, Math.sin(a) * radius * 0.3, Math.cos(a) * radius * 0.3]);
      w.box('navy', sub(p, [0.006, 0.03, 0.03]), add(p, [0.006, 0.03, 0.03]));
    }
  }
  return w;
}

/** Speed fairing ("wheel pant") over the top half of a wheel. */
function fairing(mesh, center, radius) {
  const rings = [];
  const zs = [-2.4, -1.6, -0.6, 0.4, 1.3, 2.0];
  const ws = [0.15, 0.5, 0.82, 0.9, 0.65, 0.12];
  zs.forEach((zf, i) => {
    rings.push(
      Array.from({ length: 12 }, (_, j) => {
        const a = (j / 12) * Math.PI * 2;
        const y = Math.cos(a) * radius * 1.1 * ws[i] + radius * 0.75;
        return [center[0] + Math.sin(a) * 0.16 * ws[i] + 0.0, center[1] + Math.max(y, 0.02), center[2] + zf * radius];
      }),
    );
  });
  mesh.loft(rings, 'white');
}

// Main gear: flat spring-steel legs (in the body) and two wheels (nodes).
const MAIN_R = 0.19;
for (const side of [1, -1]) {
  const hub = [side * 1.27, MAIN_R, 0];
  body.loft(
    [
      [
        [side * 0.45, 0.78, -0.07],
        [side * 0.45, 0.78, 0.07],
        [side * 0.45, 0.7, 0.07],
        [side * 0.45, 0.7, -0.07],
      ],
      [
        [side * 1.17, MAIN_R + 0.06, -0.05],
        [side * 1.17, MAIN_R + 0.06, 0.05],
        [side * 1.17, MAIN_R, 0.05],
        [side * 1.17, MAIN_R, -0.05],
      ],
    ],
    'white',
  );
  fairing(body, hub, MAIN_R);
  const w = wheel(hub, MAIN_R, 0.15);
  addNode(side > 0 ? 'wheel_left' : 'wheel_right', w, hub, hingeFrame([1, 0, 0], add(hub, [0, MAIN_R, 0]), hub, [0, 0, 1]));
}

// Nose gear: steers about its strut; the nose wheel turns inside it.
const NOSE_R = 0.165;
const noseTop = [0, 0.74, 1.68];
const noseHub = [0, NOSE_R, 1.65];
const noseGear = new Mesh();
noseGear.cylinder('metal', [0, (noseTop[1] + NOSE_R + 0.12) / 2, 1.67], [0, 1, 0], 0.035, noseTop[1] - NOSE_R - 0.12, 10);
noseGear.box('metal', [-0.09, NOSE_R + 0.08, 1.6], [0.09, NOSE_R + 0.13, 1.7]); // fork
fairing(noseGear, noseHub, NOSE_R);
const noseR = hingeFrame([0, 1, 0], add(noseTop, [0, 0, 0.4]), noseTop, [-1, 0, 0]);
addNode('nose_gear', noseGear, noseTop, noseR);
addNode('wheel_nose', wheel(noseHub, NOSE_R, 0.12), noseHub, hingeFrame([1, 0, 0], add(noseHub, [0, NOSE_R, 0]), noseHub, [0, 0, 1]), 'nose_gear');

// ----- propeller and spinner -----

const HUB = [0, 1.11, 2.52];
const prop = new Mesh();
// Spinner: a body of revolution from the cowling to a point.
prop.loft(
  [0, 0.25, 0.5, 0.75, 0.92, 1].map((t) => {
    const r = 0.17 * Math.sqrt(Math.max(1 - t * t, 0.0004)) + 0.002;
    return Array.from({ length: 16 }, (_, j) => {
      const a = (j / 16) * Math.PI * 2;
      return [Math.cos(a) * r, HUB[1] + Math.sin(a) * r, HUB[2] - 0.06 + t * 0.34];
    });
  }),
  'white',
);
// Two twisted blades, 0.95 m each, black with yellow tips like the real thing.
for (const s of [1, -1]) {
  const stationsR = [0.12, 0.35, 0.6, 0.85, 0.95];
  const rings = stationsR.map((r) => {
    const chord = lerp(0.13, 0.07, (r - 0.12) / 0.83);
    const twist = lerp(38, 14, (r - 0.12) / 0.83) * DEG; // blade angle falls towards the tip
    return airfoil({ m: 0.04, p: 0.4, t: 0.1 }, 0, 1, 6).map(([u, v]) => {
      const cu = (u - 0.4) * chord;
      const cv = v * chord;
      // In the blade's plane: along X (span), chord in the Y–Z plane, turned by the twist.
      const y = cu * Math.cos(twist) * s;
      const z = -cu * Math.sin(twist) + cv * Math.cos(twist);
      return [0, HUB[1] + s * r, HUB[2] + z].map((c, k) => (k === 0 ? y : c));
    });
  });
  prop.loft(rings.slice(0, 4), 'dark');
  prop.loft(rings.slice(3), 'propTip');
}
addNode('propeller', prop, HUB, hingeFrame([0, 0, 1], add(HUB, [0, 0.5, 0]), HUB, [-1, 0, 0]));

// ---------- glTF writer ----------

const materialNames = Object.keys(MATERIALS);
const gltf = {
  asset: { version: '2.0', generator: 'eNIX Sim C172 builder (scripts/build-c172-model.mjs)' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [],
  meshes: [],
  materials: materialNames.map((name) => ({
    name,
    pbrMetallicRoughness: {
      baseColorFactor: MATERIALS[name].color,
      metallicFactor: MATERIALS[name].metallic,
      roughnessFactor: MATERIALS[name].roughness,
    },
    doubleSided: false,
  })),
  buffers: [],
  bufferViews: [],
  accessors: [],
};

const chunks = [];
let byteLength = 0;
function addView(typed, target) {
  const pad = (4 - (byteLength % 4)) % 4;
  if (pad) {
    chunks.push(new Uint8Array(pad));
    byteLength += pad;
  }
  const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
  gltf.bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength, target });
  chunks.push(bytes);
  byteLength += bytes.byteLength;
  return gltf.bufferViews.length - 1;
}

function addMesh(name, mesh) {
  const primitives = [];
  for (const [material, g] of mesh.groups) {
    const pos = new Float32Array(g.positions);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k]);
        max[k] = Math.max(max[k], pos[i + k]);
      }
    }
    const count = pos.length / 3;
    if (count > 65535) throw new Error(`${name}/${material}: too many vertices for 16-bit indices`);
    gltf.accessors.push({ bufferView: addView(pos, 34962), componentType: 5126, count, type: 'VEC3', min, max });
    const posAcc = gltf.accessors.length - 1;
    gltf.accessors.push({ bufferView: addView(new Float32Array(g.normals), 34962), componentType: 5126, count, type: 'VEC3' });
    const nrmAcc = gltf.accessors.length - 1;
    const idx = new Uint16Array(g.indices);
    gltf.accessors.push({ bufferView: addView(idx, 34963), componentType: 5123, count: idx.length, type: 'SCALAR' });
    primitives.push({ attributes: { POSITION: posAcc, NORMAL: nrmAcc }, indices: gltf.accessors.length - 1, material: materialNames.indexOf(material) });
  }
  gltf.meshes.push({ name, primitives });
  return gltf.meshes.length - 1;
}

/** Quaternion [x, y, z, w] of a rotation matrix given by its columns. */
function quaternion([c0, c1, c2]) {
  const m00 = c0[0], m10 = c0[1], m20 = c0[2];
  const m01 = c1[0], m11 = c1[1], m21 = c1[2];
  const m02 = c2[0], m12 = c2[1], m22 = c2[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return normalize4(q);
}
const normalize4 = (q) => {
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
};

// Root node: the airframe. Moving parts are its children (the nose wheel is a child of the
// nose gear). A node's transform is relative to its parent's frame.
gltf.nodes.push({ name: 'c172', mesh: addMesh('airframe', body), children: [] });
const index = new Map();
for (const n of nodes) {
  // R rows are the node's local axes in model space; as matrix columns they rotate local → model.
  const parent = n.parent ? nodes.find((p) => p.name === n.parent) : null;
  const toParent = (v) => (parent ? [dot(parent.R[0], v), dot(parent.R[1], v), dot(parent.R[2], v)] : v);
  const translation = toParent(parent ? sub(n.origin, parent.origin) : n.origin);
  const cols = n.R.map(toParent); // the node's axes expressed in the parent's frame
  gltf.nodes.push({ name: n.name, mesh: addMesh(n.name, n.mesh), translation, rotation: quaternion(cols) });
  index.set(n.name, gltf.nodes.length - 1);
}
for (const n of nodes) {
  const parentIndex = n.parent ? index.get(n.parent) : 0;
  const p = gltf.nodes[parentIndex];
  (p.children ??= []).push(index.get(n.name));
}
gltf.buffers.push({ byteLength });

const bin = new Uint8Array(byteLength + ((4 - (byteLength % 4)) % 4));
let offset = 0;
for (const c of chunks) {
  bin.set(c, offset);
  offset += c.byteLength;
}
let json = new TextEncoder().encode(JSON.stringify(gltf));
const jsonPad = (4 - (json.byteLength % 4)) % 4;
json = Uint8Array.from([...json, ...Array(jsonPad).fill(0x20)]);
const total = 12 + 8 + json.byteLength + 8 + bin.byteLength;
const glb = new Uint8Array(total);
const view = new DataView(glb.buffer);
view.setUint32(0, 0x46546c67, true); // "glTF"
view.setUint32(4, 2, true);
view.setUint32(8, total, true);
view.setUint32(12, json.byteLength, true);
view.setUint32(16, 0x4e4f534a, true); // "JSON"
glb.set(json, 20);
view.setUint32(20 + json.byteLength, bin.byteLength, true);
view.setUint32(24 + json.byteLength, 0x004e4942, true); // "BIN\0"
glb.set(bin, 28 + json.byteLength);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, glb);
console.log(`Wrote ${out} (${(total / 1024).toFixed(1)} KB, nodes: ${gltf.nodes.map((n) => n.name).join(', ')})`);
