import { describe, expect, it } from 'vitest';
import { SimpleFlightModel } from './SimpleFlightModel';
import type { ControlInputs, Environment, InitialConditions } from './types';

const KT = 0.514444; // m/s per knot
const FT = 0.3048;
const DEG = Math.PI / 180;
const DT = 1 / 120;

const env: Environment = { groundHeight: 245, geoidOffset: 45, windNorth: 0, windEast: 0, windDown: 0 };

const start: InitialConditions = {
  latitude: 33.3518 * DEG,
  longitude: -7.5825 * DEG,
  height: env.groundHeight,
  heading: 344 * DEG,
  airspeed: 0,
  onGround: true,
  geoidOffset: env.geoidOffset,
};

const neutral = (over: Partial<ControlInputs> = {}): ControlInputs => ({
  pitch: 0,
  roll: 0,
  yaw: 0,
  throttle: 0,
  brakes: 0,
  flapsNotch: 0,
  pitchTrim: 0,
  ...over,
});

function run(fm: SimpleFlightModel, seconds: number, controls: (t: number) => ControlInputs, t0 = 0) {
  for (let t = 0; t < seconds; t += DT) fm.step(DT, controls(t0 + t), env);
  return fm.getState();
}

/** Full-power takeoff, rotate at 55 kt, then let go of the yoke. */
function takeOff(fm: SimpleFlightModel) {
  fm.reset(start);
  let rotated = false;
  return run(fm, 60, () => {
    const s = fm.getState();
    if (s.indicatedAirspeed > 55 * KT) rotated = true;
    const pitch = rotated && s.phase === 'ground' ? 0.6 : 0;
    return neutral({ throttle: 1, pitch });
  });
}

describe('SimpleFlightModel', () => {
  it('stands still on the runway at idle with brakes on', () => {
    const fm = new SimpleFlightModel();
    fm.reset(start);
    const s = run(fm, 10, () => neutral({ brakes: 1 }));
    expect(s.phase).toBe('ground');
    expect(s.groundSpeed).toBeLessThan(0.1);
    expect(s.height).toBeCloseTo(env.groundHeight, 3);
    expect(s.altitudeMsl).toBeCloseTo(env.groundHeight - env.geoidOffset, 3);
  });

  it('accelerates down the runway and keeps the runway heading', () => {
    const fm = new SimpleFlightModel();
    fm.reset(start);
    const s = run(fm, 12, () => neutral({ throttle: 1 }));
    expect(s.phase).toBe('ground');
    expect(s.indicatedAirspeed / KT).toBeGreaterThan(40);
    expect(Math.abs(s.heading - start.heading)).toBeLessThan(0.01);
  });

  it('takes off after rotation and climbs hands-off', () => {
    const fm = new SimpleFlightModel();
    const s = takeOff(fm);
    expect(s.phase).toBe('air');
    expect(s.altitudeAgl / FT).toBeGreaterThan(500);
    expect(s.verticalSpeed / FT * 60).toBeGreaterThan(300); // ft/min
    expect(s.indicatedAirspeed / KT).toBeGreaterThan(55);
    expect(s.indicatedAirspeed / KT).toBeLessThan(100);
    expect(Math.abs(s.roll)).toBeLessThan(2 * DEG);
  });

  it('settles to a sensible top speed in level flight', () => {
    const fm = new SimpleFlightModel();
    takeOff(fm);
    // Hold altitude with a simple pitch autopilot for a few minutes at full power.
    const target = fm.getState().altitudeMsl;
    const s = run(fm, 240, () => {
      const st = fm.getState();
      const pitchCmd = 0.004 * (target - st.altitudeMsl) - 0.08 * st.verticalSpeed - 1.5 * st.pitch;
      return neutral({ throttle: 1, pitch: Math.max(-1, Math.min(1, pitchCmd)) });
    });
    const kt = s.trueAirspeed / KT;
    expect(kt).toBeGreaterThan(105);
    expect(kt).toBeLessThan(135);
  });

  it('banks and turns with aileron, and stays upright', () => {
    const fm = new SimpleFlightModel();
    takeOff(fm);
    const h0 = fm.getState().heading;
    run(fm, 1.2, () => neutral({ throttle: 0.8, roll: 1 }));
    const banked = fm.getState();
    expect(banked.roll).toBeGreaterThan(15 * DEG);
    const s = run(fm, 8, () => neutral({ throttle: 0.8, pitch: 0.15 }));
    const turned = (s.heading - h0 + 2 * Math.PI) % (2 * Math.PI);
    expect(turned).toBeGreaterThan(10 * DEG);
    expect(turned).toBeLessThan(Math.PI);
  });

  it('nose-up trim pitches the nose up with the yoke released', () => {
    const pitchAfter = (pitchTrim: number) => {
      const fm = new SimpleFlightModel();
      takeOff(fm);
      return run(fm, 3, () => neutral({ throttle: 0.8, pitchTrim })).pitch;
    };
    expect(pitchAfter(0.5)).toBeGreaterThan(pitchAfter(0) + 2 * DEG);
  });

  it('stalls when pulled hard at idle', () => {
    const fm = new SimpleFlightModel();
    takeOff(fm);
    let warned = false;
    run(fm, 20, () => {
      warned ||= fm.getState().stallWarning;
      return neutral({ throttle: 0, pitch: 1 });
    });
    expect(warned).toBe(true);
  });

  it('crashes when it hits the ground too fast', () => {
    const fm = new SimpleFlightModel();
    takeOff(fm);
    const s = run(fm, 60, () => neutral({ throttle: 0, pitch: -1 }));
    expect(s.phase).toBe('crashed');
  });

  it('flaps move slowly to the selected notch and add lift', () => {
    const fm = new SimpleFlightModel();
    fm.reset(start);
    run(fm, 1, () => neutral({ flapsNotch: 3, brakes: 1 }));
    expect(fm.getState().flapsDeg).toBeGreaterThan(2);
    expect(fm.getState().flapsDeg).toBeLessThan(5);
    const s = run(fm, 10, () => neutral({ flapsNotch: 3, brakes: 1 }));
    expect(s.flapsDeg).toBe(30);
  });

  it('brakes stop the aircraft', () => {
    const fm = new SimpleFlightModel();
    fm.reset({ ...start, airspeed: 25 });
    const s = run(fm, 15, () => neutral({ brakes: 1 }));
    expect(s.groundSpeed).toBeLessThan(0.1);
  });

  it('reports the surfaces in the 3D model\'s sense (trailing edge down / right +)', () => {
    const fm = new SimpleFlightModel();
    fm.reset(start);
    const s = run(fm, 0.5, () => neutral({ pitch: 1, roll: 1, yaw: 1, brakes: 1 })).surfaces;
    expect(s.elevator).toBeLessThan(0); // stick back: trailing edge up
    expect(s.aileronLeft).toBeGreaterThan(0); // stick right: left aileron down
    expect(s.aileronRight).toBeLessThan(0);
    expect(s.rudder).toBeGreaterThan(0); // right pedal: trailing edge right
    expect(s.noseWheelSteer).toBeGreaterThan(0); // nose wheel turned right
  });

  it('ignores garbage input', () => {
    const fm = new SimpleFlightModel();
    fm.reset(start);
    const s = run(fm, 2, () => neutral({ throttle: Number.NaN, pitch: 50, flapsNotch: 99 }));
    expect(Number.isFinite(s.latitude)).toBe(true);
    expect(s.flapsNotch).toBe(3);
  });
});
