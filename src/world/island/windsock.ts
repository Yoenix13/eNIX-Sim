/**
 * How a wind cone hangs. A standard sock has five stripes and stands straight out at 15 kt;
 * each stripe that lifts is about 3 kt. In calm air it hangs almost down its pole.
 */

/** Angle of the sock below the horizontal, degrees, for a wind speed in knots. */
export function windsockDroopDeg(speedKt: number): number {
  const lift = Math.min(Math.max(speedKt, 0) / 15, 1);
  // Lifts quickly in the first knots, then straightens slowly (like the real cloth).
  return 78 * (1 - Math.sqrt(lift));
}

/**
 * The sock's axis (from the mouth at the pole to the tail) in east, north, up: it points the way
 * the wind blows TO, i.e. away from where it comes from (`fromDeg`, true, like a METAR).
 */
export function windsockAxis(fromDeg: number, speedKt: number): [number, number, number] {
  const droop = (windsockDroopDeg(speedKt) * Math.PI) / 180;
  const to = ((fromDeg + 180) * Math.PI) / 180;
  return [Math.cos(droop) * Math.sin(to), Math.cos(droop) * Math.cos(to), -Math.sin(droop)];
}
