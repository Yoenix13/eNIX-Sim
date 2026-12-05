import { describe, expect, it } from 'vitest';
import { airportGraph, dot, sub, type P } from './airportGraph';
import { buildAirportLighting, LIGHT_COLORS, PAPI_ANGLES } from './airportLights';
import { buildAirportSigns, isOnLeft } from './airportSigns';
import { ENXI_FILE } from './enxi';

const { lights, papi } = buildAirportLighting(ENXI_FILE);
const graph = airportGraph(ENXI_FILE);
const rwy09 = graph.runways.find((r) => r.name === '09/27')!;
/** Distance along 09/27 from the 09 threshold, and across (left of 09 positive). */
const frame = (e: number, n: number) => {
  const v = sub([e, n], rwy09.t0);
  return { s: dot(v, rwy09.d), t: dot(v, [-rwy09.d[1], rwy09.d[0]]) };
};
/** Seen by a pilot travelling along `d`: the lights shining back at them. */
const facing = (d: P) => lights.filter((l) => l.dir && dot(l.dir, d) < -0.9);
const same = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

describe('runway lights on 09/27', () => {
  const landing27 = facing([-rwy09.d[0], -rwy09.d[1]]);
  const onRunway = landing27.filter((l) => {
    const { s, t } = frame(l.e, l.n);
    return s > 0 && s < rwy09.length && Math.abs(t) < 1;
  });

  it('turns the centerline red over the last 300 m and alternates over the last 900 m', () => {
    // Landing on 27 the far end is the 09 threshold (s = 0).
    const byS = onRunway.map((l) => ({ s: frame(l.e, l.n).s, red: same(l.color, LIGHT_COLORS.red) }));
    expect(byS.filter((x) => x.s < 300).every((x) => x.red)).toBe(true);
    expect(byS.filter((x) => x.s > 900).every((x) => !x.red)).toBe(true);
    const middle = byS.filter((x) => x.s > 300 && x.s < 900);
    expect(middle.some((x) => x.red) && middle.some((x) => !x.red)).toBe(true);
    // 15 m apart.
    expect(onRunway.length).toBe(200);
  });

  it('shows yellow edge lights over the last 600 m only', () => {
    const edges = landing27.filter((l) => Math.abs(Math.abs(frame(l.e, l.n).t) - 24) < 0.01);
    for (const l of edges) {
      const yellow = same(l.color, LIGHT_COLORS.yellow);
      expect(yellow).toBe(frame(l.e, l.n).s < 600);
    }
    expect(edges.length).toBe(2 * 51);
  });

  it('shows green to the approach and red to the runway at each threshold', () => {
    const atThreshold09 = lights.filter((l) => Math.abs(frame(l.e, l.n).s + 1.5) < 0.01);
    const green = atThreshold09.filter((l) => same(l.color, LIGHT_COLORS.green));
    const red = atThreshold09.filter((l) => same(l.color, LIGHT_COLORS.red));
    expect(green.length).toBe(16);
    expect(red.length).toBe(16);
    // Green shines west, out to the approach to 09; red east, down the runway.
    for (const l of green) expect(dot(l.dir!, rwy09.d)).toBeLessThan(-0.99);
    for (const l of red) expect(dot(l.dir!, rwy09.d)).toBeGreaterThan(0.99);
  });

  it('lights an approach 900 m out with a crossbar at 300 m and a sequenced flasher', () => {
    const approach09 = lights.filter((l) => frame(l.e, l.n).s < -20 && Math.abs(frame(l.e, l.n).t) < 50);
    const furthest = Math.min(...approach09.map((l) => frame(l.e, l.n).s));
    expect(furthest).toBeCloseTo(-900, 6);
    expect(approach09.filter((l) => Math.abs(frame(l.e, l.n).s + 300) < 0.01 && Math.abs(frame(l.e, l.n).t) > 4).length).toBe(16);
    const flashers = approach09.filter((l) => l.flash);
    expect(flashers.length).toBe(20);
    // The rabbit runs towards the runway: the far flasher fires first.
    const sorted = [...flashers].sort((a, b) => a.flash!.phase - b.flash!.phase);
    expect(frame(sorted[0].e, sorted[0].n).s).toBeLessThan(frame(sorted[1].e, sorted[1].n).s);
  });
});

describe('PAPI', () => {
  it('puts four units on the left of each runway end, highest angle nearest the runway', () => {
    expect(papi.length).toBe(4 * 4);
    const for09 = papi.filter((u) => dot(u.facing, rwy09.d) < -0.99);
    expect(for09.map((u) => u.angleDeg)).toEqual(PAPI_ANGLES);
    for (const u of for09) {
      const { s, t } = frame(u.e, u.n);
      expect(s).toBeCloseTo(400, 6);
      expect(t).toBeGreaterThan(30); // left of runway 09 (north), clear of the 7.5 m shoulder
    }
    // On a 3° path, two units are above the pilot's angle (red) and two below (white).
    expect(PAPI_ANGLES.filter((a) => a > 3).length).toBe(2);
  });
});

describe('taxiway lights', () => {
  const blue = lights.filter((l) => same(l.color, LIGHT_COLORS.blue));

  it('keeps blue lights off the runways and their shoulders', () => {
    expect(blue.length).toBeGreaterThan(100);
    for (const l of blue) {
      const { s, t } = frame(l.e, l.n);
      if (s > -10 && s < rwy09.length + 10) expect(Math.abs(t)).toBeGreaterThan(30);
    }
  });

  it('flashes a pair of yellow guard lights at every holding position, in turn', () => {
    const guards = lights.filter((l) => l.flash && same(l.color, LIGHT_COLORS.yellow));
    expect(guards.length).toBe(2 * graph.holds.length);
    expect(new Set(guards.map((g) => g.flash!.phase))).toEqual(new Set([0, 0.5]));
  });
});

describe('signs', () => {
  const signs = buildAirportSigns(ENXI_FILE);

  it('puts a location and a mandatory sign on the left at every hold', () => {
    for (const hold of graph.holds) {
      const sign = signs.find((s) => s.panels[0].text === hold.taxiway && s.panels[1]?.kind === 'mandatory');
      expect(sign, hold.node).toBeDefined();
      expect(isOnLeft(hold.p, hold.toward, [sign!.e, sign!.n])).toBe(true);
      expect(dot(sign!.facing, hold.toward)).toBeCloseTo(-1, 9);
    }
  });

  it('writes the runway end on the left first, and only the near end at a runway end', () => {
    const mandatory = (taxiway: string) => signs.find((s) => s.panels[0].text === taxiway)!.panels[1].text;
    // Holding north of 09/27 facing south: east (27's threshold) is on the left.
    expect(mandatory('A2')).toBe('27-09');
    expect(mandatory('A1')).toBe('09');
    expect(mandatory('A8')).toBe('27');
    expect(mandatory('B')).toBe('32');
  });

  it('adds the signs the file lists, facing the aircraft coming from `from`', () => {
    const w = signs.find((s) => s.panels[0].text === 'W')!;
    expect(w.panels.map((p) => p.kind)).toEqual(['location', 'direction', 'direction']);
    // Coming south from the apron, the sign faces north.
    expect(w.facing[1]).toBeGreaterThan(0.99);
  });
});
