/**
 * The three views, shared by every world renderer and the UI. No renderer imports here, so the
 * camera bar can list the views without pulling Cesium or Babylon.js into the main bundle.
 */
export type CameraMode = 'chase' | 'cockpit' | 'tower';
export const CAMERA_MODES: readonly CameraMode[] = ['chase', 'cockpit', 'tower'];

/** The view after `mode` when C is pressed. */
export function nextCameraMode(mode: CameraMode): CameraMode {
  return CAMERA_MODES[(CAMERA_MODES.indexOf(mode) + 1) % CAMERA_MODES.length];
}

/** Field of view (radians, across the wider side of the screen) of the chase and cockpit views. */
export const CHASE_FOV = (60 * Math.PI) / 180;
export const COCKPIT_FOV = (70 * Math.PI) / 180;

/** Pilot's eyes, left seat, in the aircraft's frame (m): forward, left, up from the point under the main wheels. */
export const PILOT_EYE = { forward: 0.45, left: 0.3, up: 1.72 } as const;
/** The cockpit view looks this far below the aircraft's nose (radians), over the panel, like a real pilot. */
export const COCKPIT_LOOK_DOWN = (4 * Math.PI) / 180;
/** The chase view aims at the middle of the aircraft, this far above the wheels (m). */
export const CHASE_AIM_HEIGHT = 1.4;

/** Tower view: the aircraft stays about this wide on screen (m at the zoom), like binoculars. */
const TOWER_FRAMING = 30;
const TOWER_MIN_FOV = (1.5 * Math.PI) / 180;

/** Field of view of the tower camera for an aircraft `distance` meters away. */
export function towerFov(distance: number): number {
  const fov = 2 * Math.atan(TOWER_FRAMING / Math.max(distance, 1));
  return Math.min(Math.max(fov, TOWER_MIN_FOV), CHASE_FOV);
}
