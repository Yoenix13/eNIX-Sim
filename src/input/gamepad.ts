import { applyDeadzone } from './axes';
import type { SimAction } from './types';

/** What a gamepad or joystick is asking for this frame. `null` = not touched, keep keyboard value. */
export interface GamepadReading {
  pitch: number | null;
  roll: number | null;
  yaw: number | null;
  /** Absolute throttle lever position 0…1 (joysticks with a throttle axis). */
  throttle: number | null;
  /** Throttle change per second (gamepads: triggers). */
  throttleRate: number;
  /** Trim wheel direction: +1 nose up, -1 nose down, 0 hold (gamepads: D-pad down / up). */
  trim: number;
  brakes: boolean;
  actions: SimAction[];
}

/** The parts of the browser's Gamepad object we use (so tests can pass plain objects). */
export interface GamepadLike {
  id: string;
  mapping: string;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

/**
 * Turns raw gamepad data into flight inputs.
 *
 * - "standard" gamepads (Xbox, PlayStation, most USB pads):
 *     left stick = pitch and roll, right stick X = rudder,
 *     RT / LT = throttle up / down, A = brakes, LB / RB = flaps up / down,
 *     D-pad up / down = trim nose down / nose up (like rolling the wheel forward / back),
 *     Y = camera, Back = reset, Start = pause.
 * - Anything else is treated as a flight joystick:
 *     X = roll, Y = pitch, axis 2 = throttle lever, twist (axis 5, else 3) = rudder,
 *     trigger = brakes, button 2 = camera, buttons 3 / 4 = flaps up / down.
 *
 * Pulling the stick back (axis value +1) means nose up, like a real yoke.
 * Button presses only fire once per press: `previous` holds last frame's buttons.
 */
export class GamepadMapper {
  private previous: boolean[] = [];
  private lastThrottleAxis: number | null = null;

  read(pad: GamepadLike): GamepadReading {
    const pressed = pad.buttons.map((b) => b.pressed);
    const justPressed = (i: number) => !!pressed[i] && !this.previous[i];
    const axis = (i: number) => (i < pad.axes.length ? applyDeadzone(pad.axes[i]) : 0);
    const orNull = (v: number) => (v === 0 ? null : v);
    const actions: SimAction[] = [];
    let reading: GamepadReading;

    if (pad.mapping === 'standard') {
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      reading = {
        pitch: orNull(axis(1)),
        roll: orNull(axis(0)),
        yaw: orNull(axis(2)),
        throttle: null,
        throttleRate: 0.6 * (rt - lt),
        trim: (pressed[13] ? 1 : 0) - (pressed[12] ? 1 : 0),
        brakes: !!pressed[0],
        actions,
      };
      if (justPressed(4)) actions.push('flapsUp');
      if (justPressed(5)) actions.push('flapsDown');
      if (justPressed(3)) actions.push('cycleCamera');
      if (justPressed(8)) actions.push('reset');
      if (justPressed(9)) actions.push('togglePause');
    } else {
      // Throttle axes rest anywhere, so only take over once the lever is actually moved.
      let throttle: number | null = null;
      if (pad.axes.length > 2) {
        const raw = pad.axes[2];
        if (this.lastThrottleAxis !== null && Math.abs(raw - this.lastThrottleAxis) > 0.02) throttle = (1 - raw) / 2;
        if (this.lastThrottleAxis === null || throttle !== null) this.lastThrottleAxis = raw;
      }
      const rudderAxis = pad.axes.length > 5 ? 5 : 3;
      reading = {
        pitch: orNull(axis(1)),
        roll: orNull(axis(0)),
        yaw: orNull(axis(rudderAxis)),
        throttle,
        throttleRate: 0,
        trim: 0,
        brakes: !!pressed[0],
        actions,
      };
      if (justPressed(1)) actions.push('cycleCamera');
      if (justPressed(2)) actions.push('flapsUp');
      if (justPressed(3)) actions.push('flapsDown');
    }

    this.previous = pressed;
    return reading;
  }
}

/** The first connected gamepad, if any. */
export function firstGamepad(): Gamepad | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  for (const pad of navigator.getGamepads()) if (pad && pad.connected) return pad;
  return null;
}
