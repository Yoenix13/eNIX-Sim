import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Vec3 } from './localFrame';

/** Plain {x, y, z} (from the renderer-free maths) to a Babylon.js vector. */
export function v3(p: Vec3, result = new Vector3()): Vector3 {
  return result.set(p.x, p.y, p.z);
}

/** Rotation that turns an object's local X, Y and Z axes onto the three given scene directions. */
export function rotationFromAxes(x: Vec3, y: Vec3, z: Vec3, result = new Quaternion()): Quaternion {
  return Quaternion.RotationQuaternionFromAxisToRef(v3(x), v3(y), v3(z), result);
}
