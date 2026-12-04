import type { AircraftState } from '../physics/types';

/**
 * How the moving parts of the 3D model are turned, as pure maths (no Cesium), so the
 * directions can be tested.
 *
 * Node contract of public/models/c172.glb (see scripts/build-c172-model.mjs): every animated
 * node turns about its own local X axis, which lies on its hinge line, and a POSITIVE angle
 * means:
 *   ailerons, flaps, elevator   trailing edge down
 *   rudder                      trailing edge to the right
 *   nose_gear                   nose wheel steered to the right
 *   wheels                      rolling forward
 *   propeller                   clockwise seen from the cockpit (the O-320 turns that way)
 */
export const ANIMATED_NODES = [
  'aileron_left',
  'aileron_right',
  'flap_left',
  'flap_right',
  'elevator',
  'rudder',
  'nose_gear',
  'wheel_nose',
  'wheel_left',
  'wheel_right',
  'propeller',
] as const;

export type AnimatedNode = (typeof ANIMATED_NODES)[number];
export type NodeAngles = Record<AnimatedNode, number>;

/** Tire radii of the model, m: the wheels turn once per 2πr of ground covered. */
export const MAIN_WHEEL_RADIUS = 0.19;
export const NOSE_WHEEL_RADIUS = 0.165;

/** Above about 10 rev/s the blades blur on screen anyway (and alias backwards), so cap the visual speed. */
const MAX_PROP_REV_PER_SEC = 8.5;
/** In the air the wheels keep turning and slow down by friction in their bearings (1/s). */
const WHEEL_SPIN_DECAY = 0.5;

const TWO_PI = 2 * Math.PI;
const DEG = Math.PI / 180;

/**
 * Keeps the angles of the parts that turn continuously (wheels, propeller) and gives every
 * animated node its angle for the current state.
 */
export class SurfaceAnimator {
  private propeller = 0;
  private mainWheels = 0;
  private noseWheel = 0;
  /** Ground speed the wheels were last turning at, m/s. */
  private wheelSpeed = 0;

  update(state: AircraftState, dt: number): NodeAngles {
    const revPerSec = Math.min(Math.max(state.engineRpm, 0) / 60, MAX_PROP_REV_PER_SEC);
    this.propeller = (this.propeller + revPerSec * TWO_PI * dt) % TWO_PI;

    // On the runway the wheels roll with the ground; in the air they spin down.
    if (state.phase === 'ground') this.wheelSpeed = state.groundSpeed;
    else this.wheelSpeed *= Math.exp(-WHEEL_SPIN_DECAY * dt);
    this.mainWheels = (this.mainWheels + (this.wheelSpeed / MAIN_WHEEL_RADIUS) * dt) % TWO_PI;
    this.noseWheel = (this.noseWheel + (this.wheelSpeed / NOSE_WHEEL_RADIUS) * dt) % TWO_PI;

    return surfaceAngles(state, { propeller: this.propeller, mainWheels: this.mainWheels, noseWheel: this.noseWheel });
  }
}

/** Angle of every node, from the state and the running angles of the wheels and propeller. */
export function surfaceAngles(
  state: AircraftState,
  spin: { propeller: number; mainWheels: number; noseWheel: number },
): NodeAngles {
  const s = state.surfaces;
  // The flight models report positions in the same sense as the node contract.
  const flaps = state.flapsDeg * DEG;
  return {
    aileron_left: s.aileronLeft,
    aileron_right: s.aileronRight,
    flap_left: flaps,
    flap_right: flaps,
    elevator: s.elevator,
    rudder: s.rudder,
    nose_gear: s.noseWheelSteer,
    wheel_nose: spin.noseWheel,
    wheel_left: spin.mainWheels,
    wheel_right: spin.mainWheels,
    propeller: spin.propeller,
  };
}
