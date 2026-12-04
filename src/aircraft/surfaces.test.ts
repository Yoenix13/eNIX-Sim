import { describe, expect, it } from 'vitest';
import { NEUTRAL_SURFACES, type AircraftState } from '../physics/types';
import { MAIN_WHEEL_RADIUS, SurfaceAnimator, surfaceAngles } from './surfaces';

const DEG = Math.PI / 180;

function state(over: Partial<AircraftState> = {}): AircraftState {
  return {
    latitude: 0, longitude: 0, height: 0, altitudeMsl: 0, altitudeAgl: 0,
    heading: 0, pitch: 0, roll: 0,
    indicatedAirspeed: 0, trueAirspeed: 0, groundSpeed: 0, verticalSpeed: 0, alpha: 0, beta: 0,
    throttle: 0, flapsDeg: 0, flapsNotch: 0, pitchTrim: 0, brakes: 0, engineRpm: 0,
    phase: 'ground', stallWarning: false, lastTouchdownRate: null,
    surfaces: { ...NEUTRAL_SURFACES },
    ...over,
  };
}

const still = { propeller: 0, mainWheels: 0, noseWheel: 0 };

describe('surfaceAngles', () => {
  it('is all zero for neutral controls', () => {
    for (const angle of Object.values(surfaceAngles(state(), still))) expect(angle).toBe(0);
  });

  it('right roll: left aileron trailing edge down, right one up', () => {
    const a = surfaceAngles(state({ surfaces: { ...NEUTRAL_SURFACES, aileronLeft: 15 * DEG, aileronRight: -20 * DEG } }), still);
    expect(a.aileron_left).toBeCloseTo(15 * DEG);
    expect(a.aileron_right).toBeCloseTo(-20 * DEG);
  });

  it('pitch up: elevator trailing edge up (negative)', () => {
    expect(surfaceAngles(state({ surfaces: { ...NEUTRAL_SURFACES, elevator: -28 * DEG } }), still).elevator).toBeCloseTo(-28 * DEG);
  });

  it('right rudder: rudder trailing edge right, nose wheel right (positive)', () => {
    const a = surfaceAngles(state({ surfaces: { ...NEUTRAL_SURFACES, rudder: 16 * DEG, noseWheelSteer: 10 * DEG } }), still);
    expect(a.rudder).toBeGreaterThan(0);
    expect(a.nose_gear).toBeGreaterThan(0);
  });

  it('flaps: both trailing edges down by the flap angle', () => {
    const a = surfaceAngles(state({ flapsDeg: 30 }), still);
    expect(a.flap_left).toBeCloseTo(30 * DEG);
    expect(a.flap_right).toBeCloseTo(30 * DEG);
  });
});

describe('SurfaceAnimator', () => {
  it('rolls the wheels forward with the ground speed', () => {
    const anim = new SurfaceAnimator();
    const a = anim.update(state({ groundSpeed: 0.19 }), 1); // one radius per second
    expect(a.wheel_left).toBeCloseTo(0.19 / MAIN_WHEEL_RADIUS);
    expect(a.wheel_right).toBe(a.wheel_left);
    expect(a.wheel_nose).toBeGreaterThan(a.wheel_left); // the smaller nose wheel turns faster
  });

  it('lets the wheels spin down in the air', () => {
    const anim = new SurfaceAnimator();
    anim.update(state({ groundSpeed: 30 }), 0.1);
    const a1 = anim.update(state({ phase: 'air', groundSpeed: 30 }), 0.1).wheel_left;
    let a2 = a1;
    for (let i = 0; i < 200; i++) a2 = anim.update(state({ phase: 'air', groundSpeed: 30 }), 0.1).wheel_left;
    const b = anim.update(state({ phase: 'air', groundSpeed: 30 }), 0.1).wheel_left;
    expect(Math.abs(b - a2)).toBeLessThan(0.01); // nearly stopped after 20 s
  });

  it('turns the propeller forward and caps its visual speed', () => {
    const anim = new SurfaceAnimator();
    const a = anim.update(state({ engineRpm: 2400 }), 0.01).propeller;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(8.5 * 2 * Math.PI * 0.01 + 1e-9);
  });
});
