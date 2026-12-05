/**
 * The contract between the simulator and any flight model.
 *
 * The rest of the app only talks to `FlightModel`. Phase 1 uses `SimpleFlightModel`;
 * phase 2 swaps in JSBSim (compiled to WebAssembly) behind this same interface,
 * so the camera, HUD, input and world code do not change.
 *
 * Units are SI everywhere inside the physics: meters, seconds, radians, newtons, kg.
 * Conversion to knots and feet happens only in the HUD.
 */

/** Pilot inputs, already cleaned up by the input layer. */
export interface ControlInputs {
  /** Elevator: -1 (yoke pushed, nose down) … +1 (yoke pulled, nose up). */
  pitch: number;
  /** Ailerons: -1 (roll left) … +1 (roll right). */
  roll: number;
  /** Rudder pedals: -1 (yaw left) … +1 (yaw right). Also steers the nose wheel. */
  yaw: number;
  /** Throttle lever: 0 (idle) … 1 (full). */
  throttle: number;
  /** Wheel brakes: 0 (off) … 1 (full). */
  brakes: number;
  /** Flap lever notch: 0 = up, 1 = 10°, 2 = 20°, 3 = 30°. */
  flapsNotch: number;
  /**
   * Elevator trim wheel: -1 (full nose down) … +1 (full nose up), 0 = the takeoff mark.
   * Trim holds the elevator where the pilot wants it, so the yoke can be released.
   */
  pitchTrim: number;
}

/** What the ground under the wheels is: grass grips less and rolls harder than pavement. */
export type GroundSurface = 'paved' | 'grass';

/**
 * The ground's slope around a point: the ground height (`groundHeight`) applies at that point,
 * and rises by `north` meters per meter northwards and `east` per meter eastwards from it.
 */
export interface GroundSlope {
  latitude: number; // radians
  longitude: number; // radians
  north: number;
  east: number;
}

/** What the outside world tells the flight model each step. */
export interface Environment {
  /** Height of the ground (terrain) under the aircraft, meters above the WGS84 ellipsoid. */
  groundHeight: number;
  /** Ellipsoid height minus sea-level height here (geoid undulation), meters. */
  geoidOffset: number;
  /** Wind in m/s, blowing towards north / east / down. Zero in phase 1; SkyBrief weather fills it later. */
  windNorth: number;
  windEast: number;
  windDown: number;
  /** Sloped ground (a sloped runway, a hillside). Missing: level. */
  groundSlope?: GroundSlope;
  /** Missing: paved. */
  surface?: GroundSurface;
}

/** Where to start the aircraft. */
export interface InitialConditions {
  latitude: number; // radians
  longitude: number; // radians
  height: number; // meters above the WGS84 ellipsoid (wheels)
  heading: number; // radians, true north = 0, clockwise
  airspeed: number; // m/s, 0 for a standing start
  onGround: boolean;
  geoidOffset: number;
  /** The ground at the start point, for a standing start on a slope or on grass. */
  groundSlope?: GroundSlope;
  surface?: GroundSurface;
}

export type FlightPhase = 'ground' | 'air' | 'crashed';

/** Everything the rest of the app may read about the aircraft. */
export interface AircraftState {
  latitude: number; // radians
  longitude: number; // radians
  /** Height of the wheels above the WGS84 ellipsoid, meters. Where the 3D model is drawn. */
  height: number;
  /** Altitude above mean sea level, meters (what the altimeter shows). */
  altitudeMsl: number;
  /** Height above the ground, meters. */
  altitudeAgl: number;
  heading: number; // radians, 0 = true north, clockwise
  pitch: number; // radians, nose up positive
  roll: number; // radians, right wing down positive
  /** Indicated airspeed, m/s. */
  indicatedAirspeed: number;
  /** True airspeed, m/s. */
  trueAirspeed: number;
  groundSpeed: number; // m/s
  /** Rate of climb, m/s (positive = climbing). */
  verticalSpeed: number;
  /** Angle of attack, radians. */
  alpha: number;
  /** Sideslip angle, radians. */
  beta: number;
  throttle: number; // 0…1, the lever position the engine sees
  flapsDeg: number; // current flap angle (moves slowly towards the lever)
  flapsNotch: number;
  /** Elevator trim wheel position, -1 (nose down) … +1 (nose up). */
  pitchTrim: number;
  brakes: number; // 0…1
  engineRpm: number;
  phase: FlightPhase;
  stallWarning: boolean;
  /** Sink rate at the last touchdown, m/s (positive = down), or null before the first landing. */
  lastTouchdownRate: number | null;
  /** Where the control surfaces and the nose wheel actually are (they lag the controls). */
  surfaces: SurfacePositions;
}

/**
 * Control surface positions, radians, in aircraft terms rather than any flight model's own
 * signs, so the 3D model can be animated from either flight model:
 * - elevator and each aileron: positive = trailing edge DOWN (stick forward; for the
 *   ailerons, the wing on that side goes up);
 * - rudder: positive = trailing edge to the RIGHT (right pedal, nose yaws right);
 * - noseWheelSteer: positive = nose wheel turned to the RIGHT.
 * Flaps are `flapsDeg` above.
 */
export interface SurfacePositions {
  elevator: number;
  aileronLeft: number;
  aileronRight: number;
  rudder: number;
  noseWheelSteer: number;
}

export const NEUTRAL_SURFACES: SurfacePositions = { elevator: 0, aileronLeft: 0, aileronRight: 0, rudder: 0, noseWheelSteer: 0 };

export interface FlightModel {
  /** Puts the aircraft at a starting point and clears all motion. */
  reset(initial: InitialConditions): void;
  /** Advances the simulation by `dt` seconds. Callers should keep `dt` small (≈ 1/120 s). */
  step(dt: number, controls: ControlInputs, environment: Environment): void;
  /** Current state. Treat as read-only. */
  getState(): AircraftState;
}
