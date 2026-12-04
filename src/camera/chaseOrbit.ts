/**
 * The chase camera's state, as plain numbers, shared by the Cesium and Babylon.js cameras:
 * where it swings to behind the aircraft, plus the player's mouse orbit and zoom.
 */

const DEFAULT_PITCH = (-11 * Math.PI) / 180; // a little above the aircraft, looking down
const DEFAULT_RANGE = 26; // m
const MIN_RANGE = 10;
const MAX_RANGE = 400;
const MIN_PITCH = -1.4;
const MAX_PITCH = 0.35;
/** How fast the camera swings round behind the aircraft (1/s): a short, smooth lag. */
const SWING_RATE = 2.5;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

/** An angle brought into -π … π, so a turn always takes the short way round. */
export function wrapPi(angle: number): number {
  const twoPi = 2 * Math.PI;
  const a = (((angle + Math.PI) % twoPi) + twoPi) % twoPi;
  return a - Math.PI;
}

export class ChaseOrbit {
  /** Heading the camera looks along (radians, true), lagging the aircraft's heading. */
  private chaseHeading = 0;
  private initialized = false;
  /** Extra look-around angles from mouse drag (radians). Pitch is negative above the aircraft. */
  orbitHeading = 0;
  orbitPitch = DEFAULT_PITCH;
  /** Distance from the aircraft, m. */
  range = DEFAULT_RANGE;

  /** Next frame jumps straight behind the aircraft (after a camera switch or a reset). */
  snap(): void {
    this.initialized = false;
  }

  /** Mouse drag: look around the aircraft. */
  orbit(dxPixels: number, dyPixels: number): void {
    this.orbitHeading += dxPixels * 0.006;
    this.orbitPitch = clamp(this.orbitPitch - dyPixels * 0.004, MIN_PITCH, MAX_PITCH);
  }

  /** Mouse wheel: closer / further. */
  zoom(deltaY: number): void {
    this.range = clamp(this.range * Math.exp(deltaY * 0.001), MIN_RANGE, MAX_RANGE);
  }

  resetOrbit(): void {
    this.orbitHeading = 0;
    this.orbitPitch = DEFAULT_PITCH;
    this.range = DEFAULT_RANGE;
  }

  /**
   * Advances the swing towards the aircraft heading and returns the view: heading and pitch of
   * the look direction (radians; negative pitch looks down) and the distance to the aircraft.
   */
  update(aircraftHeading: number, dt: number): { heading: number; pitch: number; range: number } {
    if (!this.initialized) {
      this.chaseHeading = aircraftHeading;
      this.initialized = true;
    }
    const diff = wrapPi(aircraftHeading - this.chaseHeading);
    this.chaseHeading += diff * Math.min(1, dt * SWING_RATE);
    return { heading: this.chaseHeading + this.orbitHeading, pitch: this.orbitPitch, range: this.range };
  }
}
