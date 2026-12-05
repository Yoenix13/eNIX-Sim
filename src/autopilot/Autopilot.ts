import type { AircraftState, ControlInputs } from '../physics/types';

/**
 * A two-axis autopilot in the style of the Bendix/King KAP 140 fitted to many Cessna 172s.
 * Renderer-free and DOM-free: the simulator feeds it the aircraft state every physics step and
 * it returns the yoke (pitch, roll) and the trim wheel it wants. Throttle and rudder stay the
 * pilot's, as in the real aircraft.
 *
 * Modes, as on the KAP 140's display:
 * - lateral: ROL (wings level) or HDG (turn to and hold the heading bug, bank at most 20°);
 * - vertical: VS (hold a climb or descent rate, set with UP/DN in 100 fpm steps) or ALT (hold an
 *   altitude; UP/DN move it 20 ft);
 * - ALT ARM: with an altitude selected, a climb or descent towards it levels off there by itself.
 *
 * AP engages in ROL and VS at the current vertical speed. Like the real servo it drives the trim
 * too (auto-trim), so the aircraft is in trim when the autopilot lets go. It disconnects when the
 * pilot pushes the yoke or turns the trim wheel, on the ground, or when you press AP again; a
 * disconnect shows a flashing AP for a few seconds (the real one also sounds a tone).
 *
 * Angles in radians, heights in meters, rates in m/s; headings true (like the HUD).
 */

export type LateralMode = 'ROL' | 'HDG';
export type VerticalMode = 'VS' | 'ALT';

/** What the autopilot panel shows. */
export interface AutopilotStatus {
  engaged: boolean;
  lateral: LateralMode;
  vertical: VerticalMode;
  /** The heading bug, radians true. */
  headingBug: number;
  /** Selected vertical speed in VS mode, m/s. */
  verticalSpeedTarget: number;
  /** Altitude held in ALT mode, m above sea level. */
  altitudeTarget: number;
  /** The altitude selector (the big knob), m, or null when none is set. */
  selectedAltitude: number | null;
  /** True while the autopilot will capture the selected altitude. */
  altitudeArmed: boolean;
  /** Seconds left of the flashing AP after a disconnect (0 = none). */
  disconnectAlert: number;
  /** Why it last disconnected, for a short notice. */
  disconnectReason: string | null;
}

export type AutopilotCommand =
  | 'toggle'
  | 'hdg'
  | 'alt'
  | 'vs'
  | 'up'
  | 'down'
  | 'arm'
  | { headingBugBy: number }
  | { headingBugTo: number }
  | { selectedAltitudeBy: number };

const DEG = Math.PI / 180;
const FT = 0.3048;
const FPM = FT / 60;

/** KAP 140 limits and steps. */
export const AP_LIMITS = {
  maxBank: 20 * DEG,
  minPitch: -10 * DEG,
  maxPitch: 15 * DEG,
  maxVerticalSpeed: 1_600 * FPM,
  vsStep: 100 * FPM,
  altStep: 20 * FT,
  selectStep: 100 * FT,
  /** The highest altitude that can be selected: the c172p's service ceiling, rounded up. */
  maxSelectedAltitude: 14_000 * FT,
  /** Pilot yoke beyond this disconnects (it is "pushing against the servo"). */
  overrideYoke: 0.35,
  alertSeconds: 5,
} as const;

/** Bank per degree of heading error in HDG (2°/°): a 10° error banks 20°, the limit. */
const BANK_PER_HEADING_ERROR = 2;
/** Vertical speed asked per meter of altitude error in ALT and on capture (1/s): 10 m → 2 m/s. */
const VS_PER_ALT_ERROR = 0.2;
/** In ALT, vertical speed is kept within ±700 fpm while recovering the altitude. */
const ALT_MAX_VS = 700 * FPM;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Heading difference, -π … π (positive = target to the right). */
export const headingError = (target: number, current: number) => Math.atan2(Math.sin(target - current), Math.cos(target - current));
const wrapHeading = (h: number) => ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

export class Autopilot {
  private status: AutopilotStatus = {
    engaged: false,
    lateral: 'ROL',
    vertical: 'VS',
    headingBug: 0,
    verticalSpeedTarget: 0,
    altitudeTarget: 0,
    selectedAltitude: null,
    altitudeArmed: false,
    disconnectAlert: 0,
    disconnectReason: null,
  };

  /** The pitch attitude the vertical loop asks for (its integrator), rad. */
  private pitchTarget = 0;
  private lastPitch: number | null = null;
  private lastRoll: number | null = null;
  private readonly output: ControlInputs = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0 };

  get state(): Readonly<AutopilotStatus> {
    return this.status;
  }

  get engaged(): boolean {
    return this.status.engaged;
  }

  /** Back to off, the bug on `heading` and no altitude selected (a reset to the start). */
  reset(heading: number): void {
    this.status = { ...this.status, engaged: false, lateral: 'ROL', vertical: 'VS', headingBug: wrapHeading(heading), selectedAltitude: null, altitudeArmed: false, disconnectAlert: 0, disconnectReason: null };
  }

  /** A button press or knob turn on the autopilot panel. */
  command(cmd: AutopilotCommand, aircraft: AircraftState): void {
    const s = this.status;
    if (typeof cmd === 'object') {
      if ('headingBugBy' in cmd) s.headingBug = wrapHeading(s.headingBug + cmd.headingBugBy);
      else if ('headingBugTo' in cmd) s.headingBug = wrapHeading(cmd.headingBugTo);
      else {
        // Turning the altitude knob starts from the aircraft's altitude, rounded to 100 ft.
        const from = s.selectedAltitude ?? Math.round(aircraft.altitudeMsl / AP_LIMITS.selectStep) * AP_LIMITS.selectStep;
        s.selectedAltitude = clamp(from + cmd.selectedAltitudeBy, 0, AP_LIMITS.maxSelectedAltitude);
        // The KAP 140 arms the capture by itself when the knob is turned with the autopilot on.
        if (s.engaged && s.vertical === 'VS') s.altitudeArmed = true;
      }
      this.status = { ...s };
      return;
    }
    switch (cmd) {
      case 'toggle':
        if (s.engaged) this.disconnect('Autopilot off');
        else this.engage(aircraft);
        return;
      case 'hdg':
        if (!s.engaged) return;
        s.lateral = s.lateral === 'HDG' ? 'ROL' : 'HDG';
        break;
      case 'alt':
        if (!s.engaged) return;
        if (s.vertical === 'ALT') this.enterVs(aircraft.verticalSpeed);
        else this.enterAlt(aircraft.altitudeMsl);
        break;
      case 'vs':
        if (!s.engaged) return;
        this.enterVs(aircraft.verticalSpeed);
        break;
      case 'up':
      case 'down': {
        if (!s.engaged) return;
        const sign = cmd === 'up' ? 1 : -1;
        if (s.vertical === 'VS') s.verticalSpeedTarget = clamp(s.verticalSpeedTarget + sign * AP_LIMITS.vsStep, -AP_LIMITS.maxVerticalSpeed, AP_LIMITS.maxVerticalSpeed);
        else s.altitudeTarget += sign * AP_LIMITS.altStep;
        break;
      }
      case 'arm':
        s.altitudeArmed = s.selectedAltitude !== null && !s.altitudeArmed && s.vertical === 'VS';
        break;
    }
    this.status = { ...s };
  }

  /** Lets go of the controls, flashing AP for a few seconds. */
  disconnect(reason: string): void {
    if (!this.status.engaged) return;
    this.status = { ...this.status, engaged: false, altitudeArmed: false, disconnectAlert: AP_LIMITS.alertSeconds, disconnectReason: reason };
  }

  /**
   * One physics step. Returns the controls to fly with: the pilot's, with the yoke and the trim
   * taken over while engaged. `pilot` is not changed; when the autopilot moved the trim the
   * caller copies `pitchTrim` back so the wheel stays where the servo left it.
   *
   * `pilotTrimming` is true while the pilot turns the trim wheel (keys or gamepad).
   */
  step(dt: number, aircraft: AircraftState, pilot: ControlInputs, pilotTrimming: boolean): ControlInputs {
    const s = this.status;
    if (s.disconnectAlert > 0) {
      s.disconnectAlert = Math.max(0, s.disconnectAlert - dt);
      if (s.disconnectAlert === 0) this.status = { ...s, disconnectReason: null };
    }
    const pitchRate = this.lastPitch === null ? 0 : (aircraft.pitch - this.lastPitch) / dt;
    const rollRate = this.lastRoll === null ? 0 : (aircraft.roll - this.lastRoll) / dt;
    this.lastPitch = aircraft.pitch;
    this.lastRoll = aircraft.roll;
    Object.assign(this.output, pilot);
    if (!s.engaged) return this.output;

    if (aircraft.phase !== 'air') {
      this.disconnect(aircraft.phase === 'crashed' ? 'Autopilot off: crashed' : 'Autopilot off: on the ground');
      return this.output;
    }
    if (Math.abs(pilot.pitch) > AP_LIMITS.overrideYoke || Math.abs(pilot.roll) > AP_LIMITS.overrideYoke) {
      this.disconnect('Autopilot off: yoke moved');
      return this.output;
    }
    if (pilotTrimming) {
      this.disconnect('Autopilot off: trim moved');
      return this.output;
    }

    // ---- lateral: a bank angle, then aileron to hold it ----
    const bankTarget = s.lateral === 'HDG' ? clamp(BANK_PER_HEADING_ERROR * headingError(s.headingBug, aircraft.heading), -AP_LIMITS.maxBank, AP_LIMITS.maxBank) : 0;
    this.output.roll = clamp(2.5 * (bankTarget - aircraft.roll) - 0.5 * rollRate, -0.6, 0.6);

    // ---- vertical: a vertical speed, then a pitch attitude, then elevator ----
    if (s.vertical === 'VS' && s.altitudeArmed && s.selectedAltitude !== null) {
      // Capture once holding the selected altitude would ask for no more than the climb (or
      // descent) in progress: from there ALT eases the aircraft onto it.
      const toGo = s.selectedAltitude - aircraft.altitudeMsl;
      const closing = Math.sign(toGo) === Math.sign(aircraft.verticalSpeed);
      if (Math.abs(toGo) < 3 || (closing && Math.abs(toGo) * VS_PER_ALT_ERROR <= Math.abs(aircraft.verticalSpeed))) this.enterAlt(s.selectedAltitude);
    }
    const vsTarget =
      s.vertical === 'ALT' ? clamp(VS_PER_ALT_ERROR * (s.altitudeTarget - aircraft.altitudeMsl), -ALT_MAX_VS, ALT_MAX_VS) : s.verticalSpeedTarget;
    // The pitch attitude creeps towards whatever gives the wanted vertical speed (about 1° per
    // second for each 200 fpm of error), plus a direct share for a quick response.
    const vsError = vsTarget - aircraft.verticalSpeed;
    this.pitchTarget = clamp(this.pitchTarget + dt * 0.012 * vsError, AP_LIMITS.minPitch, AP_LIMITS.maxPitch);
    const pitchCommand = clamp(this.pitchTarget + 0.01 * vsError, AP_LIMITS.minPitch, AP_LIMITS.maxPitch);
    // A banked turn needs a little more pitch for the same climb; the integrator finds it, this helps.
    const turnPitch = 0.5 * (1 / Math.max(0.5, Math.cos(aircraft.roll)) - 1);
    const pitchError = pitchCommand + turnPitch - aircraft.pitch;
    const elevator = clamp(3 * pitchError - 0.6 * pitchRate, -0.5, 0.5);
    // Auto-trim: the trim wheel runs slowly until the servo holds no load (the elevator is centered).
    const pitchTrim = clamp(pilot.pitchTrim + dt * 0.25 * elevator, -1, 1);
    this.output.pitchTrim = pitchTrim;
    this.output.pitch = elevator;
    return this.output;
  }

  private engage(aircraft: AircraftState): void {
    if (aircraft.phase !== 'air') {
      this.status = { ...this.status, disconnectAlert: 2, disconnectReason: 'The autopilot only engages in flight' };
      return;
    }
    this.pitchTarget = aircraft.pitch;
    this.status = {
      ...this.status,
      engaged: true,
      lateral: 'ROL',
      vertical: 'VS',
      verticalSpeedTarget: Math.round(aircraft.verticalSpeed / AP_LIMITS.vsStep) * AP_LIMITS.vsStep,
      altitudeArmed: this.status.selectedAltitude !== null,
      disconnectAlert: 0,
      disconnectReason: null,
    };
  }

  private enterVs(verticalSpeed: number): void {
    const s = this.status;
    s.vertical = 'VS';
    s.verticalSpeedTarget = clamp(Math.round(verticalSpeed / AP_LIMITS.vsStep) * AP_LIMITS.vsStep, -AP_LIMITS.maxVerticalSpeed, AP_LIMITS.maxVerticalSpeed);
    s.altitudeArmed = false;
  }

  private enterAlt(altitude: number): void {
    const s = this.status;
    s.vertical = 'ALT';
    s.altitudeTarget = altitude;
    s.altitudeArmed = false;
  }
}
