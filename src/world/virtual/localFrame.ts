/**
 * Maps the flight model's positions (latitude, longitude, height above the ellipsoid) and
 * attitude to the virtual world's flat scene. Pure maths with no Babylon.js import, so it can be
 * tested and reused by a later renderer.
 *
 * Scene axes (Babylon.js in right-handed mode, Y up, like glTF):
 *   x = east, y = up, z = south.  (So north is -z, and x × y = z holds.)
 *
 * The world is a flat plane tangent to the Earth at an origin point. Over the tens of kilometers
 * a Cessna covers, the error of ignoring the Earth's curvature is a few meters at the edges,
 * which is invisible on a flat placeholder ground.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Mean Earth radius, m. Enough for a local flat map. */
const EARTH_RADIUS = 6_371_000;

export class LocalFrame {
  private readonly metersPerRadLon: number;

  /**
   * @param latitude  origin latitude, radians
   * @param longitude origin longitude, radians
   * @param height    origin height above the ellipsoid, m: scene y = 0 there
   */
  constructor(
    readonly latitude: number,
    readonly longitude: number,
    readonly height: number,
  ) {
    this.metersPerRadLon = EARTH_RADIUS * Math.cos(latitude);
  }

  /** Scene position of a point given in radians and meters above the ellipsoid. */
  toScene(latitude: number, longitude: number, height: number): Vec3 {
    const north = (latitude - this.latitude) * EARTH_RADIUS;
    const east = (longitude - this.longitude) * this.metersPerRadLon;
    return { x: east, y: height - this.height, z: -north };
  }
}

/** A direction in north-east-down terms turned into scene axes. */
function nedToScene(north: number, east: number, down: number): Vec3 {
  return { x: east, y: -down, z: -north };
}

/**
 * The aircraft's own axes in scene coordinates, from its attitude (radians: heading true and
 * clockwise from north, pitch nose up, roll right wing down). The usual aerospace yaw, pitch,
 * roll sequence.
 */
export function bodyAxes(heading: number, pitch: number, roll: number): { forward: Vec3; right: Vec3; up: Vec3 } {
  const [cy, sy] = [Math.cos(heading), Math.sin(heading)];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
  const forward = nedToScene(cp * cy, cp * sy, -sp);
  const right = nedToScene(sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, sr * cp);
  const down = nedToScene(cr * sp * cy + sr * sy, cr * sp * sy - sr * cy, cr * cp);
  return { forward, right, up: { x: -down.x, y: -down.y, z: -down.z } };
}

/** A point given in the aircraft's frame (forward, left, up; m) moved to the scene. */
export function pointOnAircraft(
  origin: Vec3,
  axes: { forward: Vec3; right: Vec3; up: Vec3 },
  forward: number,
  left: number,
  up: number,
): Vec3 {
  const { forward: f, right: r, up: u } = axes;
  return {
    x: origin.x + f.x * forward - r.x * left + u.x * up,
    y: origin.y + f.y * forward - r.y * left + u.y * up,
    z: origin.z + f.z * forward - r.z * left + u.z * up,
  };
}

/** The scene direction of a heading (radians, true) and pitch (radians, negative = down). */
export function directionFromHeadingPitch(heading: number, pitch: number): Vec3 {
  return nedToScene(Math.cos(pitch) * Math.cos(heading), Math.cos(pitch) * Math.sin(heading), -Math.sin(pitch));
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

export function normalize(a: Vec3): Vec3 {
  const len = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

/** "Up" for a camera looking along `direction`, square to it, with no roll (world up projected). */
export function levelUp(direction: Vec3): Vec3 {
  const worldUp = { x: 0, y: 1, z: 0 };
  const right = cross(direction, worldUp);
  // Looking straight up or down: any horizontal "up" will do; pick north.
  if (Math.hypot(right.x, right.y, right.z) < 1e-6) return { x: 0, y: 0, z: -1 };
  return normalize(cross(normalize(right), direction));
}
