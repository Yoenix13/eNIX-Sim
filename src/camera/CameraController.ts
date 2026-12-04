import {
  Cartesian3,
  Cartographic,
  HeadingPitchRange,
  Math as CesiumMath,
  Matrix4,
  PerspectiveFrustum,
  type Camera,
} from 'cesium';
import { aircraftModelMatrix, aircraftPosition, pointOnAircraft } from '../aircraft/placement';
import type { AircraftState } from '../physics/types';

export type CameraMode = 'chase' | 'cockpit' | 'tower';
export const CAMERA_MODES: readonly CameraMode[] = ['chase', 'cockpit', 'tower'];

export interface TowerLocation {
  latitude: number; // degrees
  longitude: number; // degrees
  heightAboveGround: number; // meters
}

/** The view after `mode` when C is pressed. */
export function nextCameraMode(mode: CameraMode): CameraMode {
  return CAMERA_MODES[(CAMERA_MODES.indexOf(mode) + 1) % CAMERA_MODES.length];
}

const DEFAULT_FOV = CesiumMath.toRadians(60);
const COCKPIT_FOV = CesiumMath.toRadians(70);

/**
 * Moves the Cesium camera every frame, in one of three views:
 *  - chase:   behind and above the aircraft, swinging smoothly round with it. Drag to look around, scroll to zoom.
 *  - cockpit: from the pilot's seat, turning with the aircraft (the 3D model is hidden).
 *  - tower:   fixed at the control tower, turning and zooming to keep the aircraft in view.
 */
export class CameraController {
  mode: CameraMode = 'chase';

  // Chase camera state.
  private chaseHeading = 0;
  private chaseInitialized = false;
  private orbitHeading = 0; // extra look-around angle from mouse drag
  private orbitPitch = CesiumMath.toRadians(-11);
  private range = 26;

  private towerPosition: Cartesian3 | null = null;

  constructor(
    private readonly camera: Camera,
    private readonly tower: TowerLocation,
  ) {}

  /** Tower height depends on the terrain there, so it is set once terrain has loaded. */
  setTowerGroundHeight(groundHeight: number): void {
    this.towerPosition = Cartesian3.fromDegrees(
      this.tower.longitude,
      this.tower.latitude,
      groundHeight + this.tower.heightAboveGround,
    );
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.chaseInitialized = false;
    // lookAt (chase) locks the camera to a point; release it before other views.
    this.camera.lookAtTransform(Matrix4.IDENTITY);
  }

  /** Mouse drag in chase view: look around the aircraft. */
  orbit(dxPixels: number, dyPixels: number): void {
    this.orbitHeading += dxPixels * 0.006;
    this.orbitPitch = CesiumMath.clamp(this.orbitPitch - dyPixels * 0.004, -1.4, 0.35);
  }

  /** Mouse wheel in chase view: closer / further. */
  zoom(deltaY: number): void {
    this.range = CesiumMath.clamp(this.range * Math.exp(deltaY * 0.001), 10, 400);
  }

  resetOrbit(): void {
    this.orbitHeading = 0;
    this.orbitPitch = CesiumMath.toRadians(-11);
    this.range = 26;
  }

  update(state: AircraftState, dt: number): void {
    const frustum = this.camera.frustum;
    const perspective = frustum instanceof PerspectiveFrustum ? frustum : null;
    if (this.mode === 'chase') {
      if (perspective) perspective.fov = DEFAULT_FOV;
      this.updateChase(state, dt);
    } else if (this.mode === 'cockpit') {
      if (perspective) perspective.fov = COCKPIT_FOV;
      this.updateCockpit(state);
    } else {
      this.updateTower(state, perspective);
    }
  }

  private updateChase(state: AircraftState, dt: number): void {
    if (!this.chaseInitialized) {
      this.chaseHeading = state.heading;
      this.chaseInitialized = true;
    }
    // Swing round towards the aircraft heading with a short lag, taking the short way round.
    const diff = CesiumMath.negativePiToPi(state.heading - this.chaseHeading);
    this.chaseHeading += diff * Math.min(1, dt * 2.5);

    const target = aircraftPosition(state);
    // Look at the middle of the aircraft rather than at the wheels.
    const up = Cartesian3.normalize(target, new Cartesian3());
    Cartesian3.add(target, Cartesian3.multiplyByScalar(up, 1.4, up), target);
    this.camera.lookAt(
      target,
      new HeadingPitchRange(this.chaseHeading + this.orbitHeading, this.orbitPitch, this.range),
    );
  }

  private updateCockpit(state: AircraftState): void {
    const matrix = aircraftModelMatrix(state);
    // Pilot's eyes: left seat, about 1.7 m above the ground when parked.
    const eye = pointOnAircraft(matrix, 0.45, 0.3, 1.72);
    this.camera.setView({
      destination: eye,
      orientation: {
        heading: state.heading,
        // Look a little down, over the nose, like a real pilot.
        pitch: state.pitch - CesiumMath.toRadians(4),
        roll: state.roll,
      },
    });
  }

  private updateTower(state: AircraftState, perspective: PerspectiveFrustum | null): void {
    if (!this.towerPosition) {
      const carto = Cartographic.fromDegrees(this.tower.longitude, this.tower.latitude, 0);
      this.towerPosition = Cartographic.toCartesian(carto);
    }
    const target = aircraftPosition(state);
    const toAircraft = Cartesian3.subtract(target, this.towerPosition, new Cartesian3());
    const distance = Cartesian3.magnitude(toAircraft);
    const direction = Cartesian3.normalize(toAircraft, new Cartesian3());
    // Keep the camera upright: "up" is away from the Earth's center, made square to the view.
    const localUp = Cartesian3.normalize(this.towerPosition, new Cartesian3());
    const right = Cartesian3.normalize(Cartesian3.cross(direction, localUp, new Cartesian3()), new Cartesian3());
    const up = Cartesian3.cross(right, direction, new Cartesian3());
    this.camera.setView({ destination: this.towerPosition, orientation: { direction, up } });
    // Zoom like binoculars: the aircraft stays about the same size on screen.
    if (perspective) perspective.fov = CesiumMath.clamp(2 * Math.atan(30 / Math.max(distance, 1)), CesiumMath.toRadians(1.5), DEFAULT_FOV);
  }
}
