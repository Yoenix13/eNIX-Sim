/**
 * Cessna 172 numbers used by the simple flight model.
 *
 * Geometry, mass and inertia are close to the real aircraft. The aerodynamic
 * coefficients are in the same range as JSBSim's c172 model, rounded and lightly
 * tuned so the aircraft flies "hands off" at about 80 knots.
 *
 * Sign conventions (body axes: x nose, y right wing, z belly):
 *  - elevator  > 0 = trailing edge down  → nose-down moment (Cm_de < 0)
 *  - aileron   > 0 = right wing down     → roll right       (Cl_da > 0)
 *  - rudder    > 0 = right pedal         → nose right       (Cn_dr > 0)
 */
export const C172 = {
  // ---- mass and geometry ----
  mass: 1000, // kg (≈ 2,200 lb: two people, half fuel)
  wingArea: 16.2, // m²
  wingSpan: 11.0, // m
  chord: 1.49, // mean aerodynamic chord, m
  /** Moments of inertia about body x / y / z, kg·m². */
  inertia: [1285, 1825, 2667] as const,

  // ---- engine and propeller (Lycoming O-320, 160 hp, fixed pitch) ----
  maxPower: 119_000, // W
  propEfficiency: 0.8,
  staticThrust: 2200, // N, the cap at low speed
  engineSpoolTime: 0.6, // s for the engine to follow the throttle lever
  idleRpm: 650,
  maxRpm: 2700,

  // ---- lift ----
  CL0: 0.31,
  CLalpha: 5.14, // per radian
  CLmax: 1.45, // clean wing; stall above this
  CLq: 3.9,
  CLde: 0.43,

  // ---- drag ----
  CD0: 0.032,
  /** Induced drag factor 1 / (π · e · AR). */
  inducedDragK: 0.057,

  // ---- side force ----
  CYbeta: -0.31,
  CYdr: -0.19,

  // ---- pitch moment ----
  Cm0: 0.1,
  Cmalpha: -1.8,
  Cmq: -12.4,
  Cmde: -1.28,

  // ---- roll moment ----
  Clbeta: -0.09,
  Clp: -0.47,
  Clr: 0.1,
  Clda: 0.18,

  // ---- yaw moment ----
  Cnbeta: 0.065,
  Cnr: -0.1,
  Cnda: -0.006, // adverse yaw from ailerons
  Cndr: 0.065,

  // ---- control surface travel (radians) ----
  maxElevator: (24 * Math.PI) / 180,
  /** Full trim wheel travel moves the elevator as much as this fraction of full yoke travel. */
  trimAuthority: 0.4,
  maxAileron: (15 * Math.PI) / 180,
  maxRudder: (16 * Math.PI) / 180,

  // ---- flaps: one entry per lever notch (0, 10, 20, 30 degrees) ----
  flapNotchesDeg: [0, 10, 20, 30],
  flapSpeedDegPerSec: 3.5, // electric flaps are slow
  /** Extra lift, extra drag and pitch change at full (30°) flaps; scaled linearly below. */
  flapsFullCL: 0.55,
  flapsFullCD: 0.04,
  flapsFullCm: -0.06,

  // ---- landing gear ----
  rollingFriction: 0.025,
  brakeFriction: 0.55,
  /** Distance from the main wheels to the nose wheel, m. */
  wheelbase: 1.65,
  maxNoseWheelSteer: (12 * Math.PI) / 180,
  /** How far ahead of the main wheels the center of gravity sits, m. */
  cgAheadOfMains: 0.45,
  /** Steepest nose-up attitude before the tail touches the runway. */
  tailStrikePitch: (13 * Math.PI) / 180,
  /** Touchdowns harder than this (m/s down) count as a crash. ≈ 1,000 ft/min. */
  crashSinkRate: 5.1,
} as const;

export type AircraftParams = typeof C172;
