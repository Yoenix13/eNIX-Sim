/**
 * Minimal 3D vector and quaternion helpers for the physics.
 *
 * Frames used by the flight model:
 *  - NED (world):  x = north, y = east, z = down. A flat local frame around the aircraft.
 *  - Body:         x = nose, y = right wing, z = belly. Fixed to the airframe.
 * The attitude quaternion turns body-frame vectors into NED vectors.
 */

export type Vec3 = [number, number, number];
/** Quaternion [w, x, y, z]. */
export type Quat = [number, number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), max);

/** Moves `current` towards `target` by at most `maxDelta`. */
export function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  return Math.max(current - maxDelta, target);
}

/** Wraps an angle into [0, 2π). */
export function wrap2Pi(a: number): number {
  const t = a % (Math.PI * 2);
  return t < 0 ? t + Math.PI * 2 : t;
}

/** Quaternion from aerospace Euler angles (yaw ψ, then pitch θ, then roll φ). */
export function quatFromEuler(heading: number, pitch: number, roll: number): Quat {
  const cy = Math.cos(heading / 2);
  const sy = Math.sin(heading / 2);
  const cp = Math.cos(pitch / 2);
  const sp = Math.sin(pitch / 2);
  const cr = Math.cos(roll / 2);
  const sr = Math.sin(roll / 2);
  return [
    cr * cp * cy + sr * sp * sy,
    sr * cp * cy - cr * sp * sy,
    cr * sp * cy + sr * cp * sy,
    cr * cp * sy - sr * sp * cy,
  ];
}

/** Euler angles { heading, pitch, roll } from a body→NED quaternion. */
export function eulerFromQuat(q: Quat): { heading: number; pitch: number; roll: number } {
  const [w, x, y, z] = q;
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  const pitch = Math.asin(clamp(2 * (w * y - z * x), -1, 1));
  const heading = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return { heading: wrap2Pi(heading), pitch, roll };
}

/** Rotates a body-frame vector into the NED frame. */
export function bodyToNed(q: Quat, v: Vec3): Vec3 {
  const [w, x, y, z] = q;
  const qv: Vec3 = [x, y, z];
  const t = scale(cross(qv, v), 2);
  return add(add(v, scale(t, w)), cross(qv, t));
}

/** Rotates an NED vector into the body frame (the inverse rotation). */
export function nedToBody(q: Quat, v: Vec3): Vec3 {
  return bodyToNed([q[0], -q[1], -q[2], -q[3]], v);
}

/** Integrates body angular rates ω = [p, q, r] (rad/s) over dt and renormalizes. */
export function integrateQuat(q: Quat, omega: Vec3, dt: number): Quat {
  const [w, x, y, z] = q;
  const [p, qq, r] = omega;
  const nw = w + 0.5 * dt * (-x * p - y * qq - z * r);
  const nx = x + 0.5 * dt * (w * p + y * r - z * qq);
  const ny = y + 0.5 * dt * (w * qq + z * p - x * r);
  const nz = z + 0.5 * dt * (w * r + x * qq - y * p);
  const n = Math.hypot(nw, nx, ny, nz);
  return [nw / n, nx / n, ny / n, nz / n];
}
