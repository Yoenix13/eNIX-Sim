import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { JSBSimFlightModel } from '../physics/jsbsim/JSBSimFlightModel';
import type { AircraftState, ControlInputs, Environment, InitialConditions } from '../physics/types';
import { AP_LIMITS, Autopilot, headingError } from './Autopilot';

/**
 * The autopilot flying JSBSim's c172p through the same `FlightModel` interface as the sim:
 * it must turn to the heading bug, hold an altitude, climb at the selected rate, level off at the
 * selected altitude, and leave the aircraft in trim when it lets go.
 */

const dir = new URL('../../public/jsbsim/', import.meta.url);
const location = { moduleUrl: new URL('jsbsim.mjs', dir).href, assetDir: fileURLToPath(dir) };

const KT = 0.514444;
const FT = 0.3048;
const FPM = FT / 60;
const DEG = Math.PI / 180;
const DT = 1 / 120;

const env: Environment = { groundHeight: 0, geoidOffset: 0, windNorth: 0, windEast: 0, windDown: 0 };
const cruise: InitialConditions = {
  latitude: 33.3522 * DEG, longitude: -7.5827 * DEG, height: 3_000 * FT, heading: 0, airspeed: 100 * KT, onGround: false, geoidOffset: 0,
};

let fm: JSBSimFlightModel;
beforeAll(async () => {
  fm = await JSBSimFlightModel.create(location);
});

/** The pilot: cruise power, hands off; the autopilot does the rest. */
function fly(ap: Autopilot, pilot: ControlInputs, seconds: number, each?: (s: AircraftState, t: number) => void): AircraftState {
  for (let t = 0; t < seconds; t += DT) {
    const out = ap.step(DT, fm.getState(), pilot, false);
    pilot.pitchTrim = out.pitchTrim; // the trim wheel stays where the servo leaves it
    fm.step(DT, out, env);
    each?.(fm.getState(), t);
  }
  return fm.getState();
}

/** Level at 3,000 ft and 100 kt, trimmed, autopilot on (ROL + VS 0 → ALT). */
function cruiseWithAp(): { ap: Autopilot; pilot: ControlInputs } {
  fm.reset(cruise);
  const ap = new Autopilot();
  ap.reset(0);
  const pilot: ControlInputs = { pitch: 0, roll: 0, yaw: 0, throttle: 0.72, brakes: 0, flapsNotch: 0, pitchTrim: 0 };
  ap.command('toggle', fm.getState());
  expect(ap.engaged).toBe(true);
  ap.command('alt', fm.getState());
  ap.command({ headingBugTo: 0 }, fm.getState());
  fly(ap, pilot, 20);
  return { ap, pilot };
}

describe('autopilot (KAP 140 style) flying the c172p', () => {
  it('engages in ROL and VS, only in flight', () => {
    const ap = new Autopilot();
    const onGround = { ...fm.getState(), phase: 'ground' as const };
    ap.command('toggle', onGround);
    expect(ap.engaged).toBe(false);
    expect(ap.state.disconnectReason).toMatch(/in flight/);
    fm.reset(cruise);
    ap.command('toggle', fm.getState());
    expect(ap.state).toMatchObject({ engaged: true, lateral: 'ROL', vertical: 'VS' });
  });

  it('holds the altitude with the wings level (ROL), and the heading in HDG', () => {
    const { ap, pilot } = cruiseWithAp();
    const target = ap.state.altitudeTarget;
    let worst = 0;
    let worstBank = 0;
    fly(ap, pilot, 60, (s) => {
      worst = Math.max(worst, Math.abs(s.altitudeMsl - target));
      worstBank = Math.max(worstBank, Math.abs(s.roll));
    });
    expect(worst / FT).toBeLessThan(40);
    expect(worstBank / DEG).toBeLessThan(2);
    // ROL only keeps the wings level (the heading may wander); HDG holds the bug.
    ap.command('hdg', fm.getState());
    const end = fly(ap, pilot, 60);
    expect(Math.abs(headingError(0, end.heading)) / DEG).toBeLessThan(1.5);
  }, 30_000);

  it('turns to the heading bug at no more than 20° of bank, holding altitude', () => {
    const { ap, pilot } = cruiseWithAp();
    const target = ap.state.altitudeTarget;
    ap.command('hdg', fm.getState());
    ap.command({ headingBugTo: 120 * DEG }, fm.getState());
    let maxBank = 0;
    let worstAlt = 0;
    const end = fly(ap, pilot, 90, (s) => {
      maxBank = Math.max(maxBank, Math.abs(s.roll));
      worstAlt = Math.max(worstAlt, Math.abs(s.altitudeMsl - target));
    });
    expect(maxBank / DEG).toBeLessThan(AP_LIMITS.maxBank / DEG + 3);
    expect(maxBank / DEG).toBeGreaterThan(15);
    expect(Math.abs(headingError(120 * DEG, end.heading)) / DEG).toBeLessThan(2);
    expect(Math.abs(end.roll) / DEG).toBeLessThan(3);
    expect(worstAlt / FT).toBeLessThan(100);
  }, 30_000);

  it('climbs at the selected rate and levels off at the selected altitude', () => {
    const { ap, pilot } = cruiseWithAp();
    pilot.throttle = 1;
    ap.command('vs', fm.getState());
    for (let k = 0; k < 5; k++) ap.command('up', fm.getState());
    expect(ap.state.verticalSpeedTarget / FPM).toBeCloseTo(500, 0);
    ap.command({ selectedAltitudeBy: 1_000 * FT }, fm.getState()); // 3,000 → 4,000 ft
    expect(ap.state.altitudeArmed).toBe(true);
    const rates: number[] = [];
    let highest = 0;
    fly(ap, pilot, 180, (s, t) => {
      if (t > 20 && s.altitudeMsl < 3_800 * FT) rates.push(s.verticalSpeed);
      highest = Math.max(highest, s.altitudeMsl);
    });
    const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
    expect(mean / FPM).toBeGreaterThan(450);
    expect(mean / FPM).toBeLessThan(550);
    expect(ap.state.vertical).toBe('ALT');
    expect(Math.abs(fm.getState().altitudeMsl / FT - 4_000)).toBeLessThan(30);
    expect(highest / FT - 4_000).toBeLessThan(60); // no big overshoot
  }, 30_000);

  it('descends to the selected altitude and levels off there', () => {
    const { ap, pilot } = cruiseWithAp();
    pilot.throttle = 0.55;
    ap.command({ selectedAltitudeBy: -1_000 * FT }, fm.getState()); // 2,000 ft (ALT: not armed yet)
    expect(ap.state.altitudeArmed).toBe(false);
    ap.command('vs', fm.getState());
    for (let k = 0; k < 5; k++) ap.command('down', fm.getState());
    ap.command('arm', fm.getState());
    expect(ap.state.altitudeArmed).toBe(true);
    let lowest = Infinity;
    fly(ap, pilot, 180, (s) => {
      lowest = Math.min(lowest, s.altitudeMsl);
      // Level again: the pilot sets cruise power (the KAP 140 has no autothrottle).
      if (ap.state.vertical === 'ALT') pilot.throttle = 0.72;
    });
    expect(ap.state.vertical).toBe('ALT');
    expect(Math.abs(fm.getState().altitudeMsl / FT - 2_000)).toBeLessThan(30);
    expect(2_000 - lowest / FT).toBeLessThan(60);
  }, 30_000);

  it('leaves the aircraft in trim when it lets go', () => {
    const { ap, pilot } = cruiseWithAp();
    fly(ap, pilot, 40);
    ap.command('toggle', fm.getState());
    expect(ap.engaged).toBe(false);
    expect(ap.state.disconnectAlert).toBeGreaterThan(0);
    const start = fm.getState().altitudeMsl;
    // Hands off for 15 s: a trimmed aircraft barely leaves its altitude.
    const end = fly(ap, pilot, 15);
    expect(Math.abs(end.altitudeMsl - start) / FT).toBeLessThan(100);
  }, 30_000);

  it('disconnects when the pilot pushes the yoke or turns the trim', () => {
    const { ap, pilot } = cruiseWithAp();
    ap.step(DT, fm.getState(), { ...pilot, pitch: -0.6 }, false);
    expect(ap.engaged).toBe(false);
    expect(ap.state.disconnectReason).toMatch(/yoke/);
    ap.command('toggle', fm.getState());
    ap.step(DT, fm.getState(), pilot, true);
    expect(ap.state.disconnectReason).toMatch(/trim/);
  }, 30_000);
});
