import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ControlInputs, Environment, GroundSlope, GroundSurface, InitialConditions } from '../types';
import { JSBSimFlightModel } from './JSBSimFlightModel';

/**
 * The ground JSBSim rolls on: a sloped plane (a sloped runway) and grass. Flown through the
 * same `FlightModel` interface the sim uses, on JSBSim's own c172p.
 */

const dir = new URL('../../../public/jsbsim/', import.meta.url);
const location = { moduleUrl: new URL('jsbsim.mjs', dir).href, assetDir: fileURLToPath(dir) };

const KT = 0.514444;
const DEG = Math.PI / 180;
const DT = 1 / 120;
const EARTH_RADIUS = 6_371_000;
const LAT = 33.3522 * DEG;
const LON = -7.5827 * DEG;

const neutral = (over: Partial<ControlInputs> = {}): ControlInputs => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0, ...over,
});
const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));

let fm: JSBSimFlightModel;
beforeAll(async () => {
  fm = await JSBSimFlightModel.create(location);
});

/** Starts parked at sea level, nose north, on ground rising `rise` per meter northwards. */
function start(rise: number, surface: GroundSurface = 'paved'): { env: Environment; slope: GroundSlope } {
  const slope: GroundSlope = { latitude: LAT, longitude: LON, north: rise, east: 0 };
  const ic: InitialConditions = {
    latitude: LAT, longitude: LON, height: 0, heading: 0, airspeed: 0, onGround: true, geoidOffset: 0, groundSlope: slope, surface,
  };
  fm.reset(ic);
  return { env: { groundHeight: 0, geoidOffset: 0, windNorth: 0, windEast: 0, windDown: 0, groundSlope: slope, surface }, slope };
}

function fly(seconds: number, env: Environment, controls: () => ControlInputs, every?: () => void): void {
  for (let t = 0; t < seconds; t += DT) {
    fm.step(DT, controls(), env);
    every?.();
  }
}

/** Meters north of the start point. */
const north = () => (fm.getState().latitude - LAT) * EARTH_RADIUS;

describe('sloped ground', () => {
  it('sits nose-up on a 10 % upslope, the wheels on the slope', () => {
    start(0);
    fly(3, start(0).env, () => neutral({ brakes: 1 }));
    const levelPitch = fm.getState().pitch;
    const { env } = start(0.1);
    fly(3, env, () => neutral({ brakes: 1 }));
    const s = fm.getState();
    // The slope's 5.7°, and a little more as the weight moves aft onto the main struts.
    expect((s.pitch - levelPitch) / DEG).toBeGreaterThan(5.2);
    expect((s.pitch - levelPitch) / DEG).toBeLessThan(7.8);
    // Still on its wheels, at the slope's height where it stands.
    expect(s.phase).toBe('ground');
    expect(Math.abs(s.height - 0.1 * north())).toBeLessThan(0.3);
  });

  it('holds on its brakes, and rolls back down without them', () => {
    const { env } = start(0.1);
    fly(10, env, () => neutral({ brakes: 1 }));
    expect(Math.abs(north())).toBeLessThan(0.5);
    // Brakes off at idle: on the level it creeps forward; on a 10 % upslope gravity wins.
    fly(10, env, () => neutral());
    expect(north()).toBeLessThan(-3);
  });

  it('accelerates faster down a slope than up it', () => {
    const roll = (rise: number) => {
      const { env } = start(rise);
      fly(8, env, () => neutral({ throttle: 1, yaw: clamp(4 * Math.atan2(Math.sin(-fm.getState().heading), Math.cos(-fm.getState().heading))) }));
      return fm.getState().groundSpeed;
    };
    expect(roll(-0.1)).toBeGreaterThan(roll(0) + 2);
    expect(roll(0)).toBeGreaterThan(roll(0.1) + 2);
  });
});

describe('grass', () => {
  // POH: on dry grass add 15 % of the total distance over a 50 ft obstacle (1,625 ft at 2,400 lb),
  // about +25 % on the 890 ft ground roll; the light test aircraft gets a little less.
  it('lengthens the takeoff roll by about a fifth', () => {
    const groundRoll = (surface: GroundSurface) => {
      const { env } = start(0, surface);
      let distance = 0;
      let yoke = 0;
      fly(40, env, () => {
        const s = fm.getState();
        const heading = Math.atan2(Math.sin(-s.heading), Math.cos(-s.heading));
        yoke = s.indicatedAirspeed > 55 * KT ? Math.min(0.6, yoke + DT * 0.8) : 0;
        return neutral({ throttle: 1, flapsNotch: 1, yaw: clamp(4 * heading), pitch: yoke });
      }, () => {
        const s = fm.getState();
        if (s.phase === 'ground') distance += s.groundSpeed * DT;
      });
      expect(fm.getState().phase).toBe('air');
      return distance;
    };
    const ratio = groundRoll('grass') / groundRoll('paved');
    expect(ratio).toBeGreaterThan(1.12);
    expect(ratio).toBeLessThan(1.35);
  });
});
