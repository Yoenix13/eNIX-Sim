/** Small helpers shared by keyboard and gamepad input. Pure functions, easy to test. */

/**
 * Ignores small stick movements around the center (worn joysticks never rest at exactly 0)
 * and rescales the rest so the output still runs smoothly from 0 to ±1.
 */
export function applyDeadzone(value: number, deadzone = 0.08): number {
  const abs = Math.abs(value);
  if (abs <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (abs - deadzone) / (1 - deadzone));
}

/**
 * A keyboard key is either up or down, which would slam the controls. This moves the axis
 * towards the keys' target at a fixed rate instead, and back to center when released.
 */
export function rampAxis(current: number, target: number, dt: number, rate = 2.2, returnRate = 3.5): number {
  const r = target === 0 || Math.sign(target) !== Math.sign(current) ? returnRate : rate;
  const step = r * dt;
  if (current < target) return Math.min(current + step, target);
  return Math.max(current - step, target);
}
