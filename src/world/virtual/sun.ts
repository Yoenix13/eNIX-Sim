import type { Vec3 } from './localFrame';

/**
 * Where the sun is, in the virtual world's scene axes (x east, y up, z south), and how bright
 * the light is for that sun height. Pure maths (no Babylon.js), so it is tested and can drive a
 * later time-of-day cycle (roadmap A7).
 */

/** Sun position used until time of day exists: late morning, from the south-east. */
export const DEFAULT_SUN = { elevation: 42 * (Math.PI / 180), azimuth: 140 * (Math.PI / 180) };

/**
 * Unit vector from the ground towards the sun.
 * @param elevation radians above the horizon
 * @param azimuth   radians, true, clockwise from north (90° = east)
 */
export function sunDirection(elevation: number, azimuth: number): Vec3 {
  const horizontal = Math.cos(elevation);
  const north = horizontal * Math.cos(azimuth);
  const east = horizontal * Math.sin(azimuth);
  return { x: east, y: Math.sin(elevation), z: -north };
}

export interface SunLight {
  /** Direct sunlight, roughly in lux / 100000 (1 ≈ a clear midday sun). */
  intensity: number;
  /** Colour of the direct light, linear RGB 0–1: whiter high up, warmer near the horizon. */
  color: [number, number, number];
}

/**
 * Brightness and colour of the sunlight. Near the horizon the light crosses much more air, which
 * scatters the blue away (that is why sunsets are orange) and dims it. Below the horizon the sun
 * gives no direct light.
 */
export function sunLight(elevation: number): SunLight {
  if (elevation <= 0) return { intensity: 0, color: [1, 0.55, 0.3] };
  // Relative air mass (Kasten–Young simplified): 1 overhead, about 38 at the horizon.
  const zenith = Math.PI / 2 - elevation;
  const airMass = 1 / (Math.cos(zenith) + 0.50572 * Math.pow(96.07995 - (zenith * 180) / Math.PI, -1.6364));
  // Clear-air transmission per channel: blue is scattered the most.
  const t = (k: number) => Math.exp(-k * (airMass - 1));
  const color: [number, number, number] = [1, t(0.035), t(0.09)];
  const intensity = Math.exp(-0.12 * (airMass - 1));
  return { intensity, color };
}
