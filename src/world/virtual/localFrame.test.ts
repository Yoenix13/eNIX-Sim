import { describe, expect, it } from 'vitest';
import { bodyAxes, directionFromHeadingPitch, levelUp, LocalFrame, pointOnAircraft, type Vec3 } from './localFrame';

const DEG = Math.PI / 180;

function close(a: Vec3, b: Vec3, digits = 9): void {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
}

describe('LocalFrame', () => {
  const frame = new LocalFrame(33 * DEG, -7.5 * DEG, 200);

  it('puts the origin at the scene origin', () => {
    close(frame.toScene(33 * DEG, -7.5 * DEG, 200), { x: 0, y: 0, z: 0 });
  });

  it('maps north to -z, east to +x and height to +y, in meters', () => {
    const north = frame.toScene(33 * DEG + 1000 / 6_371_000, -7.5 * DEG, 200);
    close(north, { x: 0, y: 0, z: -1000 }, 6);
    const east = frame.toScene(33 * DEG, -7.5 * DEG + 1000 / (6_371_000 * Math.cos(33 * DEG)), 250);
    close(east, { x: 1000, y: 50, z: 0 }, 6);
  });
});

describe('bodyAxes', () => {
  it('points the nose north at heading 0 and east at heading 90°, level', () => {
    const n = bodyAxes(0, 0, 0);
    close(n.forward, { x: 0, y: 0, z: -1 });
    close(n.right, { x: 1, y: 0, z: 0 });
    close(n.up, { x: 0, y: 1, z: 0 });
    close(bodyAxes(90 * DEG, 0, 0).forward, { x: 1, y: 0, z: 0 });
  });

  it('raises the nose with positive pitch and lowers the right wing with positive roll', () => {
    expect(bodyAxes(0, 10 * DEG, 0).forward.y).toBeGreaterThan(0);
    expect(bodyAxes(0, 0, 20 * DEG).right.y).toBeLessThan(0);
  });

  it('keeps the axes square and of unit length', () => {
    const a = bodyAxes(1.1, 0.3, -0.7);
    const dot = (p: Vec3, q: Vec3) => p.x * q.x + p.y * q.y + p.z * q.z;
    expect(dot(a.forward, a.right)).toBeCloseTo(0, 12);
    expect(dot(a.forward, a.up)).toBeCloseTo(0, 12);
    expect(dot(a.up, a.up)).toBeCloseTo(1, 12);
  });
});

describe('camera helpers', () => {
  it('finds a point on the aircraft (forward, left, up)', () => {
    const p = pointOnAircraft({ x: 10, y: 0, z: 0 }, bodyAxes(0, 0, 0), 2, 1, 3);
    close(p, { x: 9, y: 3, z: -2 });
  });

  it('turns heading and pitch into a look direction', () => {
    close(directionFromHeadingPitch(90 * DEG, 0), { x: 1, y: 0, z: 0 });
    expect(directionFromHeadingPitch(0, -10 * DEG).y).toBeLessThan(0);
  });

  it('gives a level camera an upright "up"', () => {
    close(levelUp({ x: 0, y: 0, z: -1 }), { x: 0, y: 1, z: 0 });
    const up = levelUp(directionFromHeadingPitch(0.4, -0.5));
    expect(up.y).toBeGreaterThan(0);
    close(levelUp({ x: 0, y: -1, z: 0 }), { x: 0, y: 0, z: -1 });
  });
});
