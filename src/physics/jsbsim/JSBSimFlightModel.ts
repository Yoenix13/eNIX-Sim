import { add, bodyToNed, clamp, quatFromEuler, scale, type Vec3 } from '../math';
import type {
  AircraftState,
  ControlInputs,
  Environment,
  FlightModel,
  FlightPhase,
  GroundSlope,
  GroundSurface,
  InitialConditions,
} from '../types';
import { loadJSBSim, type JSBSimBridge, type JSBSimLocation } from './module';

const FT = 0.3048; // meters per foot
const KT = 0.514444; // m/s per knot
const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;

/** JSBSim runs at this fixed rate; longer steps are split into several. */
const JSBSIM_DT = 1 / 120;
/** Touchdowns harder than this (m/s down) count as a crash. ≈ 1,000 ft/min. */
const CRASH_SINK_RATE = 5.1;
/** The c172p wing stalls at 0.28 rad angle of attack; warn a little before, like the stall horn. */
const STALL_WARNING_ALPHA = 0.24;

/**
 * How far the trim wheel moves the elevator, in JSBSim's pitch-trim units (a fraction of full
 * elevator travel). Measured on the tuned c172p: hands-off flight needs about -0.08 at 60 kt
 * with flaps 30 and +0.21 at 105 kt, so ±0.4 covers every speed with margin to spare.
 */
const PITCH_TRIM_AUTHORITY = 0.4;

/**
 * Ground-adjustable tabs. A real 172 has fixed tabs on an aileron and on the rudder that a
 * mechanic bends until the aircraft flies straight hands-off in cruise. Without them the c172p
 * rolls left (propeller torque) by about 2° every second. Values found by trimming JSBSim at
 * 105 kt, 2,640 RPM: hands-off, the wings then stay within half a degree for a minute.
 * Like the real aircraft, the rigging only holds near cruise power: at full power and climb
 * speed the left-turning tendency is stronger, so the pilot holds right rudder.
 * In JSBSim units: aileron positive = roll right; rudder positive = nose LEFT.
 */
const AILERON_TAB = 0.039;
const RUDDER_TAB = -0.003;

const NEUTRAL_CONTROLS: ControlInputs = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brakes: 0, flapsNotch: 0, pitchTrim: 0 };

/**
 * Ground friction by surface, as factors on the c172p's own pavement coefficients (static 0.8,
 * rolling 0.02). Grass rolls at 0.08, so that the takeoff roll grows by about a fifth as the
 * C172P POH says for a dry grass runway (`ground.test.ts`), and grips less for braking and steering.
 */
const SURFACE_FRICTION: Record<GroundSurface, { static: number; rolling: number }> = {
  paved: { static: 1, rolling: 1 },
  grass: { static: 0.7, rolling: 4 },
};

const LB = 0.45359237; // kg per pound
const AVGAS_LB_PER_LITER = 6 / 3.785411784; // avgas weighs 6 lb per US gallon

/** Every JSBSim property the sim reads or writes. Bound once, then used by number. */
const PROPS = {
  // pilot inputs
  elevator: 'fcs/elevator-cmd-norm',
  aileron: 'fcs/aileron-cmd-norm',
  rudder: 'fcs/rudder-cmd-norm',
  steer: 'fcs/steer-cmd-norm',
  throttle: 'fcs/throttle-cmd-norm',
  mixture: 'fcs/mixture-cmd-norm',
  leftBrake: 'fcs/left-brake-cmd-norm',
  rightBrake: 'fcs/right-brake-cmd-norm',
  flaps: 'fcs/flap-cmd-norm',
  pitchTrim: 'fcs/pitch-trim-cmd-norm',
  rollTrim: 'fcs/roll-trim-cmd-norm',
  yawTrim: 'fcs/yaw-trim-cmd-norm',
  // loading
  frontLeftSeat: 'inertia/pointmass-weight-lbs[0]',
  frontRightSeat: 'inertia/pointmass-weight-lbs[1]',
  rearLeftSeat: 'inertia/pointmass-weight-lbs[2]',
  rearRightSeat: 'inertia/pointmass-weight-lbs[3]',
  baggage: 'inertia/pointmass-weight-lbs[4]',
  leftTank: 'propulsion/tank[0]/contents-lbs',
  rightTank: 'propulsion/tank[1]/contents-lbs',
  weight: 'inertia/weight-lbs',
  // engine (phase 5 turns these into real switches)
  setRunning: 'propulsion/set-running',
  magnetos: 'propulsion/magneto_cmd',
  // world
  terrain: 'position/terrain-elevation-asl-ft',
  staticFriction: 'ground/static-friction-factor',
  rollingFriction: 'ground/rolling_friction-factor',
  windNorth: 'atmosphere/wind-north-fps',
  windEast: 'atmosphere/wind-east-fps',
  windDown: 'atmosphere/wind-down-fps',
  // initial conditions
  icLat: 'ic/lat-geod-rad',
  icLon: 'ic/long-gc-rad',
  icHeading: 'ic/psi-true-rad',
  icTerrain: 'ic/terrain-elevation-ft',
  icAgl: 'ic/h-agl-ft',
  icSpeed: 'ic/vc-kts',
  icU: 'ic/u-fps',
  icV: 'ic/v-fps',
  icW: 'ic/w-fps',
  icPitch: 'ic/theta-rad',
  icRoll: 'ic/phi-rad',
  // outputs
  lat: 'position/lat-geod-rad',
  lon: 'position/long-gc-rad',
  height: 'position/geod-alt-ft',
  heading: 'attitude/psi-rad',
  pitch: 'attitude/theta-rad',
  roll: 'attitude/phi-rad',
  calibratedSpeed: 'velocities/vc-kts',
  trueSpeed: 'velocities/vtrue-kts',
  groundSpeed: 'velocities/vg-fps',
  downSpeed: 'velocities/v-down-fps',
  alpha: 'aero/alpha-rad',
  beta: 'aero/beta-rad',
  rpm: 'propulsion/engine/engine-rpm',
  flapsDeg: 'fcs/flap-pos-deg',
  // surface positions (they lag the commands through the c172p's actuators)
  elevatorPos: 'fcs/elevator-pos-rad',
  leftAileronPos: 'fcs/left-aileron-pos-rad',
  rightAileronPos: 'fcs/right-aileron-pos-rad',
  rudderPos: 'fcs/rudder-pos-rad',
  noseSteer: 'fcs/steer-pos-deg[0]', // nose gear (contact 0); tied by JSBSim for steerable gear
  wow: 'gear/wow',
} as const;

type PropName = keyof typeof PROPS;

/** What is on board. Applied at the next `reset`. */
export interface Loading {
  /** Pilot and front passenger, kg each (0 = empty seat). */
  frontSeats: [number, number];
  /** Rear passengers, kg each. */
  rearSeats: [number, number];
  baggage: number; // kg
  /** Avgas in each wing tank, liters. */
  fuelPerTank: number;
}

/**
 * JSBSim (the open-source flight dynamics engine used by FlightGear and many research
 * simulators) running the official c172p model, behind the same `FlightModel`
 * interface as the simple phase 1 model.
 *
 * JSBSim tracks the aircraft's center of gravity in feet and knots. This adapter converts
 * to SI units and to the point the rest of the app expects: the ground under the main wheels,
 * which is where the 3D model's origin is. It also adds what JSBSim does not do itself:
 * deciding when a touchdown or a wingtip strike is a crash.
 */
export class JSBSimFlightModel implements FlightModel {
  private readonly h: Record<PropName, number>;
  /** From the center of gravity to the ground point between the main wheels, meters, body axes. */
  private readonly wheelOffset: Vec3;
  /** Contact points that are not wheels (wingtips, nose, tail). Touching with them is a crash. */
  private readonly structureContacts: number[] = [];

  private phase: FlightPhase = 'ground';
  private lastTouchdownRate: number | null = null;
  private sinkRate = 0;
  private geoidOffset = 0;
  private groundHeight = 0;
  private inputs: ControlInputs = { ...NEUTRAL_CONTROLS };
  /**
   * Pitch trim JSBSim found when starting in the air, so an air start flies level hands-off.
   * The pilot's trim wheel works on top of it. Zero for ground starts.
   */
  private startTrim = 0;
  private loading: Loading | null = null;
  private crashedState: AircraftState | null = null;

  /** Loads the WebAssembly module and the c172p. */
  static async create(location: JSBSimLocation, model = 'c172p'): Promise<JSBSimFlightModel> {
    const bridge = await loadJSBSim(location);
    if (!bridge.loadModel(model)) throw new Error(`JSBSim could not load the aircraft "${model}"`);
    return new JSBSimFlightModel(bridge);
  }

  private constructor(private readonly fdm: JSBSimBridge) {
    fdm.setDt(JSBSIM_DT);
    const handles = {} as Record<PropName, number>;
    for (const key of Object.keys(PROPS) as PropName[]) {
      handles[key] = fdm.bind(PROPS[key]);
      if (handles[key] < 0) throw new Error(`JSBSim property ${PROPS[key]} is missing`);
    }
    this.h = handles;

    // Gear positions relative to the center of gravity are only known once JSBSim has
    // initialized the model, so run its initial conditions once here.
    fdm.runIC();

    // The main wheels are the wheels furthest behind the center of gravity.
    const wheels: Vec3[] = [];
    for (let i = 0; i < fdm.gearCount(); i++) {
      const loc: Vec3 = [0, 1, 2].map((axis) => fdm.gearBodyLocation(i, axis) * FT) as Vec3;
      if (fdm.gearIsWheel(i)) wheels.push(loc);
      else this.structureContacts.push(i);
    }
    const mains = wheels.filter((w) => w[0] <= Math.min(...wheels.map((x) => x[0])) + 0.3);
    this.wheelOffset = [
      mains.reduce((s, w) => s + w[0], 0) / mains.length,
      0,
      mains.reduce((s, w) => s + w[2], 0) / mains.length,
    ];
  }

  /** Seats, baggage and fuel. Without a call JSBSim's c172p default load is used. */
  setLoading(loading: Loading): void {
    this.loading = loading;
  }

  /** Total weight with the current loading, kg. */
  get weight(): number {
    return this.fdm.get(this.h.weight) * LB;
  }

  reset(ic: InitialConditions): void {
    const f = this.fdm;
    const h = this.h;
    this.applyLoading();
    this.geoidOffset = ic.geoidOffset;
    this.phase = ic.onGround ? 'ground' : 'air';
    this.lastTouchdownRate = null;
    this.sinkRate = 0;
    this.crashedState = null;

    // JSBSim starts from the center of gravity: step from the wheels to it.
    const cg = this.offsetPosition(ic.latitude, ic.longitude, ic.height, ic.heading, 0, 0, -1);
    const groundHeight = ic.onGround ? ic.height : ic.height - 300;
    this.groundHeight = groundHeight;
    f.set(h.icTerrain, groundHeight / FT);
    f.set(h.terrain, groundHeight / FT);
    this.setGround(ic.onGround ? ic.groundSlope : undefined, ic.onGround ? ic.surface : undefined);
    f.set(h.icLat, cg.lat);
    f.set(h.icLon, cg.lon);
    f.set(h.icHeading, ic.heading);
    f.set(h.icPitch, 0);
    f.set(h.icRoll, 0);
    // JSBSim sets an airspeed by scaling the last initial velocity. After a standing start that
    // velocity is zero and has no direction, and the next air start would fly tail first
    // (angle of attack 180°, failed trim). Point it along the nose first.
    f.set(h.icU, 1);
    f.set(h.icV, 0);
    f.set(h.icW, 0);
    f.set(h.icSpeed, ic.airspeed / KT);
    f.set(h.icAgl, (cg.height - groundHeight) / FT);
    this.startTrim = 0;
    // Start from centered controls: JSBSim trims an air start around them, and the last
    // flight's yoke position must not leak into that trim.
    this.inputs = { ...NEUTRAL_CONTROLS };
    this.applyInputs(this.inputs);
    f.runIC();
    this.startEngine();
    // Let the aircraft settle on its springs (ground) or find level flight (air).
    f.trim(ic.onGround ? 2 : 1);
    if (!ic.onGround) this.startTrim = f.get(h.pitchTrim);
    this.applyInputs(this.inputs);
    this.startEngine();
  }

  /** Tilts JSBSim's ground to the slope under the aircraft and sets how its surface grips. */
  private setGround(slope: GroundSlope | undefined, surface: GroundSurface | undefined): void {
    const f = this.fdm;
    if (slope) f.setGroundPlane(slope.latitude, slope.longitude, slope.north, slope.east);
    else f.setGroundPlane(0, 0, 0, 0);
    const friction = SURFACE_FRICTION[surface ?? 'paved'];
    f.set(this.h.staticFriction, friction.static);
    f.set(this.h.rollingFriction, friction.rolling);
  }

  step(dt: number, controls: ControlInputs, env: Environment): void {
    if (dt <= 0 || this.phase === 'crashed') return;
    const f = this.fdm;
    const h = this.h;
    this.inputs = controls;
    this.geoidOffset = env.geoidOffset;
    this.groundHeight = env.groundHeight;

    this.applyInputs(controls);
    f.set(h.terrain, env.groundHeight / FT);
    this.setGround(env.groundSlope, env.surface);
    f.set(h.windNorth, env.windNorth / FT);
    f.set(h.windEast, env.windEast / FT);
    f.set(h.windDown, env.windDown / FT);

    const steps = Math.max(1, Math.round(dt / JSBSIM_DT));
    for (let i = 0; i < steps; i++) {
      const wasAirborne = this.phase === 'air';
      if (!f.run(1)) return this.crash();
      const onGround = f.get(h.wow) > 0.5;
      if (wasAirborne && onGround) {
        this.lastTouchdownRate = this.sinkRate;
        if (this.sinkRate > CRASH_SINK_RATE) return this.crash();
      }
      this.sinkRate = f.get(h.downSpeed) * FT;
      this.phase = onGround ? 'ground' : 'air';
      if (this.hitStructure()) return this.crash();
    }
    if (!Number.isFinite(f.get(h.lat)) || !Number.isFinite(f.get(h.height))) this.crash();
  }

  getState(): AircraftState {
    if (this.crashedState) return this.crashedState;
    const f = this.fdm;
    const h = this.h;
    const heading = f.get(h.heading);
    const pitch = f.get(h.pitch);
    const roll = f.get(h.roll);
    const wheels = this.offsetPosition(f.get(h.lat), f.get(h.lon), f.get(h.height) * FT, heading, pitch, roll, 1);
    const alpha = f.get(h.alpha);
    const onGround = this.phase === 'ground';
    const ias = Math.max(0, f.get(h.calibratedSpeed) * KT);
    return {
      latitude: wheels.lat,
      longitude: wheels.lon,
      height: wheels.height,
      altitudeMsl: wheels.height - this.geoidOffset,
      altitudeAgl: Math.max(0, wheels.height - this.groundHeight),
      heading,
      pitch,
      roll,
      indicatedAirspeed: ias,
      trueAirspeed: f.get(h.trueSpeed) * KT,
      groundSpeed: f.get(h.groundSpeed) * FT,
      verticalSpeed: -f.get(h.downSpeed) * FT,
      alpha,
      beta: f.get(h.beta),
      throttle: this.inputs.throttle,
      flapsDeg: f.get(h.flapsDeg),
      flapsNotch: this.inputs.flapsNotch,
      pitchTrim: clamp(this.inputs.pitchTrim, -1, 1),
      brakes: this.inputs.brakes,
      engineRpm: f.get(h.rpm),
      phase: this.phase,
      stallWarning: !onGround && ias > 10 * KT && alpha > STALL_WARNING_ALPHA,
      lastTouchdownRate: this.lastTouchdownRate,
      surfaces: {
        // c172p signs: elevator and both ailerons are positive trailing edge down already;
        // the rudder is positive trailing edge LEFT (nose left), so it is flipped.
        elevator: f.get(h.elevatorPos),
        aileronLeft: f.get(h.leftAileronPos),
        aileronRight: f.get(h.rightAileronPos),
        rudder: -f.get(h.rudderPos),
        noseWheelSteer: f.get(h.noseSteer) * (Math.PI / 180),
      },
    };
  }

  // ---------------------------------------------------------------------------

  private applyInputs(c: ControlInputs): void {
    const f = this.fdm;
    const h = this.h;
    // JSBSim's elevator command is negative for "stick back", the opposite of ours.
    f.set(h.elevator, -clamp(c.pitch, -1, 1));
    f.set(h.aileron, clamp(c.roll, -1, 1));
    // JSBSim's rudder is positive for "nose left" (FlightGear flips it the same way), while
    // nose-wheel steering is positive to the right.
    f.set(h.rudder, -clamp(c.yaw, -1, 1));
    f.set(h.steer, clamp(c.yaw, -1, 1));
    f.set(h.throttle, clamp(c.throttle, 0, 1));
    f.set(h.mixture, 1);
    f.set(h.leftBrake, clamp(c.brakes, 0, 1));
    f.set(h.rightBrake, clamp(c.brakes, 0, 1));
    f.set(h.flaps, clamp(Math.round(c.flapsNotch), 0, 3) / 3);
    // JSBSim adds pitch trim to the elevator, positive = nose down: the opposite of our wheel.
    f.set(h.pitchTrim, this.startTrim - clamp(c.pitchTrim, -1, 1) * PITCH_TRIM_AUTHORITY);
    f.set(h.rollTrim, AILERON_TAB);
    f.set(h.yawTrim, RUDDER_TAB);
  }

  private applyLoading(): void {
    const l = this.loading;
    if (!l) return;
    const f = this.fdm;
    const h = this.h;
    f.set(h.frontLeftSeat, l.frontSeats[0] / LB);
    f.set(h.frontRightSeat, l.frontSeats[1] / LB);
    f.set(h.rearLeftSeat, l.rearSeats[0] / LB);
    f.set(h.rearRightSeat, l.rearSeats[1] / LB);
    f.set(h.baggage, l.baggage / LB);
    const fuelLb = l.fuelPerTank * AVGAS_LB_PER_LITER;
    f.set(h.leftTank, fuelLb);
    f.set(h.rightTank, fuelLb);
  }

  /** Engine running with both magnetos on. Phase 5 replaces this with a real start-up. */
  private startEngine(): void {
    this.fdm.set(this.h.magnetos, 3);
    this.fdm.set(this.h.setRunning, -1);
  }

  /** A wingtip, the nose or the tail skid touching the ground. Tail strikes alone are survivable. */
  private hitStructure(): boolean {
    const pitch = this.fdm.get(this.h.pitch);
    return this.structureContacts.some((i) => this.fdm.gearWow(i)) && pitch < (5 * Math.PI) / 180;
  }

  private crash(): void {
    const state = this.getState();
    this.phase = 'crashed';
    this.crashedState = { ...state, phase: 'crashed', indicatedAirspeed: 0, trueAirspeed: 0, groundSpeed: 0, verticalSpeed: 0, stallWarning: false, lastTouchdownRate: this.lastTouchdownRate ?? this.sinkRate };
  }

  /**
   * Moves a position by the wheel offset (sign +1: center of gravity → wheels; −1: back).
   * The offset is in body axes, so it is turned by the aircraft's attitude first.
   */
  private offsetPosition(lat: number, lon: number, height: number, heading: number, pitch: number, roll: number, sign: 1 | -1) {
    const ned = scale(bodyToNed(quatFromEuler(heading, pitch, roll), this.wheelOffset), sign);
    const s = Math.sin(lat);
    const d = 1 - WGS84_E2 * s * s;
    const meridian = (WGS84_A * (1 - WGS84_E2)) / Math.pow(d, 1.5);
    const prime = WGS84_A / Math.sqrt(d);
    const moved = add([lat, lon, height], [ned[0] / (meridian + height), ned[1] / ((prime + height) * Math.cos(lat)), -ned[2]]);
    return { lat: moved[0], lon: moved[1], height: moved[2] };
  }
}
