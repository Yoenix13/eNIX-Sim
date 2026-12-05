import { describe, expect, it } from 'vitest';
import { airportGraph, dot, sub } from './airportGraph';
import { buildAirportBuildings, buildingShadows, convexHull } from './airportBuildings';
import { gridToMap } from './airportLayout';
import { ENXI_FILE } from './enxi';

const buildings = buildAirportBuildings(ENXI_FILE);
const graph = airportGraph(ENXI_FILE);

describe('ENXI buildings', () => {
  it('builds the terminal, three hangars, the fuel station and the tower', () => {
    const count = (m: string) => buildings.parts.filter((p) => p.material === m).length;
    expect(count('hangarDoor')).toBe(3);
    expect(count('towerGlass')).toBe(1);
    expect(count('glass')).toBe(2); // concourse and main hall
    expect(buildings.nameBoards[0].text).toBe('eNIX International');
  });

  it('puts the tower cab around the tower view eye', () => {
    const cab = buildings.parts.find((p) => p.material === 'towerGlass')!;
    const eye = ENXI_FILE.tower.heightM;
    expect(cab.base).toBeLessThan(eye);
    expect(cab.base + cab.height).toBeGreaterThan(eye + 1);
    const at = gridToMap(ENXI_FILE, [ENXI_FILE.tower.x, ENXI_FILE.tower.y]);
    expect(Math.hypot(cab.e - at.e, cab.n - at.n)).toBeLessThan(1e-9);
  });

  it('parks a jet bridge at every large stand, high enough for a small aircraft to pass under', () => {
    const large = ENXI_FILE.stands.filter((s) => s.size === 'large');
    const tunnels = buildings.parts.filter((p) => p.material === 'metal' && p.width === 3 && p.base > 3);
    expect(tunnels.length).toBe(large.length);
    for (const t of tunnels) expect(t.base).toBeGreaterThan(3);
  });

  it('keeps every building off the runways, taxiways and their strips', () => {
    for (const part of buildings.parts) {
      for (const rwy of graph.runways) {
        const v = sub([part.e, part.n], rwy.t0);
        const s = dot(v, rwy.d);
        const t = Math.abs(dot(v, [-rwy.d[1], rwy.d[0]]));
        if (s > -60 && s < rwy.length + 60) expect(t).toBeGreaterThan(150);
      }
      for (const edge of graph.edges.filter((e) => e.width > 0)) {
        const d = sub(edge.pb, edge.pa);
        const length = Math.hypot(d[0], d[1]);
        const u: [number, number] = [d[0] / length, d[1] / length];
        const s = Math.max(0, Math.min(length, dot(sub([part.e, part.n], edge.pa), u)));
        const closest = [edge.pa[0] + u[0] * s, edge.pa[1] + u[1] * s];
        expect(Math.hypot(part.e - closest[0], part.n - closest[1])).toBeGreaterThan(edge.width / 2 + 20);
      }
    }
  });
});

describe('building shadows', () => {
  it('fall away from the sun, longer for taller parts', () => {
    // Sun in the south-east, 45° up: shadows go north-west by their height.
    const toSun = { x: Math.SQRT1_2 * Math.SQRT1_2, y: Math.SQRT1_2, z: Math.SQRT1_2 * Math.SQRT1_2 };
    const shadows = buildingShadows(buildings, toSun);
    expect(shadows.length).toBe(buildings.parts.length);
    const towerIndex = buildings.parts.findIndex((p) => p.material === 'towerGlass');
    const tower = buildings.parts[towerIndex];
    const far = shadows[towerIndex].reduce((best, p) => Math.max(best, Math.hypot(p[0] - tower.e, p[1] - tower.n)), 0);
    // The cab top is about 32 m up: its shadow reaches about 32 m away (plus the cab's radius).
    expect(far).toBeGreaterThan(32);
    expect(far).toBeLessThan(40);
    const centroid = shadows[towerIndex].reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]).map((v) => v / shadows[towerIndex].length);
    expect(centroid[0]).toBeLessThan(tower.e); // west
    expect(centroid[1]).toBeGreaterThan(tower.n); // north
  });

  it('wraps points in an anticlockwise convex hull', () => {
    const hull = convexHull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2], [1, 0.5]]);
    expect(hull).toEqual([[0, 0], [2, 0], [2, 2], [0, 2]]);
  });
});

describe('the tower view', () => {
  it('sees every stand over the buildings', () => {
    const eye = gridToMap(ENXI_FILE, [ENXI_FILE.tower.x, ENXI_FILE.tower.y]);
    const eyeHeight = ENXI_FILE.tower.heightM;
    const h = buildings.gridHeading;
    const ax: [number, number] = [Math.sin(h), Math.cos(h)];
    const ay: [number, number] = [-Math.cos(h), Math.sin(h)];
    const solid = buildings.parts.filter((p) => p.shape === 'box' && p.material !== 'metal' && p.width > 3);
    for (const stand of ENXI_FILE.stands) {
      const node = ENXI_FILE.nodes[stand.node];
      const target = gridToMap(ENXI_FILE, [node.x, node.y]);
      // March along the line of sight to a point 2 m over the stand.
      for (let k = 0.02; k < 0.98; k += 0.01) {
        const e = eye.e + (target.e - eye.e) * k;
        const n = eye.n + (target.n - eye.n) * k;
        const z = eyeHeight + (2 - eyeHeight) * k;
        for (const part of solid) {
          const v: [number, number] = [e - part.e, n - part.n];
          const inside = Math.abs(dot(v, ax)) < part.width / 2 && Math.abs(dot(v, ay)) < part.depth / 2 && z > part.base && z < part.base + part.height;
          expect(inside, `stand ${stand.name} hidden by a ${part.material} part`).toBe(false);
        }
      }
    }
  });
});
