// Must come first: tells Cesium where its workers and assets are before anything uses it.
import './cesiumBase';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { Cartographic, EllipsoidTerrainProvider, type Viewer } from 'cesium';
import type { AircraftState } from '../../physics/types';
import type { GraphicsQuality, SceneryMode } from '../graphicsSettings';
import type { GeoPoint, SceneryResult, WorldOptions, WorldRenderer } from '../WorldRenderer';
import { AircraftModel } from './AircraftModel';
import { CameraController } from './CameraController';
import { createWorld } from './createViewer';
import type { Scenery } from './Scenery';

/**
 * The real Earth, drawn by CesiumJS: Cesium World Terrain with satellite imagery and the autogen
 * 3D city, or Google's photorealistic tiles (see Scenery.ts). This module and everything it
 * imports is loaded only when the player picks the Real world, so Virtual never downloads Cesium.
 */
export class RealWorldRenderer implements WorldRenderer {
  readonly kind = 'real';
  readonly camera: CameraController;
  readonly missingToken: boolean;
  private aircraft: AircraftModel | null = null;
  private disposed = false;

  private constructor(
    private readonly viewer: Viewer,
    private readonly scenery: Scenery,
    hasIon: boolean,
    options: WorldOptions,
  ) {
    this.missingToken = !hasIon;
    this.camera = new CameraController(viewer.camera, options.airport.tower);
    viewer.scene.renderError.addEventListener((_scene, err) => options.onError(err));
  }

  static async create(container: HTMLElement, options: WorldOptions): Promise<RealWorldRenderer> {
    const world = await createWorld(container, options.airport);
    return new RealWorldRenderer(world.viewer, world.scenery, world.hasIon, options);
  }

  get canvas(): HTMLElement {
    return this.viewer.scene.canvas;
  }

  setScenery(mode: SceneryMode): Promise<SceneryResult> {
    return this.scenery.setMode(mode);
  }

  setQuality(quality: GraphicsQuality): void {
    this.scenery.applyQuality(quality);
  }

  groundHeightsAt(points: GeoPoint[]): Promise<number[]> {
    return this.scenery.sampleHeights(points.map((p) => Cartographic.fromRadians(p.longitude, p.latitude)));
  }

  /** Ground under the aircraft, from the scenery Cesium has drawn (the same surface you see). */
  groundHeight(point: GeoPoint): number | undefined {
    // The plain globe used without a token is the ellipsoid itself: height 0 everywhere.
    // Sampling its coarse tiles would give heights several meters below that.
    if (this.scenery.active === 'flat' || this.viewer.terrainProvider instanceof EllipsoidTerrainProvider) return undefined;
    return this.scenery.groundHeight(Cartographic.fromRadians(point.longitude, point.latitude));
  }

  async loadAircraft(url: string): Promise<void> {
    const aircraft = await AircraftModel.load(this.viewer.scene, url);
    if (this.disposed) return aircraft.destroy();
    this.aircraft?.destroy();
    this.aircraft = aircraft;
  }

  updateAircraft(state: AircraftState, dt: number): void {
    this.aircraft?.update(state, dt);
  }

  setAircraftVisible(visible: boolean): void {
    if (this.aircraft) this.aircraft.visible = visible;
  }

  onFrame(callback: () => void): () => void {
    return this.viewer.scene.preUpdate.addEventListener(() => {
      callback();
      // After the camera has moved: keeps the autogen facade pattern fixed to the buildings.
      this.scenery.update();
    });
  }

  dispose(): void {
    this.disposed = true;
    this.aircraft?.destroy();
    this.aircraft = null;
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
  }
}
