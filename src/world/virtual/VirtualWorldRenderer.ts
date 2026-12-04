import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { AircraftState } from '../../physics/types';
import type { Airport } from '../airports';
import { renderSettings, type GraphicsQuality } from '../graphicsSettings';
import type { GeoPoint, SceneryResult, WorldOptions, WorldRenderer } from '../WorldRenderer';
import { LocalFrame } from './localFrame';
import { VirtualAircraft } from './VirtualAircraft';
import { VirtualCamera } from './VirtualCamera';

const DEG = Math.PI / 180;
/** Size of the placeholder ground, m: far past the haze, so its edge is never seen. */
const GROUND_SIZE = 200_000;
const SKY = Color3.FromHexString('#9cc3e6');
const GRASS = Color3.FromHexString('#4f6e3a');
const ASPHALT = Color3.FromHexString('#3a3f46');

/**
 * The virtual world, drawn by Babylon.js. For now a placeholder: a flat green plain at the
 * start runway's elevation, the airport's runways, a blue sky with haze, and the same aircraft
 * and cameras as the real world. Item A2 of the roadmap makes it beautiful, A3 adds the island.
 *
 * Fully offline: nothing is streamed. The ground height is a constant, so the physics never waits.
 */
export class VirtualWorldRenderer implements WorldRenderer {
  readonly kind = 'virtual';
  readonly missingToken = false;
  readonly camera: VirtualCamera;
  readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly frame: LocalFrame;
  /** Height of the flat ground, m above the ellipsoid (= sea level here: no geoid in this world). */
  private readonly groundLevel: number;
  private aircraft: VirtualAircraft | null = null;
  private readonly resizeObserver: ResizeObserver;
  private disposed = false;

  private constructor(container: HTMLElement, options: WorldOptions) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'world__canvas';
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;touch-action:none';
    container.appendChild(this.canvas);

    this.engine = new Engine(this.canvas, true, { stencil: true, preserveDrawingBuffer: false }, true);
    const scene = new Scene(this.engine);
    this.scene = scene;
    // Right-handed with Y up, like glTF: the aircraft file loads with no axis conversion.
    scene.useRightHandedSystem = true;
    scene.clearColor = Color4.FromColor3(SKY, 1);
    // Haze to the sky colour, so the ground fades into the horizon.
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = SKY;
    scene.fogDensity = 6e-5;

    this.groundLevel = options.spawn.elevationMsl;
    this.frame = new LocalFrame(options.spawn.latitude, options.spawn.longitude, this.groundLevel);
    this.camera = new VirtualCamera(scene, this.frame, options.airport.tower);
    scene.activeCamera = this.camera.camera;

    const sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    sky.intensity = 0.55;
    sky.groundColor = Color3.FromHexString('#4a5a3a');
    // A late-morning sun from the south-east (light travels down, north and west).
    const sun = new DirectionalLight('sun', new Vector3(-0.4, -0.8, -0.45), scene);
    sun.intensity = 1.4;

    this.buildGround();
    this.buildRunways(options.airport);

    this.engine.runRenderLoop(() => {
      try {
        scene.render();
      } catch (err) {
        this.engine.stopRenderLoop();
        options.onError(err);
      }
    });
    this.resizeObserver = new ResizeObserver(() => this.engine.resize());
    this.resizeObserver.observe(container);
  }

  static async create(container: HTMLElement, options: WorldOptions): Promise<VirtualWorldRenderer> {
    return new VirtualWorldRenderer(container, options);
  }

  setScenery(): Promise<SceneryResult> {
    return Promise.resolve({ active: 'flat', error: null }); // one scenery only, for now
  }

  setQuality(quality: GraphicsQuality): void {
    const r = renderSettings(quality, window.devicePixelRatio);
    // Babylon.js counts render pixels the other way round: 0.5 = twice the resolution.
    this.engine.setHardwareScalingLevel(1 / r.resolutionScale);
  }

  groundHeightsAt(points: GeoPoint[]): Promise<number[]> {
    return Promise.resolve(points.map(() => this.groundLevel));
  }

  groundHeight(): number {
    return this.groundLevel;
  }

  async loadAircraft(url: string): Promise<void> {
    const aircraft = await VirtualAircraft.load(this.scene, url, this.frame);
    if (this.disposed) return aircraft.dispose();
    this.aircraft?.dispose();
    this.aircraft = aircraft;
  }

  updateAircraft(state: AircraftState, dt: number): void {
    this.aircraft?.update(state, dt);
  }

  setAircraftVisible(visible: boolean): void {
    if (this.aircraft) this.aircraft.visible = visible;
  }

  onFrame(callback: () => void): () => void {
    const observer = this.scene.onBeforeRenderObservable.add(callback);
    return () => this.scene.onBeforeRenderObservable.remove(observer);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.engine.stopRenderLoop();
    this.aircraft?.dispose();
    this.scene.dispose();
    this.engine.dispose();
    this.canvas.remove();
  }

  // ---------------------------------------------------------------------------

  /**
   * The grass. Split into many tiles even though it is flat: GPUs interpolate depth badly across
   * triangles kilometers wide, which let the grass poke through the runway and hide the wheels.
   */
  private buildGround(): void {
    const ground = CreateGround('ground', { width: GROUND_SIZE, height: GROUND_SIZE, subdivisions: 200 }, this.scene);
    const grass = new StandardMaterial('grass', this.scene);
    grass.diffuseColor = GRASS;
    grass.specularColor = Color3.Black();
    ground.material = grass;
    ground.isPickable = false;
  }

  /** Each runway as a flat strip with a white centerline, drawn just over the grass. */
  private buildRunways(airport: Airport): void {
    const asphalt = new StandardMaterial('asphalt', this.scene);
    asphalt.diffuseColor = ASPHALT;
    asphalt.specularColor = Color3.Black();
    const paint = new StandardMaterial('paint', this.scene);
    paint.diffuseColor = Color3.White();
    paint.specularColor = Color3.Black();

    const seen = new Set<string>();
    for (const rwy of Object.values(airport.runways)) {
      const key = [rwy.from.ident, rwy.to.ident].sort().join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      const a = this.frame.toScene(rwy.from.latitude * DEG, rwy.from.longitude * DEG, this.groundLevel);
      const b = this.frame.toScene(rwy.to.latitude * DEG, rwy.to.longitude * DEG, this.groundLevel);
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      // A ground plane's length runs along its local Z; turn Z onto the runway direction.
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      // A few centimeters over the grass (the wheels never notice), so the asphalt and the paint
      // win the depth test against it.
      const strips: [number, number, StandardMaterial][] = [
        [rwy.widthM, 0.03, asphalt],
        [0.9, 0.06, paint],
      ];
      for (const [width, lift, material] of strips) {
        const strip = CreateGround(`RWY ${key}`, { width, height: length }, this.scene);
        strip.position.set((a.x + b.x) / 2, lift, (a.z + b.z) / 2);
        strip.rotation.y = yaw;
        strip.material = material;
        strip.isPickable = false;
      }
    }
  }
}
