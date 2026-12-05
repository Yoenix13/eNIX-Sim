import { describe, expect, it } from 'vitest';
import { LocalFrame } from '../virtual/localFrame';
import { buildAirportGeometry, cornerArc, SURFACE_LAYERS } from './airportGeometry';
import { designationFor, gridToMap, mapHeadingDeg, mapToGeo } from './airportLayout';
import { ENXI, ENXI_FILE } from './enxi';
import { ISLAND } from './generateIsland';
import { textStrokes } from './paintFont';

const DEG = Math.PI / 180;

describe('ENXI layout file', () => {
  it('names every runway end for its magnetic heading', () => {
    for (const rwy of ENXI_FILE.runways) {
      const [a, b] = rwy.thresholds.map((t) => gridToMap(ENXI_FILE, t));
      expect(designationFor(mapHeadingDeg(a, b), ENXI_FILE.magneticVariationDeg)).toBe(rwy.ends[0]);
      expect(designationFor(mapHeadingDeg(b, a), ENXI_FILE.magneticVariationDeg)).toBe(rwy.ends[1]);
    }
  });

  it('has the runway lengths of the plan: 09/27 3,000 m and 14/32 1,800 m', () => {
    const lengths = ENXI_FILE.runways.map((r) => {
      const [a, b] = r.thresholds.map((t) => gridToMap(ENXI_FILE, t));
      return Math.hypot(b.e - a.e, b.n - a.n);
    });
    expect(lengths[0]).toBeCloseTo(3000, 0);
    expect(lengths[1]).toBeCloseTo(1800, 0);
  });

  it('only refers to nodes and runways that exist', () => {
    const runways = new Set(ENXI_FILE.runways.map((r) => r.ends.join('/')));
    for (const twy of ENXI_FILE.taxiways) for (const id of twy.path) expect(ENXI_FILE.nodes[id], id).toBeDefined();
    for (const s of ENXI_FILE.stands) expect(ENXI_FILE.nodes[s.node], s.node).toBeDefined();
    for (const node of Object.values(ENXI_FILE.nodes)) {
      if (node.runway) expect(runways.has(node.runway)).toBe(true);
      if (node.hold) expect(runways.has(node.hold)).toBe(true);
    }
  });

  it('keeps every hold short at least 60 m from the runway centerline, off the runway strip', () => {
    for (const node of Object.values(ENXI_FILE.nodes)) {
      if (!node.hold) continue;
      const rwy = ENXI_FILE.runways.find((r) => r.ends.join('/') === node.hold)!;
      const [a, b] = rwy.thresholds;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const distance = Math.abs(dx * (node.y - a[1]) - dy * (node.x - a[0])) / Math.hypot(dx, dy);
      expect(distance).toBeGreaterThanOrEqual(60);
    }
  });

  it('lies on the flat airport plateau of eNIX Island', () => {
    const points = [
      ...ENXI_FILE.runways.flatMap((r) => r.thresholds),
      ...Object.values(ENXI_FILE.nodes).map((n): [number, number] => [n.x, n.y]),
      ...ENXI_FILE.aprons.flatMap((a) => a.polygon),
    ];
    for (const p of points) {
      const m = gridToMap(ENXI_FILE, p);
      const r = Math.hypot(m.e - ISLAND.airport.e, m.n - ISLAND.airport.n);
      expect(r).toBeLessThan(ISLAND.airport.flatRadius - 200);
    }
  });
});

describe('airport grid and map', () => {
  it('turns the grid by its heading: x along it, y to its left', () => {
    const file = { ...ENXI_FILE, grid: { originE: 100, originN: 200, headingDeg: 90 } };
    expect(gridToMap(file, [10, 0])).toEqual({ e: 110, n: expect.closeTo(200, 9) });
    const north = gridToMap(file, [0, 10]);
    expect(north.e).toBeCloseTo(100, 9);
    expect(north.n).toBeCloseTo(210, 9);
  });

  it('converts map points to degrees exactly as the virtual world maps them back', () => {
    const frame = new LocalFrame(ISLAND.origin.latitude * DEG, ISLAND.origin.longitude * DEG, 0);
    const geo = mapToGeo({ e: 1234.5, n: -2345.6 });
    const scene = frame.toScene(geo.latitude * DEG, geo.longitude * DEG, 0);
    expect(scene.x).toBeCloseTo(1234.5, 6);
    expect(scene.z).toBeCloseTo(2345.6, 6);
  });

  it('designates runways by magnetic heading, 01 to 36', () => {
    expect(designationFor(88.5, -1.5)).toBe('09');
    expect(designationFor(268.5, -1.5)).toBe('27');
    expect(designationFor(2, 0)).toBe('36');
    expect(designationFor(358, 4)).toBe('35');
    expect(designationFor(6, 0)).toBe('01');
  });
});

describe('ENXI as an Airport', () => {
  it('has both ends of both runways, and the stands', () => {
    expect(Object.keys(ENXI.runways).sort()).toEqual(['09', '14', '27', '32']);
    expect(ENXI.runways['27'].to.ident).toBe('09');
    expect(Object.keys(ENXI.stands ?? {})).toHaveLength(ENXI_FILE.stands.length);
    expect(ENXI.elevationFt).toBe(656);
  });
});

describe('airport geometry', () => {
  const geometry = buildAirportGeometry(ENXI_FILE);

  it('fills every layer with whole triangles and matching texture coordinates', () => {
    for (const layer of SURFACE_LAYERS) {
      const g = geometry[layer];
      // ENXI is paved everywhere: no grass layer.
      if (layer === 'grass') expect(g.positions.length).toBe(0);
      else expect(g.positions.length, layer).toBeGreaterThan(0);
      expect(g.positions.length % 6).toBe(0);
      expect(g.uvs.length).toBe(g.positions.length);
      expect(g.positions.every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps every triangle edge short (long triangles break depth interpolation)', () => {
    for (const layer of SURFACE_LAYERS) {
      const p = geometry[layer].positions;
      for (let i = 0; i < p.length; i += 6) {
        const edges = [
          Math.hypot(p[i] - p[i + 2], p[i + 1] - p[i + 3]),
          Math.hypot(p[i + 2] - p[i + 4], p[i + 3] - p[i + 5]),
          Math.hypot(p[i + 4] - p[i], p[i + 5] - p[i + 1]),
        ];
        expect(Math.max(...edges)).toBeLessThanOrEqual(40.0001);
      }
    }
  });

  it('paints white only on the runways', () => {
    const p = geometry.white.positions;
    const runways = ENXI_FILE.runways.map((r) => {
      const [a, b] = r.thresholds.map((t) => gridToMap(ENXI_FILE, t));
      return { a, b, half: r.widthM / 2 };
    });
    for (let i = 0; i < p.length; i += 2) {
      const onAny = runways.some(({ a, b, half }) => {
        const [dx, dn] = [b.e - a.e, b.n - a.n];
        const L = Math.hypot(dx, dn);
        const s = ((p[i] - a.e) * dx + (p[i + 1] - a.n) * dn) / L;
        const t = ((p[i] - a.e) * -dn + (p[i + 1] - a.n) * dx) / L;
        return s >= -0.01 && s <= L + 0.01 && Math.abs(t) <= half + 0.01;
      });
      expect(onAny).toBe(true);
    }
  });
});

describe('cornerArc', () => {
  it('joins two lines at a right angle with a quarter circle tangent to both', () => {
    const c = cornerArc([0, 0], [1, 0], [0, 1], 30)!;
    expect(c.tangent).toBeCloseTo(30, 9);
    expect(c.points[0][0]).toBeCloseTo(30, 9);
    expect(c.points[0][1]).toBeCloseTo(0, 9);
    const last = c.points[c.points.length - 1];
    expect(last[0]).toBeCloseTo(0, 9);
    expect(last[1]).toBeCloseTo(30, 9);
    // Every point is 30 m from the centre at (30, 30).
    for (const [x, y] of c.points) expect(Math.hypot(x - 30, y - 30)).toBeCloseTo(30, 6);
  });

  it('gives no curve for a straight line', () => {
    expect(cornerArc([0, 0], [1, 0], [-1, 0], 30)).toBeNull();
  });
});

describe('paint font', () => {
  it('keeps the ink inside the glyph boxes, centered', () => {
    const segs = textStrokes('27', 3, 9, 0.9, 1.5);
    const xs = segs.flatMap((s) => [s.from[0], s.to[0]]);
    const ys = segs.flatMap((s) => [s.from[1], s.to[1]]);
    expect(Math.min(...xs) - 0.45).toBeCloseTo(-3.75, 9);
    expect(Math.max(...xs) + 0.45).toBeCloseTo(3.75, 9);
    expect(Math.min(...ys) - 0.45).toBeCloseTo(0, 9);
    expect(Math.max(...ys) + 0.45).toBeCloseTo(9, 9);
  });
});
