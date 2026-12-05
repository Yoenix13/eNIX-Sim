import type { ControlInputs } from '../physics/types';
import { rampAxis } from './axes';
import { firstGamepad, GamepadMapper } from './gamepad';
import { HELD_KEYS, KeyboardInput } from './keyboard';
import type { SimAction } from './types';

const MAX_FLAPS_NOTCH = 3;
const KEYBOARD_THROTTLE_RATE = 0.5; // full travel in 2 seconds
/**
 * Trim wheel speed while a trim key is held: from the takeoff mark to full in 4 seconds.
 * Slow on purpose, like turning a real wheel: a short tap is a small correction.
 */
const TRIM_RATE = 0.25;

/**
 * Merges keyboard and gamepad into one set of flight controls.
 *
 * Call `update(dt)` once per frame. A gamepad stick that is being moved wins over the
 * keyboard; when it rests in the center the keyboard takes over again.
 */
export class InputManager {
  readonly controls: ControlInputs = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0 };
  gamepadName: string | null = null;
  /** Parking brake: holds the wheels braked until released (the "." key). */
  parkingBrake = false;
  /** True while the pilot turns the trim wheel (keys or gamepad): it disconnects the autopilot. */
  trimming = false;

  private readonly keyboard: KeyboardInput;
  private readonly gamepad = new GamepadMapper();
  // Keyboard axes ramp smoothly; kept separately so a gamepad can override them.
  private keyPitch = 0;
  private keyRoll = 0;
  private keyYaw = 0;

  constructor(
    target: Window,
    private readonly onAction: (action: SimAction) => void,
  ) {
    this.keyboard = new KeyboardInput(target, (a) => this.handleAction(a));
  }

  update(dt: number): void {
    const kb = this.keyboard;
    this.keyPitch = rampAxis(this.keyPitch, kb.axis(HELD_KEYS.pitchDown, HELD_KEYS.pitchUp), dt);
    this.keyRoll = rampAxis(this.keyRoll, kb.axis(HELD_KEYS.rollLeft, HELD_KEYS.rollRight), dt);
    this.keyYaw = rampAxis(this.keyYaw, kb.axis(HELD_KEYS.yawLeft, HELD_KEYS.yawRight), dt);
    const c = this.controls;
    c.pitch = this.keyPitch;
    c.roll = this.keyRoll;
    c.yaw = this.keyYaw;
    c.throttle += kb.axis(HELD_KEYS.throttleDown, HELD_KEYS.throttleUp) * KEYBOARD_THROTTLE_RATE * dt;
    c.brakes = kb.isHeld(HELD_KEYS.brakes) || this.parkingBrake ? 1 : 0;
    let trim = kb.axis(HELD_KEYS.trimNoseDown, HELD_KEYS.trimNoseUp);

    const pad = firstGamepad();
    this.gamepadName = pad ? cleanName(pad.id) : null;
    if (pad) {
      const g = this.gamepad.read(pad);
      if (g.pitch !== null) c.pitch = g.pitch;
      if (g.roll !== null) c.roll = g.roll;
      if (g.yaw !== null) c.yaw = g.yaw;
      if (g.throttle !== null) c.throttle = g.throttle;
      c.throttle += g.throttleRate * dt;
      if (g.brakes) c.brakes = 1;
      if (g.trim !== 0) trim = g.trim;
      g.actions.forEach((a) => this.handleAction(a));
    }
    c.throttle = Math.min(1, Math.max(0, c.throttle));
    this.trimming = trim !== 0;
    c.pitchTrim = Math.min(1, Math.max(-1, c.pitchTrim + trim * TRIM_RATE * dt));
  }

  /** Back to the takeoff configuration: idle, flaps up, trim on the takeoff mark, controls centered. */
  resetControls(): void {
    Object.assign(this.controls, { pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0 });
    this.keyPitch = this.keyRoll = this.keyYaw = 0;
  }

  dispose(): void {
    this.keyboard.dispose();
  }

  private handleAction(action: SimAction): void {
    if (action === 'flapsUp') this.controls.flapsNotch = Math.max(0, this.controls.flapsNotch - 1);
    else if (action === 'flapsDown') this.controls.flapsNotch = Math.min(MAX_FLAPS_NOTCH, this.controls.flapsNotch + 1);
    else if (action === 'toggleParkingBrake') this.parkingBrake = !this.parkingBrake;
    this.onAction(action);
  }
}

/** "Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e)" → "Xbox 360 Controller". */
function cleanName(id: string): string {
  return id.replace(/\s*\(.*\)\s*$/, '').trim() || 'Gamepad';
}
