/**
 * Low-poly tree shapes, renderer-free: positions, normals, vertex colours and triangles of a tree
 * one meter tall standing at the origin (x east, y up, z south, like the Babylon.js scene). The
 * forest scales each copy to its own height and crown width and turns it about y.
 *
 * Two kinds (a conifer of stacked jagged cones, a broadleaf tree of lumpy crown blobs), each in
 * two levels of detail: `near` (about 80–150 triangles, for the trees around the camera) and
 * `far` (12–30 triangles, the same silhouette, for the woods further away).
 *
 * Colours are linear and carry the foliage's green and its self-shading (darker low in the crown
 * and on its underside); each copy multiplies them by its own tint.
 *
 * Triangles are built counter-clockwise seen from outside, then flipped: Babylon.js draws
 * clockwise faces as front faces, in its right-handed mode too (see terrainMesh.ts).
 */
export interface TreeMesh {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
}

export type TreeDetail = 'near' | 'far';

type V3 = [number, number, number];

class Builder {
  readonly mesh: TreeMesh = { positions: [], normals: [], colors: [], indices: [] };

  vertex(p: V3, normal: V3, color: V3): number {
    const m = this.mesh;
    const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    m.positions.push(p[0], p[1], p[2]);
    m.normals.push(normal[0] / len, normal[1] / len, normal[2] / len);
    m.colors.push(color[0], color[1], color[2], 1);
    return m.positions.length / 3 - 1;
  }

  /** A triangle, counter-clockwise seen from outside. */
  tri(a: number, b: number, c: number): void {
    this.mesh.indices.push(a, b, c);
  }

  /** Flips every triangle to Babylon.js's clockwise front faces. */
  finish(): TreeMesh {
    const ix = this.mesh.indices;
    for (let k = 0; k < ix.length; k += 3) [ix[k + 1], ix[k + 2]] = [ix[k + 2], ix[k + 1]];
    return this.mesh;
  }
}

/** Repeatable pseudo-random number in [0, 1) for small integers. */
function rand(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const scale = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const BARK: V3 = [0.11, 0.075, 0.05];
const CONIFER_DARK: V3 = [0.018, 0.04, 0.022];
const CONIFER_LIGHT: V3 = [0.05, 0.085, 0.038];
const LEAF_DARK: V3 = [0.03, 0.06, 0.018];
const LEAF_LIGHT: V3 = [0.1, 0.16, 0.045];

/** A trunk: an open tapered tube of `sides` faces from y0 to y1. */
function trunk(b: Builder, sides: number, r0: number, r1: number, y0: number, y1: number): void {
  const base = b.mesh.positions.length / 3;
  for (let s = 0; s <= sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    const c = Math.cos(a);
    const z = Math.sin(a);
    b.vertex([c * r0, y0, z * r0], [c, 0.1, z], BARK);
    b.vertex([c * r1, y1, z * r1], [c, 0.1, z], scale(BARK, 0.8));
  }
  for (let s = 0; s < sides; s++) {
    const k = base + s * 2;
    // Seen from outside, going round the +y axis from +x towards +z is clockwise, so this order is
    // counter-clockwise outside: bottom k, top k+1, next bottom k+2.
    b.tri(k, k + 1, k + 2);
    b.tri(k + 2, k + 1, k + 3);
  }
}

/**
 * One cone of a conifer's crown: a jagged ring of branch tips at `y0` (radius `r`, each tip a
 * little in or out, some drooping) rising to the apex at `y1`, and a shallow underside cone so
 * the crown is closed and dark below.
 */
function cone(b: Builder, sides: number, r: number, y0: number, y1: number, seed: number, dark: V3, light: V3): void {
  const h = y1 - y0;
  const ring: { p: V3; n: V3 }[] = [];
  for (let s = 0; s < sides; s++) {
    const a = ((s + 0.5 * rand(seed, s)) / sides) * Math.PI * 2;
    const rr = r * (0.82 + 0.3 * rand(seed + 1, s));
    const droop = h * 0.08 * rand(seed + 2, s);
    const c = Math.cos(a);
    const z = Math.sin(a);
    ring.push({ p: [c * rr, y0 - droop, z * rr], n: [c * h, rr, z * h] });
  }
  // Sides: each face has its own apex vertex so the shading stays smooth around the cone.
  for (let s = 0; s < sides; s++) {
    const p = ring[s];
    const q = ring[(s + 1) % sides];
    const i0 = b.vertex(p.p, p.n, dark);
    const i1 = b.vertex(q.p, q.n, dark);
    const mid: V3 = [p.n[0] + q.n[0], p.n[1] + q.n[1] * 1.6, p.n[2] + q.n[2]];
    const top = b.vertex([0, y1, 0], mid, light);
    b.tri(i0, top, i1);
  }
  // Underside: up to a point a little above the ring's center, in shadow.
  const under = b.vertex([0, y0 + h * 0.18, 0], [0, -1, 0], scale(dark, 0.5));
  for (let s = 0; s < sides; s++) {
    const p = ring[s];
    const q = ring[(s + 1) % sides];
    const i0 = b.vertex(p.p, [p.n[0], -h, p.n[2]], scale(dark, 0.6));
    const i1 = b.vertex(q.p, [q.n[0], -h, q.n[2]], scale(dark, 0.6));
    b.tri(i0, i1, under);
  }
}

/**
 * A lumpy blob of leaves: a sphere of `segments` × `rings` stretched to `radii`, each vertex pushed
 * in or out a little. Normals point away from the center (soft, like foliage) and the colour
 * darkens towards the bottom, where the crown shades itself.
 */
function blob(b: Builder, center: V3, radii: V3, segments: number, rings: number, seed: number): void {
  const base = b.mesh.positions.length / 3;
  const shade = (ny: number) => mix(LEAF_DARK, LEAF_LIGHT, Math.min(1, Math.max(0, 0.5 + 0.6 * ny)));
  // Poles.
  b.vertex([center[0], center[1] + radii[1], center[2]], [0, 1, 0], LEAF_LIGHT);
  for (let r = 1; r < rings; r++) {
    const phi = (r / rings) * Math.PI;
    for (let s = 0; s < segments; s++) {
      const theta = ((s + (r % 2) * 0.5) / segments) * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      const lump = 0.84 + 0.3 * rand(seed + r, s);
      b.vertex([center[0] + nx * radii[0] * lump, center[1] + ny * radii[1] * lump, center[2] + nz * radii[2] * lump], [nx, ny, nz], shade(ny));
    }
  }
  const bottom = b.vertex([center[0], center[1] - radii[1] * 0.85, center[2]], [0, -1, 0], scale(LEAF_DARK, 0.6));
  const at = (r: number, s: number) => base + 1 + (r - 1) * segments + (((s % segments) + segments) % segments);
  // Top cap. Seen from above (outside), increasing theta (x towards +z) runs clockwise, so
  // pole → next → current is counter-clockwise from outside.
  for (let s = 0; s < segments; s++) b.tri(base, at(1, s + 1), at(1, s));
  // Bands between rings (alternate rings are offset by half a segment).
  for (let r = 1; r < rings - 1; r++) {
    for (let s = 0; s < segments; s++) {
      if (r % 2 === 0) {
        b.tri(at(r, s), at(r, s + 1), at(r + 1, s));
        b.tri(at(r, s + 1), at(r + 1, s + 1), at(r + 1, s));
      } else {
        b.tri(at(r, s), at(r + 1, s + 1), at(r + 1, s));
        b.tri(at(r, s), at(r, s + 1), at(r + 1, s + 1));
      }
    }
  }
  for (let s = 0; s < segments; s++) b.tri(bottom, at(rings - 1, s), at(rings - 1, s + 1));
}

/** A spruce-like conifer: a slim trunk and stacked jagged cones, widest at the bottom. */
export function coniferMesh(detail: TreeDetail): TreeMesh {
  const b = new Builder();
  if (detail === 'far') {
    cone(b, 6, 0.21, 0.12, 1, 7, CONIFER_DARK, CONIFER_LIGHT);
    return b.finish();
  }
  trunk(b, 5, 0.022, 0.01, -0.02, 0.3);
  const tiers = 4;
  for (let k = 0; k < tiers; k++) {
    const y0 = 0.14 + k * 0.2;
    const top = k === tiers - 1 ? 1 : y0 + 0.36;
    const r = 0.24 * (1 - k * 0.19);
    // Lower tiers are darker: the crown above shades them.
    const dark = scale(CONIFER_DARK, 0.75 + 0.1 * k);
    cone(b, 9, r, y0, top, 13 + k * 5, dark, CONIFER_LIGHT);
  }
  return b.finish();
}

/** A broadleaf tree (oak, beech): a short trunk under a broad crown of three lumpy blobs. */
export function broadleafMesh(detail: TreeDetail): TreeMesh {
  const b = new Builder();
  if (detail === 'far') {
    trunk(b, 3, 0.04, 0.03, -0.02, 0.4);
    blob(b, [0, 0.62, 0], [0.36, 0.38, 0.36], 6, 3, 3);
    return b.finish();
  }
  trunk(b, 6, 0.035, 0.02, -0.02, 0.5);
  blob(b, [0, 0.68, 0], [0.34, 0.32, 0.34], 9, 6, 3);
  blob(b, [0.17, 0.5, 0.1], [0.22, 0.19, 0.22], 7, 4, 11);
  blob(b, [-0.12, 0.52, -0.15], [0.21, 0.18, 0.21], 7, 4, 19);
  return b.finish();
}
