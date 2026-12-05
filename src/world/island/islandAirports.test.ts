import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildAirportBuildings } from './airportBuildings';
import { buildAirportGeometry, grassRunwayMarkers, insidePolygon, type P } from './airportGeometry';
import { airportGraph, dot, sub } from './airportGraph';
import { designationFor, gridToMap, mapHeadingDeg, type AirportFile } from './airportLayout';
import { buildAirportLighting } from './airportLights';
import { ISLAND } from './generateIsland';
import { IslandTerrain } from './IslandTerrain';
import { ENXH_FILE, ENXM_FILE, ISLAND_AIRPORT_LIST, ISLAND_AIRPORTS } from './islandAirports';

const terrain = IslandTerrain.fromBytes(gunzipSync(readFileSync(new URL('../../../public/worlds/enix-island/heights.bin.gz', import.meta.url))));
const FT = 0.3048;
const ground = (file: AirportFile, x: number, y: number) => {
  const m = gridToMap(file, [x, y]);
  return terrain.heightAt(m.e, m.n);
};

describe.each(ISLAND_AIRPORTS.map((file) => [file.icao, file] as const))('%s', (_, file) => {
  it('names every runway end for its magnetic heading', () => {
    for (const rwy of file.runways) {
      const [a, b] = rwy.thresholds.map((t) => gridToMap(file, t));
      expect(designationFor(mapHeadingDeg(a, b), file.magneticVariationDeg)).toBe(rwy.ends[0]);
      expect(designationFor(mapHeadingDeg(b, a), file.magneticVariationDeg)).toBe(rwy.ends[1]);
    }
  });

  it('has its runways on the ground at their published elevations, sloped evenly between the ends', () => {
    for (const rwy of file.runways) {
      const [e0, e1] = rwy.thresholdElevationsFt ?? [file.elevationFt, file.elevationFt];
      const [[x0, y0], [x1, y1]] = rwy.thresholds;
      for (let k = 0; k <= 20; k++) {
        const t = k / 20;
        for (const side of [-0.4, 0, 0.4]) {
          // Across the runway too: a sloped runway is level from side to side.
          const along = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
          const dir = [(x1 - x0), (y1 - y0)];
          const length = Math.hypot(dir[0], dir[1]);
          const off = (side * rwy.widthM);
          const x = along[0] - (dir[1] / length) * off;
          const y = along[1] + (dir[0] / length) * off;
          expect(ground(file, x, y), `${rwy.ends.join('/')} at ${Math.round(t * 100)} %`).toBeCloseTo((e0 + (e1 - e0) * t) * FT, 0);
        }
      }
    }
  });

  it('parks its stands on level ground at the airport elevation', () => {
    for (const stand of file.stands) {
      const node = file.nodes[stand.node];
      for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) {
        expect(ground(file, node.x + dx, node.y + dy), `stand ${stand.name}`).toBeCloseTo(file.elevationFt * FT, 0);
      }
    }
  });

  it('keeps its buildings off the runway strips', () => {
    const graph = airportGraph(file);
    // ICAO runway strips: 150 m each side of an instrument runway, 30 m of a short visual one.
    const strip = file.runways.some((r) => r.approach !== 'visual') ? 150 : 30;
    for (const part of buildAirportBuildings(file).parts) {
      for (const rwy of graph.runways) {
        const v = sub([part.e, part.n], rwy.t0);
        const s = dot(v, rwy.d);
        if (s > -60 && s < rwy.length + 60) expect(Math.abs(dot(v, [-rwy.d[1], rwy.d[0]]))).toBeGreaterThan(strip);
      }
    }
  });

  it('has a tower view that sees every stand and both ends of every runway', () => {
    const buildings = buildAirportBuildings(file);
    const eye = gridToMap(file, [file.tower.x, file.tower.y]);
    const h = buildings.gridHeading;
    const ax: P = [Math.sin(h), Math.cos(h)];
    const ay: P = [-Math.cos(h), Math.sin(h)];
    const solid = buildings.parts.filter((p) => p.shape === 'box' && p.material !== 'metal' && p.width > 3);
    // The stands, and each runway end where a flight lines up (40 m in).
    const targets: [string, [number, number]][] = file.stands.map((stand) => [`stand ${stand.name}`, [file.nodes[stand.node].x, file.nodes[stand.node].y]]);
    for (const rwy of file.runways) {
      const [[x0, y0], [x1, y1]] = rwy.thresholds;
      const length = Math.hypot(x1 - x0, y1 - y0);
      const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
      targets.push([`runway ${rwy.ends[0]}`, [x0 + 40 * ux, y0 + 40 * uy]], [`runway ${rwy.ends[1]}`, [x1 - 40 * ux, y1 - 40 * uy]]);
    }
    for (const [name, point] of targets) {
      const target = gridToMap(file, point);
      for (let k = 0.02; k < 0.98; k += 0.01) {
        const v: P = [eye.e + (target.e - eye.e) * k, eye.n + (target.n - eye.n) * k];
        const z = file.tower.heightM + (2 - file.tower.heightM) * k;
        for (const part of solid) {
          const d = sub(v, [part.e, part.n]);
          const inside = Math.abs(dot(d, ax)) < part.width / 2 && Math.abs(dot(d, ay)) < part.depth / 2 && z > part.base && z < part.base + part.height;
          expect(inside, `${name} hidden by a ${part.material} part`).toBe(false);
        }
      }
    }
  });
});

describe('the small airfields', () => {
  it('sit on the ground the island generator graded for them', () => {
    for (const file of [ENXH_FILE, ENXM_FILE]) {
      const field = ISLAND.airfields.find((f) => f.icao === file.icao)!;
      expect(field).toBeDefined();
      expect([file.grid.originE, file.grid.originN, file.grid.headingDeg]).toEqual([field.e, field.n, field.headingDeg]);
      // Every runway, apron and building corner lies on the graded strip (the grid is the strip's frame).
      const points: [number, number][] = [
        ...file.runways.flatMap((r) => r.thresholds),
        ...file.aprons.flatMap((a) => a.polygon),
        ...file.buildings.flatMap((b) => [[b.x - b.width / 2, b.y], [b.x + b.width / 2, b.y + b.depth]] as [number, number][]),
      ];
      const [u0, u1] = [field.profileFt[0][0], field.profileFt[field.profileFt.length - 1][0]];
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(u0);
        expect(x).toBeLessThanOrEqual(u1);
        expect(Math.abs(y)).toBeLessThanOrEqual(field.halfWidth);
      }
    }
  });

  it('are unlit and have no control tower', () => {
    for (const file of [ENXH_FILE, ENXM_FILE]) {
      expect(buildAirportLighting(file).lights).toEqual([]);
      expect(buildAirportBuildings(file).parts.some((p) => p.material === 'towerGlass')).toBe(false);
    }
  });

  it('gives the altiport a 600 m runway climbing at 10 % towards the mountain', () => {
    const rwy = ENXM_FILE.runways[0];
    const [a, b] = rwy.thresholds.map((t) => gridToMap(ENXM_FILE, t));
    const length = Math.hypot(b.e - a.e, b.n - a.n);
    const [low, high] = rwy.thresholdElevationsFt!;
    expect(length).toBeCloseTo(600, 0);
    expect(((high - low) * FT) / length).toBeCloseTo(0.1, 2);
    // The mountain's peak is beyond the upper end.
    expect(Math.hypot(ISLAND.mountain.e - b.e, ISLAND.mountain.n - b.n)).toBeLessThan(Math.hypot(ISLAND.mountain.e - a.e, ISLAND.mountain.n - a.n));
  });

  it('draws the hills strip as mown grass with white markers, and no paint', () => {
    const geometry = buildAirportGeometry(ENXH_FILE);
    expect(geometry.grass.positions.length).toBeGreaterThan(0);
    for (const layer of ['runway', 'white', 'yellow', 'taxiway'] as const) expect(geometry[layer].positions.length, layer).toBe(0);
    const markers = grassRunwayMarkers(ENXH_FILE);
    // About every 90 m along both edges of 800 m, and three across each end.
    expect(markers.length).toBe(2 * 10 + 6);
    expect(grassRunwayMarkers(ENXM_FILE)).toEqual([]);
  });

  it('can be started from: runways and stands as airports', () => {
    expect(ISLAND_AIRPORT_LIST.map((a) => a.icao)).toEqual(['ENXI', 'ENXH', 'ENXM']);
    const enxm = ISLAND_AIRPORT_LIST[2];
    expect(enxm.runways['08'].from.elevationFt).toBe(3190);
    expect(enxm.runways['26'].from.elevationFt).toBe(3387);
    expect(Object.keys(enxm.stands ?? {})).toEqual(['1', '2', '3']);
  });
});

describe('insidePolygon', () => {
  it('tells inside from outside', () => {
    const square: P[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(insidePolygon([5, 5], square)).toBe(true);
    expect(insidePolygon([11, 5], square)).toBe(false);
  });
});
