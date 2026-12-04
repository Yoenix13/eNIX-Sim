import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMATED_NODES, MAIN_WHEEL_RADIUS, NOSE_WHEEL_RADIUS, type AnimatedNode } from './surfaces';

/**
 * Checks public/models/c172.glb against the node contract the animation relies on: every
 * moving part is there, and turning it about its local X axis by a positive angle moves it
 * the right way. Catches a model rebuilt with a flipped hinge.
 */

type Quat = [number, number, number, number];
type Vec3 = [number, number, number];
interface GltfNode {
  name: string;
  translation?: Vec3;
  rotation?: Quat;
  children?: number[];
}

const glb = readFileSync(new URL('../../public/models/c172.glb', import.meta.url));
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8')) as { nodes: GltfNode[] };

function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  // v + 2w(q×v) + 2 q×(q×v)
  const t: Vec3 = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [
    v[0] + w * t[0] + (y * t[2] - z * t[1]),
    v[1] + w * t[1] + (z * t[0] - x * t[2]),
    v[2] + w * t[2] + (x * t[1] - y * t[0]),
  ];
}

/** Placement of a node in model space (the root node has no transform). */
function placement(name: string): { origin: Vec3; axisX: Vec3 } {
  const chain: GltfNode[] = [];
  let index = gltf.nodes.findIndex((n) => n.name === name);
  while (index > 0) {
    chain.unshift(gltf.nodes[index]);
    index = gltf.nodes.findIndex((n) => n.children?.includes(index));
  }
  let origin: Vec3 = [0, 0, 0];
  let axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const node of chain) {
    const t = node.translation ?? [0, 0, 0];
    const q = node.rotation ?? [0, 0, 0, 1];
    // origin += axes · t ; axes = axes · R(q)
    origin = [0, 1, 2].map((k) => origin[k] + axes[0][k] * t[0] + axes[1][k] * t[1] + axes[2][k] * t[2]) as Vec3;
    axes = axes.map((_, i) => {
      const local = rotate(q, i === 0 ? [1, 0, 0] : i === 1 ? [0, 1, 0] : [0, 0, 1]);
      return [0, 1, 2].map((k) => axes[0][k] * local[0] + axes[1][k] * local[1] + axes[2][k] * local[2]) as Vec3;
    });
  }
  return { origin, axisX: axes[0] };
}

// glTF axes of the model: +X left wing, +Y up, +Z nose. By the right-hand rule, the axis a
// positive turn must be about:
const EXPECTED_AXIS: Record<AnimatedNode, Vec3> = {
  aileron_left: [-1, 0, 0], // pointing right: trailing edge (aft) swings down
  aileron_right: [-1, 0, 0],
  flap_left: [-1, 0, 0],
  flap_right: [-1, 0, 0],
  elevator: [-1, 0, 0],
  rudder: [0, 1, 0], // pointing up (leaning back with the hinge): trailing edge swings right
  nose_gear: [0, -1, 0], // pointing down: the front of the wheel swings right
  wheel_nose: [1, 0, 0], // pointing left: the top of the tyre rolls forward
  wheel_left: [1, 0, 0],
  wheel_right: [1, 0, 0],
  propeller: [0, 0, 1], // pointing forward: clockwise seen from the cockpit
};

describe('c172.glb node contract', () => {
  it('stays small enough to load quickly', () => {
    expect(glb.byteLength).toBeLessThan(1024 * 1024);
  });

  it.each(ANIMATED_NODES)('%s turns the right way about its local X axis', (name) => {
    const { axisX } = placement(name);
    const want = EXPECTED_AXIS[name];
    const alignment = axisX[0] * want[0] + axisX[1] * want[1] + axisX[2] * want[2];
    // Hinge lines follow the real taper, dihedral and sweep, so allow some angle (cos 25°).
    expect(alignment).toBeGreaterThan(0.9);
  });

  it('puts the parts where they are on a 172', () => {
    const at = (name: string) => placement(name).origin;
    expect(at('aileron_left')[0]).toBeGreaterThan(2.5); // left wing is +X
    expect(at('aileron_right')[0]).toBeLessThan(-2.5);
    expect(at('elevator')[2]).toBeLessThan(-4.5); // tail aft of the main wheels
    expect(at('propeller')[2]).toBeGreaterThan(2.3); // nose ahead
    // Wheel hubs one tyre radius above the ground, which is the model's origin.
    expect(at('wheel_left')[1]).toBeCloseTo(MAIN_WHEEL_RADIUS, 3);
    expect(at('wheel_right')[1]).toBeCloseTo(MAIN_WHEEL_RADIUS, 3);
    expect(at('wheel_nose')[1]).toBeCloseTo(NOSE_WHEEL_RADIUS, 3);
    expect(Math.abs(at('wheel_left')[2])).toBeLessThan(0.01); // main wheels on the origin line
    expect(at('wheel_nose')[2]).toBeCloseTo(1.65, 1); // 1.65 m wheelbase
  });
});
