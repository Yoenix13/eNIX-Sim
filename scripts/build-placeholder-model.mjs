// Builds public/models/c172.glb: a simple low-poly Cessna 172 stand-in made of boxes and
// cylinders. It only exists so the sim has something to fly until a real model is added.
//
//   npm run model:placeholder
//
// glTF axes (what Cesium expects): +Z = nose, +Y = up, +X = left wing.
// The origin is on the ground under the main wheels, so "aircraft height = ground height"
// puts the wheels exactly on the runway.
//
// The propeller is its own node named "propeller" so the sim can spin it.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../public/models/c172.glb');

// ---------- tiny geometry kit ----------

/** One mesh being built: flat-shaded triangles grouped by material. */
class MeshBuilder {
  constructor() {
    this.groups = new Map(); // material name -> { positions: [], normals: [], indices: [] }
  }

  group(material) {
    if (!this.groups.has(material)) this.groups.set(material, { positions: [], normals: [], indices: [] });
    return this.groups.get(material);
  }

  /** Adds a flat quad (4 corners in order). The face is turned to point away from `inside`. */
  quad(material, a, b, c, d, inside) {
    const g = this.group(material);
    let n = normalize(cross(sub(b, a), sub(d, a)));
    const center = scale(add(add(a, b), add(c, d)), 0.25);
    let corners = [a, b, c, d];
    if (dot(n, sub(center, inside)) < 0) {
      corners = [a, d, c, b];
      n = scale(n, -1);
    }
    const base = g.positions.length / 3;
    for (const p of corners) {
      g.positions.push(...p);
      g.normals.push(...n);
    }
    g.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * A six-sided solid from two rectangles: `back` and `front`, each [x-, x+, y-, y+] at z.
   * Lets one shape taper (the fuselage) without needing a modelling tool.
   */
  hexa(material, back, front) {
    const [bz, bx0, bx1, by0, by1] = back;
    const [fz, fx0, fx1, fy0, fy1] = front;
    const B = [
      [bx0, by0, bz],
      [bx1, by0, bz],
      [bx1, by1, bz],
      [bx0, by1, bz],
    ];
    const F = [
      [fx0, fy0, fz],
      [fx1, fy0, fz],
      [fx1, fy1, fz],
      [fx0, fy1, fz],
    ];
    const inside = scale([...B, ...F].reduce(add, [0, 0, 0]), 1 / 8);
    this.quad(material, B[0], B[1], B[2], B[3], inside); // back
    this.quad(material, F[0], F[1], F[2], F[3], inside); // front
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(material, B[i], B[j], F[j], F[i], inside);
    }
  }

  /** Axis-aligned box from its center and size. */
  box(material, [cx, cy, cz], [sx, sy, sz]) {
    this.hexa(
      material,
      [cz - sz / 2, cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2],
      [cz + sz / 2, cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2],
    );
  }

  /** A cylinder whose axis runs along X (wheels) or Z (spinner), with `sides` faces. */
  cylinder(material, center, radius, length, axis, sides = 14, tipRadius = radius) {
    const ring = (r, offset) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const u = Math.cos(a) * r;
        const v = Math.sin(a) * r;
        return axis === 'x'
          ? [center[0] + offset, center[1] + u, center[2] + v]
          : [center[0] + u, center[1] + v, center[2] + offset];
      });
    const back = ring(radius, -length / 2);
    const front = ring(tipRadius, length / 2);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(material, back[i], back[j], front[j], front[i], center);
    }
    // End caps as triangle fans (a quad with two equal corners is a triangle).
    const capB = axis === 'x' ? [center[0] - length / 2, center[1], center[2]] : [center[0], center[1], center[2] - length / 2];
    const capF = axis === 'x' ? [center[0] + length / 2, center[1], center[2]] : [center[0], center[1], center[2] + length / 2];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(material, capB, back[i], back[j], back[j], center);
      if (tipRadius > 0.001) this.quad(material, capF, front[i], front[j], front[j], center);
    }
  }
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => {
  const l = Math.hypot(...a) || 1;
  return scale(a, 1 / l);
};

// ---------- the aircraft (meters) ----------
// Real C172: length 8.28 m, span 11.0 m, height 2.72 m.

const MATERIALS = {
  white: [0.92, 0.94, 0.96, 1],
  stripe: [0.21, 0.89, 0.77, 1], // SkyBrief / YOENIX cyan
  navy: [0.08, 0.17, 0.32, 1],
  glass: [0.05, 0.09, 0.16, 1],
  tire: [0.05, 0.05, 0.06, 1],
  metal: [0.55, 0.58, 0.62, 1],
  prop: [0.12, 0.12, 0.13, 1],
};

const body = new MeshBuilder();

// Fuselage, nose to tail, as tapering sections [z, x-, x+, y-, y+].
const sections = [
  [2.55, -0.38, 0.38, 0.75, 1.45], // cowling front
  [1.55, -0.55, 0.55, 0.7, 1.55], // firewall
  [0.3, -0.58, 0.58, 0.72, 2.05], // cabin
  [-1.1, -0.5, 0.5, 0.85, 1.95], // rear cabin
  [-3.2, -0.2, 0.2, 1.15, 1.6], // tail cone
  [-5.4, -0.1, 0.1, 1.3, 1.5], // tail
];
for (let i = 0; i < sections.length - 1; i++) body.hexa('white', sections[i + 1], sections[i]);

// Cheat line along the side, and dark windows.
body.box('stripe', [0, 1.18, -1.6], [1.12, 0.12, 6.2]);
body.box('navy', [0, 1.06, -1.6], [1.1, 0.06, 6.0]);
body.hexa('glass', [1.2, -0.42, 0.42, 1.55, 1.98], [1.6, -0.4, 0.4, 1.5, 1.56]); // windshield
body.box('glass', [0.59, 1.72, 0.15], [0.02, 0.34, 1.6]); // left windows
body.box('glass', [-0.59, 1.72, 0.15], [0.02, 0.34, 1.6]); // right windows

// High wing with slight taper, and struts.
body.hexa('white', [-0.4, -5.5, 5.5, 2.05, 2.17], [1.15, -5.5, 5.5, 2.05, 2.19]);
body.box('stripe', [5.42, 2.12, 0.35], [0.16, 0.14, 1.5]); // wingtip left
body.box('stripe', [-5.42, 2.12, 0.35], [0.16, 0.14, 1.5]); // wingtip right
for (const side of [1, -1]) {
  body.hexa('metal', [0.35, side * 0.55 - 0.04, side * 0.55 + 0.04, 0.9, 0.98], [0.55, side * 2.6 - 0.04, side * 2.6 + 0.04, 2.0, 2.08]);
}

// Tail: horizontal stabilizer and fin.
body.hexa('white', [-5.35, -1.7, 1.7, 1.36, 1.44], [-4.35, -1.7, 1.7, 1.36, 1.46]);
body.hexa('white', [-5.4, -0.06, 0.06, 1.45, 2.7], [-4.1, -0.06, 0.06, 1.45, 1.6]);
body.box('stripe', [0, 2.45, -5.25], [0.14, 0.3, 0.5]);

// Landing gear: nose leg and wheel, main spring legs and wheels. Wheels touch y = 0.
body.box('metal', [0, 0.45, 2.0], [0.08, 0.6, 0.08]);
body.cylinder('tire', [0, 0.19, 2.0], 0.19, 0.14, 'x');
for (const side of [1, -1]) {
  body.hexa('metal', [-0.05, side * 0.55 - 0.05, side * 0.55 + 0.05, 0.75, 0.82], [0.05, side * 1.2 - 0.05, side * 1.2 + 0.05, 0.22, 0.3]);
  body.cylinder('tire', [side * 1.25, 0.21, 0], 0.21, 0.16, 'x');
}

// Spinner sits on the body; the blades are a separate node so they can turn.
body.cylinder('white', [0, 1.1, 2.72], 0.2, 0.36, 'z', 14, 0.03);

const prop = new MeshBuilder();
prop.box('prop', [0, 0.9, 0], [0.12, 0.9, 0.03]);
prop.box('prop', [0, -0.9, 0], [0.12, 0.9, 0.03]);

// ---------- glTF writer ----------

const materialNames = Object.keys(MATERIALS);
const gltf = {
  asset: { version: '2.0', generator: 'eNIX Sim placeholder builder' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [
    { name: 'c172', mesh: 0, children: [1] },
    // Propeller hub position (x, y, z). The sim rotates this node about its local Z axis.
    { name: 'propeller', mesh: 1, translation: [0, 1.1, 2.86] },
  ],
  meshes: [],
  materials: materialNames.map((name) => ({
    name,
    pbrMetallicRoughness: {
      baseColorFactor: MATERIALS[name],
      metallicFactor: name === 'metal' ? 0.6 : 0.05,
      roughnessFactor: name === 'glass' ? 0.15 : 0.6,
    },
  })),
  buffers: [],
  bufferViews: [],
  accessors: [],
};

const chunks = [];
let byteLength = 0;

function addView(typedArray, target) {
  const pad = (4 - (byteLength % 4)) % 4;
  if (pad) {
    chunks.push(new Uint8Array(pad));
    byteLength += pad;
  }
  const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  gltf.bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength, target });
  chunks.push(bytes);
  byteLength += bytes.byteLength;
  return gltf.bufferViews.length - 1;
}

function addMesh(name, builder) {
  const primitives = [];
  for (const [material, g] of builder.groups) {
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
    gltf.accessors.push({ bufferView: addView(pos, 34962), componentType: 5126, count, type: 'VEC3', min, max });
    const posAcc = gltf.accessors.length - 1;
    gltf.accessors.push({ bufferView: addView(new Float32Array(g.normals), 34962), componentType: 5126, count, type: 'VEC3' });
    const nrmAcc = gltf.accessors.length - 1;
    const idx = new Uint16Array(g.indices);
    gltf.accessors.push({ bufferView: addView(idx, 34963), componentType: 5123, count: idx.length, type: 'SCALAR' });
    const idxAcc = gltf.accessors.length - 1;
    primitives.push({
      attributes: { POSITION: posAcc, NORMAL: nrmAcc },
      indices: idxAcc,
      material: materialNames.indexOf(material),
    });
  }
  gltf.meshes.push({ name, primitives });
}

addMesh('body', body);
addMesh('propeller', prop);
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
console.log(`Wrote ${out} (${(total / 1024).toFixed(1)} KB)`);
