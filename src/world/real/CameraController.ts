import {
  Cartesian3,
  Cartographic,
  HeadingPitchRange,
  Matrix4,
  PerspectiveFrustum,
  type Camera,
} from 'cesium';
import {
  CHASE_AIM_HEIGHT,
  CHASE_FOV,
  COCKPIT_FOV,
  COCKPIT_LOOK_DOWN,
  PILOT_EYE,
  towerFov,
  type CameraMode,
} from '../../camera/cameraModes';
import { ChaseOrbit } from '../../camera/chaseOrbit';
import type { AircraftState } from '../../physics/types';
import type { TowerLocation, WorldCamera } from '../WorldRenderer';
import { aircraftModelMatrix, aircraftPosition, pointOnAircraft } from './placement';

/**
 * Moves the Cesium camera every frame, in one of three views:
 *  - chase:   behind and above the aircraft, swinging smoothly round with it. Drag to look around, scroll to zoom.
 *  - cockpit: from the pilot's seat, turning with the aircraft (the 3D model is hidden).
 *  - tower:   fixed at the control tower, turning and zooming to keep the aircraft in view.
 */
export class CameraController implements WorldCamera {
  mode: CameraMode = 'chase';

  private readonly chase = new ChaseOrbit();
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
    this.chase.snap();
    // lookAt (chase) locks the camera to a point; release it before other views.
    this.camera.lookAtTransform(Matrix4.IDENTITY);
  }

  orbit(dxPixels: number, dyPixels: number): void {
    this.chase.orbit(dxPixels, dyPixels);
  }

  zoom(deltaY: number): void {
    this.chase.zoom(deltaY);
  }

  resetOrbit(): void {
    this.chase.resetOrbit();
  }

  update(state: AircraftState, dt: number): void {
    const frustum = this.camera.frustum;
    const perspective = frustum instanceof PerspectiveFrustum ? frustum : null;
    if (this.mode === 'chase') {
      if (perspective) perspective.fov = CHASE_FOV;
      this.updateChase(state, dt);
    } else if (this.mode === 'cockpit') {
      if (perspective) perspective.fov = COCKPIT_FOV;
      this.updateCockpit(state);
    } else {
      this.updateTower(state, perspective);
    }
  }

  private updateChase(state: AircraftState, dt: number): void {
    const view = this.chase.update(state.heading, dt);
    const target = aircraftPosition(state);
    // Look at the middle of the aircraft rather than at the wheels.
    const up = Cartesian3.normalize(target, new Cartesian3());
    Cartesian3.add(target, Cartesian3.multiplyByScalar(up, CHASE_AIM_HEIGHT, up), target);
    this.camera.lookAt(target, new HeadingPitchRange(view.heading, view.pitch, view.range));
  }

  private updateCockpit(state: AircraftState): void {
    const matrix = aircraftModelMatrix(state);
    const eye = pointOnAircraft(matrix, PILOT_EYE.forward, PILOT_EYE.left, PILOT_EYE.up);
    this.camera.setView({
      destination: eye,
      orientation: { heading: state.heading, pitch: state.pitch - COCKPIT_LOOK_DOWN, roll: state.roll },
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
    if (perspective) perspective.fov = towerFov(distance);
  }
}
