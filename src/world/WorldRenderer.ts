import type { CameraMode } from '../camera/cameraModes';
import type { AircraftState, GroundSurface } from '../physics/types';
import type { Airport, SpawnPoint } from './airports';
import type { GraphicsQuality, SceneryMode, WorldKind } from './graphicsSettings';

/**
 * The contract between the simulator and whatever draws the world.
 *
 * Two renderers implement it: `RealWorldRenderer` (CesiumJS, the real Earth, in world/real/) and
 * `VirtualWorldRenderer` (Babylon.js, our own offline world, in world/virtual/). The simulator,
 * the physics and the input only talk to this interface, so neither renderer's library is
 * loaded unless that world is picked.
 *
 * Positions are the flight model's: latitude and longitude in radians, heights in meters above
 * the WGS84 ellipsoid. Each renderer maps them to its own scene.
 */

/** The ground under a point, beyond its height. */
export interface GroundDetail {
  slopeNorth: number;
  slopeEast: number;
  surface: GroundSurface;
}

/** A point on the ground, radians. */
export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/** Where the tower camera stands: degrees, and meters above the ground there. */
export interface TowerLocation {
  latitude: number;
  longitude: number;
  heightAboveGround: number;
}

/** What is actually on screen: the chosen real-world scenery, or a plain globe / flat ground. */
export type ActiveScenery = SceneryMode | 'flat';

export interface SceneryResult {
  active: ActiveScenery;
  /** Set when the chosen scenery could not load and another one took over. */
  error: string | null;
}

/** Chase, cockpit and tower views. The simulator feeds it the mouse; the renderer moves its camera. */
export interface WorldCamera {
  readonly mode: CameraMode;
  setMode(mode: CameraMode): void;
  /** The ground height at the tower, once known (meters above the ellipsoid). */
  setTowerGroundHeight(groundHeight: number): void;
  /** Mouse drag in chase view: look around the aircraft. */
  orbit(dxPixels: number, dyPixels: number): void;
  /** Mouse wheel in chase view: closer / further. */
  zoom(deltaY: number): void;
  resetOrbit(): void;
  /** Once per frame, after the aircraft has moved. */
  update(state: AircraftState, dt: number): void;
}

export interface WorldRenderer {
  readonly kind: WorldKind;
  /** The element the 3D view is drawn in; the simulator listens to it for mouse look. */
  readonly canvas: HTMLElement;
  readonly camera: WorldCamera;
  /** True when this world needs a Cesium ion token that is not set (shows a notice). */
  readonly missingToken: boolean;

  /** Loads the chosen real-world scenery. The virtual world has one scenery and returns at once. */
  setScenery(mode: SceneryMode): Promise<SceneryResult>;
  /** Applies a quality preset (resolution, anti-aliasing, shadows…). Cheap; any time. */
  setQuality(quality: GraphicsQuality): void;

  /**
   * Ground heights at a few points (the spawn point, the tower), at full detail, meters above the
   * ellipsoid. May load data first, so it can take a moment.
   */
  groundHeightsAt(points: GeoPoint[]): Promise<number[]>;
  /**
   * Ground height under a point from what is drawn now. Called once per frame (not per physics
   * step): it can be a ray test. Undefined when nothing is loaded there yet.
   */
  groundHeight(point: GeoPoint): number | undefined;
  /**
   * The ground's slope (rise per meter north and east) and surface under a point, once per frame
   * with `groundHeight`. Optional: a world without it is level and paved (the real world, for now).
   */
  groundDetail?(point: GeoPoint): GroundDetail;

  /** Loads the aircraft's glTF model (see public/models/README.md for its contract). */
  loadAircraft(url: string): Promise<void>;
  /** Moves the aircraft model and its control surfaces, wheels and propeller. */
  updateAircraft(state: AircraftState, dt: number): void;
  setAircraftVisible(visible: boolean): void;

  /** Calls `callback` once per rendered frame, before drawing. Returns a function that stops it. */
  onFrame(callback: () => void): () => void;
  /** Frees the GPU and removes the canvas. */
  dispose(): void;
}

/** What a renderer needs to know when it is created. */
export interface WorldOptions {
  /** The airport the aircraft starts at (runways and tower). */
  airport: Airport;
  /** The start point (a runway line-up or a parking stand). */
  spawn: SpawnPoint;
  /** Called when the renderer fails while running (a lost GPU, a shader error). */
  onError: (error: unknown) => void;
}
