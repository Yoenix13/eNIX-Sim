/** Fastest the ground under a parked or taxiing aircraft may appear to move, m/s. */
const MAX_GROUND_SLEW = 3;

/**
 * Smooths the ground height read from the world renderer's drawn terrain (no renderer imports).
 *
 * Cesium draws far tiles coarsely and swaps in sharper ones as they load, so the height
 * under the wheels can jump by meters. In the air that does not matter, but on the runway a
 * sudden drop would drop the aircraft, and a sudden rise would slam it into its gear. So on
 * the ground the height glides to the new value instead.
 */
export function nextGroundHeight(current: number, sampled: number | undefined, onGround: boolean, dt: number): number {
  if (sampled === undefined || !Number.isFinite(sampled)) return current;
  if (!onGround) return sampled;
  const maxStep = MAX_GROUND_SLEW * dt;
  return current + Math.min(Math.max(sampled - current, -maxStep), maxStep);
}
