import { Cartesian3, HeadingPitchRoll, Math as CesiumMath, Matrix4, Transforms } from 'cesium';
import type { AircraftState } from '../../physics/types';

/**
 * Converts the physics state (latitude, longitude, height, heading, pitch, roll)
 * into Cesium's world position and a 4x4 "model matrix" for the 3D model.
 *
 * Cesium turns a glTF model so its nose points along local +X (east) at heading 0,
 * and heading turns it clockwise. Physics heading is 0 = north, so we subtract 90°.
 */
export function aircraftPosition(state: AircraftState, result?: Cartesian3): Cartesian3 {
  return Cartesian3.fromRadians(state.longitude, state.latitude, state.height, undefined, result);
}

export function aircraftModelMatrix(state: AircraftState, result?: Matrix4): Matrix4 {
  const position = aircraftPosition(state);
  const hpr = new HeadingPitchRoll(state.heading - CesiumMath.PI_OVER_TWO, state.pitch, state.roll);
  return Transforms.headingPitchRollToFixedFrame(position, hpr, undefined, undefined, result);
}

/** A point given in the aircraft's own frame (x forward, y left, z up, meters) in world coordinates. */
export function pointOnAircraft(modelMatrix: Matrix4, forward: number, left: number, up: number): Cartesian3 {
  return Matrix4.multiplyByPoint(modelMatrix, new Cartesian3(forward, left, up), new Cartesian3());
}
