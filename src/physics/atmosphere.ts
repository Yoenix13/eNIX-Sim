/** International Standard Atmosphere (troposphere only, which is plenty for a Cessna). */

export const SEA_LEVEL_DENSITY = 1.225; // kg/m³
const SEA_LEVEL_TEMP = 288.15; // K
const LAPSE_RATE = 0.0065; // K/m
const GRAVITY = 9.80665;
const GAS_CONSTANT = 287.05; // J/(kg·K)

/** Air density (kg/m³) at a height above mean sea level (m). */
export function airDensity(altitudeMsl: number): number {
  const h = Math.min(Math.max(altitudeMsl, -500), 11000);
  const temp = SEA_LEVEL_TEMP - LAPSE_RATE * h;
  return SEA_LEVEL_DENSITY * Math.pow(temp / SEA_LEVEL_TEMP, GRAVITY / (GAS_CONSTANT * LAPSE_RATE) - 1);
}
