import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ControlInputs, Environment, InitialConditions } from '../types';
import { JSBSimFlightModel } from './JSBSimFlightModel';

// The real WebAssembly build from public/jsbsim, loaded in Node.
const dir = new URL('../../../public/jsbsim/', import.meta.url);
const location = { moduleUrl: new URL('jsbsim.mjs', dir).href, assetDir: fileURLToPath(dir) };

const KT = 0.514444;
const FT = 0.3048;
const DEG = Math.PI / 180;
const DT = 1 / 120;

const env: Environment = { groundHeight: 245, geoidOffset: 45, windNorth: 0, windEast: 0, windDown: 0 };
const start: InitialConditions = {
  latitude: 33.3522 * DEG,
  longitude: -7.5827 * DEG,
  height: env.groundHeight,
  heading: 344 * DEG,
  airspeed: 0,
  onGround: true,
  geoidOffset: env.geoidOffset,
};
const neutral = (over: Partial<ControlInputs> = {}): ControlInputs => ({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0, ...over,
});

let fm: JSBSimFlightModel;
beforeAll(async () => {
  fm = await JSBSimFlightModel.create(location);
});

function run(seconds: number, controls: () => ControlInputs) {
  for (let t = 0; t < seconds; t += DT) fm.step(DT, controls(), env);
  return fm.getState();
}

/** Heading error → rudder, and keep the wings level: a minimal "pilot" for tests. */
function pilot(over: Partial<ControlInputs>, targetHeading = start.heading): ControlInputs {
  const s = fm.getState();
  const err = Math.atan2(Math.sin(targetHeading - s.heading), Math.cos(targetHeading - s.heading));
  return neutral({ yaw: Math.max(-1, Math.min(1, err * 4)), roll: Math.max(-1, Math.min(1, -s.roll * 3)), ...over });
}

function takeOff() {
  fm.reset(start);
  return run(45, () => {
    const s = fm.getState();
    const pitch = s.indicatedAirspeed > 55 * KT ? (s.pitch < 8 * DEG ? 0.5 : 0) : 0;
    return pilot({ throttle: 1, pitch });
  });
}

describe('JSBSimFlightModel (c172p)', () => {
  it('sits on the runway with the wheels on the ground', () => {
    fm.reset(start);
    const s = run(5, () => neutral({ brakes: 1 }));
    expect(s.phase).toBe('ground');
    expect(s.groundSpeed).toBeLessThan(0.2);
    // Wheels within a few centimeters of the runway (the tyres and springs compress a little).
    expect(Math.abs(s.height - env.groundHeight)).toBeLessThan(0.15);
    expect((s.heading / DEG).toFixed(0)).toBe('344');
    expect(s.engineRpm).toBeGreaterThan(400); // engine running at idle
  });

  it('turns right on the ground with right rudder', () => {
    fm.reset(start);
    const s = run(4, () => neutral({ throttle: 0.4, yaw: 1 }));
    const turned = Math.atan2(Math.sin(s.heading - start.heading), Math.cos(s.heading - start.heading));
    expect(turned).toBeGreaterThan(10 * DEG);
  });

  it('flaps follow the lever', () => {
    fm.reset(start);
    const s = run(6, () => neutral({ flapsNotch: 3, brakes: 1 }));
    expect(s.flapsDeg).toBeCloseTo(30, 0);
  });

  it('reports where the surfaces are, in the 3D model\'s sense (trailing edge down / right +)', () => {
    fm.reset(start);
    // Stick back and right, right pedal, standing still with the brakes on.
    const s = run(1, () => neutral({ pitch: 1, roll: 1, yaw: 1, brakes: 1 })).surfaces;
    expect(s.elevator).toBeLessThan(-20 * DEG); // trailing edge up
    expect(s.aileronLeft).toBeGreaterThan(10 * DEG); // left aileron down: the left wing rises
    expect(s.aileronRight).toBeLessThan(-10 * DEG); // right aileron up
    expect(s.rudder).toBeGreaterThan(10 * DEG); // trailing edge right: nose right
    expect(s.noseWheelSteer).toBeCloseTo(10 * DEG, 2); // nose wheel turned right, c172p max 10°

    const opposite = run(1, () => neutral({ pitch: -1, roll: -1, yaw: -1, brakes: 1 })).surfaces;
    expect(opposite.elevator).toBeGreaterThan(15 * DEG);
    expect(opposite.aileronLeft).toBeLessThan(-10 * DEG);
    expect(opposite.rudder).toBeLessThan(-10 * DEG);
    expect(opposite.noseWheelSteer).toBeLessThan(0);
  });

  it('takes off and climbs', () => {
    const s = takeOff();
    expect(s.phase).toBe('air');
    expect(s.altitudeAgl / FT).toBeGreaterThan(300);
    expect(s.verticalSpeed / FT * 60).toBeGreaterThan(200);
    expect(Math.abs(s.roll)).toBeLessThan(15 * DEG);
  });

  it('pulls the nose up with the stick back and rolls right with right aileron', () => {
    takeOff();
    const p0 = fm.getState().pitch;
    run(1, () => neutral({ throttle: 1, pitch: 0.6 }));
    expect(fm.getState().pitch).toBeGreaterThan(p0);
    run(1.5, () => neutral({ throttle: 1, roll: 1 }));
    expect(fm.getState().roll).toBeGreaterThan(15 * DEG);
  });

  it('yaws right in flight with right rudder', () => {
    takeOff();
    const h0 = fm.getState().heading;
    const s = run(2, () => neutral({ throttle: 1, yaw: 1 }));
    const turned = Math.atan2(Math.sin(s.heading - h0), Math.cos(s.heading - h0));
    expect(turned).toBeGreaterThan(3 * DEG);
  });

  it('crashes when flown into the ground', () => {
    takeOff();
    const s = run(60, () => neutral({ throttle: 1, pitch: -1 }));
    expect(s.phase).toBe('crashed');
  });

  it('trims an air start the same whatever the last flight did', () => {
    const air = { ...start, height: env.groundHeight + 900, airspeed: 100 * KT, onGround: false };
    fm.reset(air);
    const clean = run(5, () => neutral({ throttle: 0.85 }));
    run(2, () => neutral({ throttle: 1, pitch: -1 }));
    fm.reset(start); // a standing start in between used to leave JSBSim flying tail first
    fm.reset(air);
    const again = run(5, () => neutral({ throttle: 0.85 }));
    expect(again.pitch).toBeCloseTo(clean.pitch, 3);
  });

  it('starts again cleanly after a reset', () => {
    fm.reset(start);
    const s = fm.getState();
    expect(s.phase).toBe('ground');
    expect(s.lastTouchdownRate).toBeNull();
  });

  it('flies straight hands-off in solo cruise thanks to the ground-adjusted tabs', () => {
    fm.reset({ ...start, height: env.groundHeight + 900, airspeed: 100 * KT, onGround: false });
    const s = run(60, () => neutral({ throttle: 0.85 }));
    expect(s.phase).toBe('air');
    expect(Math.abs(s.roll)).toBeLessThan(8 * DEG);
  });

  it('still rolls left in a full-power climb: torque and P-factor are not rigged out', () => {
    fm.reset({ ...start, height: env.groundHeight + 900, airspeed: 76 * KT, onGround: false });
    const s = run(10, () => neutral({ throttle: 1 }));
    expect(s.roll).toBeLessThan(-5 * DEG);
  });

  it('nose-up trim raises the nose and slows the aircraft, hands off', () => {
    const fly = (pitchTrim: number) => {
      fm.reset({ ...start, height: env.groundHeight + 900, airspeed: 100 * KT, onGround: false });
      return run(15, () => neutral({ throttle: 0.85, pitchTrim }));
    };
    const untrimmed = fly(0);
    const noseUp = fly(0.3);
    expect(noseUp.indicatedAirspeed).toBeLessThan(untrimmed.indicatedAirspeed - 5 * KT);
    expect(noseUp.pitchTrim).toBeCloseTo(0.3);
  });
});
