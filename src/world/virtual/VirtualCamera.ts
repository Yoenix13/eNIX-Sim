import { Camera } from '@babylonjs/core/Cameras/camera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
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
import { rotationFromAxes, v3 } from './babylon';
import {
  bodyAxes,
  cross,
  directionFromHeadingPitch,
  levelUp,
  normalize,
  pointOnAircraft,
  type LocalFrame,
  type Vec3,
} from './localFrame';

const DEG = Math.PI / 180;

/**
 * Chase, cockpit and tower views in the Babylon.js scene, matching the Cesium ones: the same
 * chase orbit and zoom, pilot's eye point and tower binoculars.
 */
export class VirtualCamera implements WorldCamera {
  mode: CameraMode = 'chase';
  readonly camera: FreeCamera;
  private readonly chase = new ChaseOrbit();
  private readonly rotation = new Quaternion();
  private tower: Vec3;

  constructor(
    scene: Scene,
    private readonly frame: LocalFrame,
    private readonly towerLocation: TowerLocation,
  ) {
    this.camera = new FreeCamera('camera', Vector3.Zero(), scene);
    this.camera.inputs.clear(); // the simulator drives the camera, not the mouse or keys
    this.camera.minZ = 0.25;
    this.camera.maxZ = 120_000;
    // Field of view across the width, like Cesium's on a landscape screen.
    this.camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
    this.camera.rotationQuaternion = this.rotation;
    // Roll comes from the rotation (the cockpit view banks with the aircraft).
    this.camera.updateUpVectorFromRotation = true;
    this.tower = this.towerAt(frame.height);
  }

  setTowerGroundHeight(groundHeight: number): void {
    this.tower = this.towerAt(groundHeight);
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.chase.snap();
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
    const position = this.frame.toScene(state.latitude, state.longitude, state.height);
    if (this.mode === 'chase') {
      const view = this.chase.update(state.heading, dt);
      const target = { ...position, y: position.y + CHASE_AIM_HEIGHT };
      const dir = directionFromHeadingPitch(view.heading, view.pitch);
      const eye = { x: target.x - dir.x * view.range, y: target.y - dir.y * view.range, z: target.z - dir.z * view.range };
      this.look(eye, dir, levelUp(dir), CHASE_FOV);
    } else if (this.mode === 'cockpit') {
      const axes = bodyAxes(state.heading, state.pitch, state.roll);
      const eye = pointOnAircraft(position, axes, PILOT_EYE.forward, PILOT_EYE.left, PILOT_EYE.up);
      const view = bodyAxes(state.heading, state.pitch - COCKPIT_LOOK_DOWN, state.roll);
      this.look(eye, view.forward, view.up, COCKPIT_FOV);
    } else {
      const to = { x: position.x - this.tower.x, y: position.y - this.tower.y, z: position.z - this.tower.z };
      const distance = Math.hypot(to.x, to.y, to.z);
      const dir = normalize(to);
      this.look(this.tower, dir, levelUp(dir), towerFov(distance));
    }
  }

  /** Puts the camera at `eye`, looking along `forward` with `up` at the top of the screen. */
  private look(eye: Vec3, forward: Vec3, up: Vec3, fov: number): void {
    v3(eye, this.camera.position);
    // In a right-handed Babylon.js scene a camera looks down its local -Z, with +Y up and +X right.
    const right = normalize(cross(forward, up));
    const back = { x: -forward.x, y: -forward.y, z: -forward.z };
    rotationFromAxes(right, up, back, this.rotation);
    this.camera.fov = Math.max(fov, 0.5 * DEG);
  }

  private towerAt(groundHeight: number): Vec3 {
    const t = this.towerLocation;
    return this.frame.toScene(t.latitude * DEG, t.longitude * DEG, groundHeight + t.heightAboveGround);
  }
}
