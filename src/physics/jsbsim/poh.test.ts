import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AircraftState, ControlInputs, Environment, InitialConditions } from '../types';
import { JSBSimFlightModel, type Loading } from './JSBSimFlightModel';

/**
 * The tuned c172p flown against the Cessna 172P Pilot's Operating Handbook (POH):
 * 2,400 lb maximum weight, sea level, standard day, no wind. Each test flies the aircraft
 * through the same `FlightModel` interface the sim uses, with a small autopilot standing in
 * for the pilot. Tolerances are what a good desktop sim should hold, not certification.
 */

const dir = new URL('../../../public/jsbsim/', import.meta.url);
const location = { moduleUrl: new URL('jsbsim.mjs', dir).href, assetDir: fileURLToPath(dir) };

const KT = 0.514444;
const FT = 0.3048;
const DEG = Math.PI / 180;
const DT = 1 / 120;
const FPM = 1 / FT * 60;

// Sea level: JSBSim's atmosphere starts at height 0.
const env: Environment = { groundHeight: 0, geoidOffset: 0, windNorth: 0, windEast: 0, windDown: 0 };
const ground: InitialConditions = {
  latitude: 33.3522 * DEG, longitude: -7.5827 * DEG, height: 0, heading: 0, airspeed: 0, onGround: true, geoidOffset: 0,
};
const inAir = (knots: number, feet = 3000): InitialConditions => ({ ...ground, height: feet * FT, airspeed: knots * KT, onGround: false });

/** 2,400 lb: the c172p's 1,500 lb empty, two 180 lb people in front, two 150 lb in the back, 2 × 75 L of fuel. */
const POH_LOADING: Loading = { frontSeats: [82, 82], rearSeats: [68, 68], baggage: 0, fuelPerTank: 75 };

const neutral = (over: Partial<ControlInputs> = {}): ControlInputs => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0, ...over,
});
const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));

let fm: JSBSimFlightModel;
beforeAll(async () => {
  fm = await JSBSimFlightModel.create(location);
  fm.setLoading(POH_LOADING);
});

/**
 * A simple autopilot working the yoke like a pilot: wings level and heading with aileron and
 * rudder, and either an airspeed (by pitch) or an altitude to hold. Its integrator plays the
 * part of the trim wheel.
 */
class TestPilot {
  private yokeTrim = 0;
  private lastPitch: number | null = null;
  private pitchTarget: number;
  private lastIas: number | null = null;
  constructor(
    private readonly over: Partial<ControlInputs>,
    private readonly hold: { ias?: number; altitude?: number; maxPitch?: number },
  ) {
    this.pitchTarget = fm.getState().pitch;
  }
  controls(): ControlInputs {
    const s = fm.getState();
    const pitchRate = this.lastPitch === null ? 0 : (s.pitch - this.lastPitch) / DT;
    this.lastPitch = s.pitch;
    const ias = s.indicatedAirspeed / KT;
    const accel = this.lastIas === null ? 0 : (ias - this.lastIas) / DT;
    this.lastIas = ias;
    if (this.hold.ias !== undefined) {
      // Too fast, or speeding up → raise the nose a little, like chasing the airspeed needle.
      this.pitchTarget = clamp(this.pitchTarget + DT * (0.003 * (ias - this.hold.ias) + 0.02 * accel), -0.2, 0.3);
    } else if (this.hold.altitude !== undefined) {
      const maxPitch = this.hold.maxPitch ?? 0.2;
      this.pitchTarget = clamp(0.0005 * (this.hold.altitude - s.altitudeMsl / FT) - 0.004 * (s.verticalSpeed * FPM) / 60, -0.15, maxPitch);
    }
    const err = this.pitchTarget - s.pitch;
    this.yokeTrim = clamp(this.yokeTrim + DT * 1.0 * err);
    const heading = Math.atan2(Math.sin(-s.heading), Math.cos(-s.heading));
    return neutral({
      pitch: clamp(this.yokeTrim + 3 * err - 0.6 * pitchRate),
      roll: clamp(-3 * s.roll + 1.5 * heading),
      // Sideslip from the right (beta > 0) needs right rudder: keep the ball centered.
      yaw: clamp(3 * s.beta),
      ...this.over,
    });
  }
}

function fly(seconds: number, pilot: { controls(): ControlInputs }, every?: (s: AircraftState, t: number) => void) {
  for (let t = 0; t < seconds; t += DT) {
    fm.step(DT, pilot.controls(), env);
    every?.(fm.getState(), t);
  }
  return fm.getState();
}

describe('c172p against the C172P POH (2,400 lb, sea level, standard day)', () => {
  it('weighs 2,400 lb', () => {
    fm.reset(ground);
    expect(fm.weight / 0.45359237).toBeCloseTo(2400, -1);
  });

  it('static full-throttle RPM is in the 2,300–2,420 band', () => {
    fm.reset(ground);
    const s = fly(10, { controls: () => neutral({ throttle: 1, brakes: 1 }) });
    expect(s.engineRpm).toBeGreaterThan(2300);
    expect(s.engineRpm).toBeLessThan(2420);
  });

  it('takeoff ground roll with flaps 10° is about 890 ft', () => {
    fm.reset(ground);
    fly(5, { controls: () => neutral({ flapsNotch: 1, brakes: 1 }) }); // let the flaps run out
    let distance = 0;
    let yoke = 0;
    const pilot = {
      controls: () => {
        const s = fm.getState();
        const heading = Math.atan2(Math.sin(-s.heading), Math.cos(-s.heading));
        // Rotate at 55 KIAS: ease the yoke back, like a pilot, to 60 % of its travel.
        yoke = s.indicatedAirspeed > 55 * KT ? Math.min(0.6, yoke + DT * 0.8) : 0;
        return neutral({ throttle: 1, flapsNotch: 1, yaw: clamp(4 * heading), pitch: yoke });
      },
    };
    const s = fly(40, pilot, (st) => {
      if (st.phase === 'ground') distance += st.groundSpeed * DT;
    });
    expect(s.phase).toBe('air');
    expect(distance / FT).toBeGreaterThan(890 * 0.88);
    expect(distance / FT).toBeLessThan(890 * 1.12);
  });

  it('climbs at about 690 fpm at 76 KIAS, full throttle, 1,000 ft', () => {
    fm.reset(inAir(76, 1000));
    const pilot = new TestPilot({ throttle: 1 }, { ias: 76 });
    fly(40, pilot); // settle
    const h0 = fm.getState().altitudeMsl;
    const s = fly(60, pilot);
    const fpm = (s.altitudeMsl - h0) / FT;
    expect(s.indicatedAirspeed / KT).toBeCloseTo(76, 0);
    expect(fpm).toBeGreaterThan(690 * 0.88);
    expect(fpm).toBeLessThan(690 * 1.12);
  });

  it('reaches about 123 kt flat out in level flight', () => {
    fm.reset(inAir(115, 1000));
    const s = fly(150, new TestPilot({ throttle: 1 }, { altitude: 1000 }));
    expect(Math.abs(s.altitudeMsl / FT - 1000)).toBeLessThan(30); // really level
    expect(s.trueAirspeed / KT).toBeGreaterThan(118);
    expect(s.trueAirspeed / KT).toBeLessThan(128);
  });

  it('stalls near the POH speeds: 51 KCAS flaps up, 46 KCAS flaps 30', () => {
    for (const [flapsNotch, kcas] of [[0, 51], [3, 46]]) {
      fm.reset(inAir(70, 3000));
      // The POH way: power idle, hold the altitude with the yoke, and let the airspeed bleed
      // off until the wing can no longer hold the aircraft up. The slowest speed is the stall.
      let stallSpeed = Infinity;
      const pilot = new TestPilot({ throttle: 0, flapsNotch }, { altitude: 3000, maxPitch: 0.45 });
      fly(40, pilot, (s) => (stallSpeed = Math.min(stallSpeed, s.indicatedAirspeed / KT)));
      // JSBSim's airspeed has no pitot error, so it is calibrated airspeed.
      expect(stallSpeed).toBeGreaterThan(kcas - 4);
      expect(stallSpeed).toBeLessThan(kcas + 4);
    }
  });
});
