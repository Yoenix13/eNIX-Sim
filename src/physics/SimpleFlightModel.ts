import { airDensity, SEA_LEVEL_DENSITY } from './atmosphere';
import { C172, type AircraftParams } from './c172';
import {
  approach,
  bodyToNed,
  clamp,
  cross,
  eulerFromQuat,
  integrateQuat,
  length,
  nedToBody,
  quatFromEuler,
  scale,
  type Quat,
  type Vec3,
} from './math';
import type {
  AircraftState,
  ControlInputs,
  Environment,
  FlightModel,
  FlightPhase,
  InitialConditions,
  SurfacePositions,
} from './types';
import { NEUTRAL_SURFACES } from './types';

const GRAVITY = 9.80665;
// WGS84 ellipsoid, to turn north/east meters into latitude/longitude.
const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;

/**
 * A small "six degrees of freedom" flight model.
 *
 * Every step it:
 *  1. works out how the air flows over the aircraft (airspeed, angle of attack, sideslip),
 *  2. turns that into forces (lift, drag, side force, thrust, gravity) and
 *     moments (pitch, roll, yaw) using the coefficients in `c172.ts`,
 *  3. on the runway, adds wheel forces: the ground holds the aircraft up, tyres stop it
 *     sliding sideways, brakes and rolling friction slow it, the nose wheel steers it,
 *  4. integrates: force / mass → velocity → position, moment / inertia → rotation rate → attitude.
 *
 * It is deliberately simple and self-contained (no Cesium, no DOM), so it can be unit tested
 * in Node and replaced by JSBSim later without touching the rest of the app.
 */
export class SimpleFlightModel implements FlightModel {
  private readonly p: AircraftParams;

  // ---- integrated state ----
  private lat = 0;
  private lon = 0;
  private height = 0;
  /** Velocity over the ground in the NED frame, m/s. */
  private velocity: Vec3 = [0, 0, 0];
  /** Body → NED attitude. */
  private attitude: Quat = [1, 0, 0, 0];
  /** Body rotation rates [roll p, pitch q, yaw r], rad/s. */
  private omega: Vec3 = [0, 0, 0];
  private engine = 0; // what the engine is producing, 0…1 (lags the lever)
  private flapsDeg = 0;
  private phase: FlightPhase = 'ground';
  private lastTouchdownRate: number | null = null;

  // ---- last-step values reported in the state ----
  private last = {
    throttle: 0,
    brakes: 0,
    flapsNotch: 0,
    pitchTrim: 0,
    alpha: 0,
    beta: 0,
    trueAirspeed: 0,
    density: SEA_LEVEL_DENSITY,
    groundHeight: 0,
    geoidOffset: 0,
    stall: false,
    surfaces: { ...NEUTRAL_SURFACES } as SurfacePositions,
  };

  constructor(params: AircraftParams = C172) {
    this.p = params;
  }

  reset(ic: InitialConditions): void {
    this.lat = ic.latitude;
    this.lon = ic.longitude;
    this.height = ic.height;
    this.attitude = quatFromEuler(ic.heading, 0, 0);
    this.velocity = [Math.cos(ic.heading) * ic.airspeed, Math.sin(ic.heading) * ic.airspeed, 0];
    this.omega = [0, 0, 0];
    this.engine = 0;
    this.flapsDeg = 0;
    this.phase = ic.onGround ? 'ground' : 'air';
    this.lastTouchdownRate = null;
    this.last.groundHeight = ic.onGround ? ic.height : ic.height - 1000;
    this.last.geoidOffset = ic.geoidOffset;
  }

  step(dt: number, controls: ControlInputs, env: Environment): void {
    if (dt <= 0) return;
    this.last.groundHeight = env.groundHeight;
    this.last.geoidOffset = env.geoidOffset;
    if (this.phase === 'crashed') return;

    const p = this.p;
    const c = sanitize(controls, p.flapNotchesDeg.length - 1);
    this.last.throttle = c.throttle;
    this.last.brakes = c.brakes;
    this.last.flapsNotch = c.flapsNotch;
    this.last.pitchTrim = c.pitchTrim;

    // Engine follows the lever with a short lag; flaps run slowly to the selected notch.
    this.engine += (c.throttle - this.engine) * Math.min(1, dt / p.engineSpoolTime);
    this.flapsDeg = approach(this.flapsDeg, p.flapNotchesDeg[c.flapsNotch], p.flapSpeedDegPerSec * dt);

    // ---------- 1. Airflow ----------
    const rho = airDensity(this.height - env.geoidOffset);
    const airVelocityNed: Vec3 = [
      this.velocity[0] - env.windNorth,
      this.velocity[1] - env.windEast,
      this.velocity[2] - env.windDown,
    ];
    const vb = nedToBody(this.attitude, airVelocityNed); // [u, v, w]
    const V = length(vb);
    const alpha = V > 0.5 ? Math.atan2(vb[2], vb[0]) : 0;
    const beta = V > 0.5 ? Math.asin(clamp(vb[1] / V, -1, 1)) : 0;
    const qbar = 0.5 * rho * V * V; // dynamic pressure
    const Vd = Math.max(V, 5); // keeps the rate-damping terms finite when nearly stopped

    // Control surfaces. Stick back (pitch +1) = elevator trailing edge up = negative deflection.
    // The trim tab moves the elevator's resting point; the yoke works on top of it.
    const de = -clamp(c.pitch + c.pitchTrim * p.trimAuthority, -1, 1) * p.maxElevator;
    const da = c.roll * p.maxAileron;
    const dr = c.yaw * p.maxRudder;
    const flapFrac = this.flapsDeg / p.flapNotchesDeg[p.flapNotchesDeg.length - 1];
    // For the 3D model: stick right (da > 0) puts the left aileron down and the right one up.
    // This model moves its surfaces instantly, with no actuator lag.
    this.last.surfaces = { elevator: de, aileronLeft: da, aileronRight: -da, rudder: dr, noseWheelSteer: 0 };

    // ---------- 2. Aerodynamic coefficients ----------
    const [pr, qr, rr] = this.omega;
    const liftCoeff = this.liftCoefficient(alpha, flapFrac);
    const CL = liftCoeff.CL + p.CLq * ((qr * p.chord) / (2 * Vd)) + p.CLde * de;
    const plateDrag = 1.8 * Math.sin(alpha) ** 2; // a stalled wing behaves like a flat plate
    const CD = Math.max(p.CD0 + p.inducedDragK * CL * CL + p.flapsFullCD * flapFrac, plateDrag);
    const CY = p.CYbeta * beta + p.CYdr * dr;

    const rollNd = (pr * p.wingSpan) / (2 * Vd);
    const yawNd = (rr * p.wingSpan) / (2 * Vd);
    const pitchNd = (qr * p.chord) / (2 * Vd);
    const Cl = p.Clbeta * beta + p.Clp * rollNd + p.Clr * yawNd + p.Clda * da;
    const Cm = p.Cm0 + p.Cmalpha * alpha + p.Cmq * pitchNd + p.Cmde * de + p.flapsFullCm * flapFrac;
    const Cn = p.Cnbeta * beta + p.Cnr * yawNd + p.Cnda * da + p.Cndr * dr;

    // ---------- 3. Forces and moments in the body frame ----------
    const lift = qbar * p.wingArea * CL;
    const drag = qbar * p.wingArea * CD;
    const side = qbar * p.wingArea * CY;
    // Drag points against the airflow; lift is square to it, in the plane of symmetry.
    const dragDir: Vec3 = V > 0.5 ? scale(vb, -1 / V) : [0, 0, 0];
    const liftDir: Vec3 = [Math.sin(alpha), 0, -Math.cos(alpha)];
    const thrust = this.thrust(V, rho);

    const forceBody: Vec3 = [
      dragDir[0] * drag + liftDir[0] * lift + thrust,
      dragDir[1] * drag + side,
      dragDir[2] * drag + liftDir[2] * lift,
    ];
    const momentBody: Vec3 = [
      qbar * p.wingArea * p.wingSpan * Cl,
      qbar * p.wingArea * p.chord * Cm,
      qbar * p.wingArea * p.wingSpan * Cn,
    ];

    const forceNed = bodyToNed(this.attitude, forceBody);
    forceNed[2] += p.mass * GRAVITY;

    // ---------- 4. Integrate ----------
    if (this.phase === 'ground') {
      this.stepOnGround(dt, c, forceNed, momentBody[1], env);
    } else {
      this.stepInAir(dt, forceNed, momentBody, env);
    }

    this.last.alpha = alpha;
    this.last.beta = beta;
    this.last.trueAirspeed = V;
    this.last.density = rho;
    this.last.stall = this.phase === 'air' && V > 10 && alpha > liftCoeff.stallAlpha - (2 * Math.PI) / 180;
  }

  getState(): AircraftState {
    const { heading, pitch, roll } = eulerFromQuat(this.attitude);
    const gs = Math.hypot(this.velocity[0], this.velocity[1]);
    const tas = this.last.trueAirspeed;
    const p = this.p;
    return {
      latitude: this.lat,
      longitude: this.lon,
      height: this.height,
      altitudeMsl: this.height - this.last.geoidOffset,
      altitudeAgl: Math.max(0, this.height - this.last.groundHeight),
      heading,
      pitch,
      roll,
      indicatedAirspeed: tas * Math.sqrt(this.last.density / SEA_LEVEL_DENSITY),
      trueAirspeed: tas,
      groundSpeed: gs,
      verticalSpeed: -this.velocity[2],
      alpha: this.last.alpha,
      beta: this.last.beta,
      throttle: this.last.throttle,
      flapsDeg: this.flapsDeg,
      flapsNotch: this.last.flapsNotch,
      pitchTrim: this.last.pitchTrim,
      brakes: this.last.brakes,
      engineRpm: Math.min(p.maxRpm, p.idleRpm + this.engine * (1650 + 12 * tas)),
      phase: this.phase,
      stallWarning: this.last.stall,
      lastTouchdownRate: this.lastTouchdownRate,
      surfaces: { ...this.last.surfaces },
    };
  }

  // ---------------------------------------------------------------------------

  /** Lift coefficient for an angle of attack, with a stall and flat-plate behaviour past it. */
  private liftCoefficient(alpha: number, flapFrac: number): { CL: number; stallAlpha: number } {
    const p = this.p;
    const flapCL = p.flapsFullCL * flapFrac;
    const stallAlpha = (p.CLmax - p.CL0) / p.CLalpha;
    const negStallAlpha = (-1.0 - p.CL0) / p.CLalpha;
    const plate = 1.1 * Math.sin(2 * alpha);
    if (alpha > stallAlpha) {
      // Past the stall the lift falls away quickly, down to what a flat plate would make.
      return { CL: Math.max(p.CLmax + flapCL - 2 * (alpha - stallAlpha), plate), stallAlpha };
    }
    if (alpha < negStallAlpha) {
      return { CL: Math.min(-1.0 + flapCL + 2 * (negStallAlpha - alpha), plate), stallAlpha };
    }
    return { CL: p.CL0 + p.CLalpha * alpha + flapCL, stallAlpha };
  }

  /** Propeller thrust: limited by engine power at speed, by a static cap when slow. */
  private thrust(airspeed: number, rho: number): number {
    const p = this.p;
    const sigma = rho / SEA_LEVEL_DENSITY;
    const powerLimited = (p.maxPower * p.propEfficiency) / Math.max(airspeed, 1);
    return this.engine * sigma * Math.min(p.staticThrust, powerLimited);
  }

  /** Free flight: full rigid-body equations. */
  private stepInAir(dt: number, forceNed: Vec3, moment: Vec3, env: Environment): void {
    const p = this.p;
    const [Ix, Iy, Iz] = p.inertia;
    const I: Vec3 = [Ix, Iy, Iz];

    // Euler's rotation equation: I·ω̇ = M − ω × (I·ω).
    const Iw: Vec3 = [Ix * this.omega[0], Iy * this.omega[1], Iz * this.omega[2]];
    const gyro = cross(this.omega, Iw);
    for (let i = 0; i < 3; i++) this.omega[i] += ((moment[i] - gyro[i]) / I[i]) * dt;
    this.attitude = integrateQuat(this.attitude, this.omega, dt);

    for (let i = 0; i < 3; i++) this.velocity[i] += (forceNed[i] / p.mass) * dt;
    this.move(dt);

    if (this.height <= env.groundHeight) this.touchDown(env);
  }

  /** Wheels on the ground: the runway carries the weight and the tyres steer. */
  private stepOnGround(dt: number, c: ControlInputs, forceNed: Vec3, pitchMoment: number, env: Environment): void {
    const p = this.p;
    let { heading, pitch } = eulerFromQuat(this.attitude);
    const fwd: Vec3 = [Math.cos(heading), Math.sin(heading), 0];

    // Vertical: the ground pushes back as long as the net force points down.
    const normal = Math.max(0, forceNed[2]);
    if (forceNed[2] < 0) {
      // Lift is more than weight: we are flying.
      this.velocity = [this.velocity[0], this.velocity[1], (forceNed[2] / p.mass) * dt];
      this.phase = 'air';
      this.omega = [0, this.omega[1], 0];
      this.move(dt);
      return;
    }

    // Along the runway: engine and drag, minus rolling friction and brakes.
    let speed = this.velocity[0] * fwd[0] + this.velocity[1] * fwd[1];
    const along = forceNed[0] * fwd[0] + forceNed[1] * fwd[1];
    const friction = (p.rollingFriction + c.brakes * p.brakeFriction) * normal;
    if (Math.abs(speed) < 0.05 && Math.abs(along) <= friction) {
      speed = 0; // standing still: friction holds it
    } else {
      const dir = Math.abs(speed) > 0.05 ? Math.sign(speed) : Math.sign(along);
      const next = speed + ((along - dir * friction) / p.mass) * dt;
      speed = Math.sign(next) !== Math.sign(speed) && speed !== 0 ? 0 : next; // friction never reverses motion
    }

    // Nose wheel steering, softer at speed so the runway is not twitchy.
    const steer = c.yaw * p.maxNoseWheelSteer * clamp(1 - Math.abs(speed) / 45, 0.2, 1);
    this.last.surfaces.noseWheelSteer = steer;
    const yawRate = (speed * Math.tan(steer)) / p.wheelbase;
    heading += yawRate * dt;

    // Pitch about the main wheels: aerodynamic moment against the weight on the nose wheel.
    const Iy = p.inertia[1] + p.mass * p.cgAheadOfMains ** 2;
    let pitchRate = this.omega[1] + ((pitchMoment - normal * p.cgAheadOfMains) / Iy) * dt;
    pitch += pitchRate * dt;
    if (pitch <= 0 && pitchRate <= 0) {
      pitch = 0; // nose wheel on the runway
      pitchRate = 0;
    }
    if (pitch >= p.tailStrikePitch) {
      pitch = p.tailStrikePitch; // tail skid on the runway
      pitchRate = Math.min(pitchRate, 0);
    }

    this.attitude = quatFromEuler(heading, pitch, 0);
    this.omega = [0, pitchRate, yawRate];
    this.velocity = [fwd[0] * speed, fwd[1] * speed, 0];
    this.move(dt);
    this.height = env.groundHeight; // follow the terrain (and terrain detail loading in)
  }

  /** The wheels just reached the ground from the air. */
  private touchDown(env: Environment): void {
    const sinkRate = this.velocity[2];
    const { heading, pitch, roll } = eulerFromQuat(this.attitude);
    this.height = env.groundHeight;
    this.lastTouchdownRate = sinkRate;

    const tooHard = sinkRate > this.p.crashSinkRate;
    const badAttitude = Math.abs(roll) > (25 * Math.PI) / 180 || pitch < (-10 * Math.PI) / 180;
    if (tooHard || badAttitude) {
      this.phase = 'crashed';
      this.velocity = [0, 0, 0];
      this.omega = [0, 0, 0];
      return;
    }

    this.phase = 'ground';
    this.attitude = quatFromEuler(heading, clamp(pitch, 0, this.p.tailStrikePitch), 0);
    this.velocity = [this.velocity[0], this.velocity[1], 0];
    this.omega = [0, 0, 0];
  }

  /** Moves the position by the current velocity (NED meters → latitude, longitude, height). */
  private move(dt: number): void {
    const s = Math.sin(this.lat);
    const d = 1 - WGS84_E2 * s * s;
    const meridianRadius = (WGS84_A * (1 - WGS84_E2)) / Math.pow(d, 1.5);
    const primeRadius = WGS84_A / Math.sqrt(d);
    this.lat += (this.velocity[0] * dt) / (meridianRadius + this.height);
    this.lon += (this.velocity[1] * dt) / ((primeRadius + this.height) * Math.cos(this.lat));
    this.height -= this.velocity[2] * dt;
  }
}

/** Clamps pilot inputs into their legal ranges so bad input can never blow up the physics. */
function sanitize(c: ControlInputs, maxNotch: number): ControlInputs {
  const finite = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);
  return {
    pitch: clamp(finite(c.pitch), -1, 1),
    roll: clamp(finite(c.roll), -1, 1),
    yaw: clamp(finite(c.yaw), -1, 1),
    throttle: clamp(finite(c.throttle), 0, 1),
    brakes: clamp(finite(c.brakes), 0, 1),
    flapsNotch: clamp(Math.round(finite(c.flapsNotch)), 0, maxNotch),
    pitchTrim: clamp(finite(c.pitchTrim), -1, 1),
  };
}
