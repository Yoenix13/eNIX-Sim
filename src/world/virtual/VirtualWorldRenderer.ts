import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Engine } from '@babylonjs/core/Engines/engine';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import { ISLAND_DATA_URL } from '../../config';
import type { AircraftState } from '../../physics/types';
import { ISLAND } from '../island/generateIsland';
import { loadIsland, type IslandData } from '../island/loadIsland';
import type { Airport } from '../airports';
import { renderSettings, type GraphicsQuality } from '../graphicsSettings';
import type { GeoPoint, SceneryResult, WorldOptions, WorldRenderer } from '../WorldRenderer';
import { LocalFrame } from './localFrame';
import { DEFAULT_SUN } from './sun';
import { VirtualAircraft } from './VirtualAircraft';
import { VirtualCamera } from './VirtualCamera';
import { VirtualSky } from './VirtualSky';
import { VirtualTerrain } from './VirtualTerrain';
import { VirtualWater } from './VirtualWater';

const DEG = Math.PI / 180;
/** Half the size of the square the sun's shadow map covers around the aircraft, m. */
const SHADOW_HALF_SIZE = 14;

/**
 * The virtual world, drawn by Babylon.js: eNIX Island (terrain with levels of detail, the sea and
 * a river) in a physically based scene (PBR materials lit by the sun and by the sky itself), sun
 * shadows, haze, and an HDR pipeline with ACES tone mapping and anti-aliasing.
 *
 * Fully offline: the island's heightmap ships with the app. The scene's origin is the island's
 * origin at sea level, so scene y is the height above sea level (this world has no geoid offset).
 * The physics' ground comes from the same heightmap, on the same triangles that are drawn.
 */
export class VirtualWorldRenderer implements WorldRenderer {
  readonly kind = 'virtual';
  readonly missingToken = false;
  readonly camera: VirtualCamera;
  readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly frame: LocalFrame;
  private readonly sky: VirtualSky;
  private readonly pipeline: DefaultRenderingPipeline;
  private shadows: ShadowGenerator | null = null;
  /** Meshes that receive the sun's shadow (the runways; the terrain and water have their own switch). */
  private readonly shadowReceivers: { receiveShadows: boolean }[] = [];
  private readonly island: IslandData;
  private readonly terrain: VirtualTerrain;
  private readonly water: VirtualWater;
  private lastFrame = performance.now();
  private aircraft: VirtualAircraft | null = null;
  private readonly resizeObserver: ResizeObserver;
  private disposed = false;

  private constructor(container: HTMLElement, options: WorldOptions, island: IslandData) {
    this.island = island;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'world__canvas';
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;touch-action:none';
    container.appendChild(this.canvas);

    // No canvas anti-aliasing: the pipeline draws to its own multisampled target instead.
    this.engine = new Engine(this.canvas, false, { stencil: true, preserveDrawingBuffer: false }, true);
    const scene = new Scene(this.engine);
    this.scene = scene;
    // Right-handed with Y up, like glTF: the aircraft file loads with no axis conversion.
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0.5, 0.62, 0.8, 1);
    // Nothing in the world is clickable: skip the per-mouse-move picking work.
    scene.skipPointerMovePicking = true;

    const DEGREES = Math.PI / 180;
    this.frame = new LocalFrame(ISLAND.origin.latitude * DEGREES, ISLAND.origin.longitude * DEGREES, 0);
    this.camera = new VirtualCamera(scene, this.frame, options.airport.tower);
    scene.activeCamera = this.camera.camera;

    this.sky = new VirtualSky(scene, DEFAULT_SUN.elevation, DEFAULT_SUN.azimuth);

    // HDR rendering, then ACES filmic tone mapping (the film-like curve games use: bright sky and
    // sunlit metal roll off softly instead of clipping to white), then FXAA / MSAA.
    this.pipeline = new DefaultRenderingPipeline('main', true, scene, [this.camera.camera]);
    this.pipeline.imageProcessingEnabled = true;
    const ip = this.pipeline.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.0;
    ip.contrast = 1.1;

    this.terrain = new VirtualTerrain(scene, island.terrain);
    this.water = new VirtualWater(scene, island.terrain, island.river);
    this.buildRunways(options.airport);
    // Every frame: the terrain's detail follows the camera, the sea's waves move.
    let first = true;
    scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = Math.min((now - this.lastFrame) / 1000, 0.25);
      this.lastFrame = now;
      this.terrain.update(this.camera.camera.position, first);
      this.sky.update(this.camera.camera.position.y);
      first = false;
      this.water.update(dt);
    });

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
    const island = await loadIsland(ISLAND_DATA_URL);
    return new VirtualWorldRenderer(container, options, island);
  }

  setScenery(): Promise<SceneryResult> {
    return Promise.resolve({ active: 'flat', error: null }); // one scenery only, for now
  }

  setQuality(quality: GraphicsQuality): void {
    const r = renderSettings(quality, window.devicePixelRatio);
    // Babylon.js counts render pixels the other way round: 0.5 = twice the resolution.
    this.engine.setHardwareScalingLevel(1 / r.resolutionScale);
    this.pipeline.samples = r.msaaSamples;
    this.pipeline.fxaaEnabled = r.fxaa;
    // Terrain detail: Low draws every chunk one level coarser; Ultra keeps fine detail further.
    if (quality === 'low') this.terrain.setQuality(1, 1);
    else this.terrain.setQuality(quality === 'ultra' ? 1.6 : 1, 0);
    this.setShadows(r.shadows ? r.shadowMapSize : 0, r.softShadows);
  }

  groundHeightsAt(points: GeoPoint[]): Promise<number[]> {
    return Promise.resolve(points.map((p) => this.groundHeight(p)));
  }

  /**
   * Ground under a point, m above sea level: the island's heightmap, or the sea's surface. The
   * aircraft can touch down on the water (and the flight model decides what that does to it).
   */
  groundHeight(point: GeoPoint): number {
    const p = this.frame.toScene(point.latitude, point.longitude, 0);
    return Math.max(this.island.terrain.heightAt(p.x, -p.z), 0);
  }

  async loadAircraft(url: string): Promise<void> {
    const aircraft = await VirtualAircraft.load(this.scene, url, this.frame);
    if (this.disposed) return aircraft.dispose();
    this.aircraft?.dispose();
    this.aircraft = aircraft;
    this.addShadowCasters();
  }

  updateAircraft(state: AircraftState, dt: number): void {
    if (!this.aircraft) return;
    this.aircraft.update(state, dt);
    // The shadow map only covers a small square around the aircraft (the only thing that casts
    // a shadow yet), so it stays sharp: move the light's viewpoint along with it.
    if (this.shadows) {
      this.sky.sun.position.copyFrom(this.aircraft.position).addInPlace(this.sky.toSun.scale(200));
    }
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
    this.shadows?.dispose();
    this.pipeline.dispose();
    this.terrain.dispose();
    this.water.dispose();
    this.sky.dispose();
    this.scene.dispose();
    this.engine.dispose();
    this.canvas.remove();
  }

  // ---------------------------------------------------------------------------

  /** Turns the sun's shadows on with a map of `mapSize` pixels, or off with 0. */
  private setShadows(mapSize: number, soft: boolean): void {
    const current = this.shadows;
    if (current && current.getShadowMap()?.getSize().width === mapSize && current.usePercentageCloserFiltering === soft) return;
    current?.dispose();
    this.shadows = null;
    for (const r of this.shadowReceivers) r.receiveShadows = mapSize > 0;
    this.terrain.setReceiveShadows(mapSize > 0);
    this.water.setReceiveShadows(mapSize > 0);
    if (mapSize <= 0) return;

    const sun = this.sky.sun;
    // A fixed box around the aircraft instead of one fitted to every caster each frame.
    sun.autoUpdateExtends = false;
    sun.orthoLeft = -SHADOW_HALF_SIZE;
    sun.orthoRight = SHADOW_HALF_SIZE;
    sun.orthoBottom = -SHADOW_HALF_SIZE;
    sun.orthoTop = SHADOW_HALF_SIZE;
    sun.shadowMinZ = 1;
    sun.shadowMaxZ = 400;

    const shadows = new ShadowGenerator(mapSize, sun);
    if (soft) {
      // Percentage-closer filtering: smooth, slightly soft edges like a real sun's penumbra.
      shadows.usePercentageCloserFiltering = true;
      shadows.filteringQuality = ShadowGenerator.QUALITY_HIGH;
    }
    shadows.bias = 0.0005;
    shadows.normalBias = 0.01;
    shadows.darkness = 0.3; // the sky (and light bounced off the ground) still lights the shadow
    this.shadows = shadows;
    this.addShadowCasters();
  }

  private addShadowCasters(): void {
    if (!this.shadows || !this.aircraft) return;
    for (const mesh of this.aircraft.meshes) this.shadows.addShadowCaster(mesh, false);
  }

  /** Each runway as a flat asphalt strip with a white centerline, drawn just over the grass. */
  private buildRunways(airport: Airport): void {
    const asphalt = new PBRMaterial('asphalt', this.scene);
    asphalt.albedoColor = Color3.FromHexString('#2f3337');
    asphalt.metallic = 0;
    asphalt.roughness = 0.85;
    const paint = new PBRMaterial('paint', this.scene);
    paint.albedoColor = Color3.FromHexString('#e8e8e2');
    paint.metallic = 0;
    paint.roughness = 0.7;

    const seen = new Set<string>();
    for (const rwy of Object.values(airport.runways)) {
      const key = [rwy.from.ident, rwy.to.ident].sort().join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      // On the island's airport plateau, which is flat at the runway's elevation.
      const a = this.frame.toScene(rwy.from.latitude * DEG, rwy.from.longitude * DEG, ISLAND.airportElevation);
      const b = this.frame.toScene(rwy.to.latitude * DEG, rwy.to.longitude * DEG, ISLAND.airportElevation);
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      // A ground plane's length runs along its local Z; turn Z onto the runway direction.
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      // A few centimeters over the grass (the wheels never notice), so the asphalt and the paint
      // win the depth test against it.
      const strips: [number, number, PBRMaterial][] = [
        [rwy.widthM, 0.03, asphalt],
        [0.9, 0.06, paint],
      ];
      for (const [width, lift, material] of strips) {
        const strip = CreateGround(`RWY ${key}`, { width, height: length, subdivisions: 1 }, this.scene);
        strip.position.set((a.x + b.x) / 2, a.y + lift, (a.z + b.z) / 2);
        strip.rotation.y = yaw;
        strip.material = material;
        strip.isPickable = false;
        strip.receiveShadows = true;
        this.shadowReceivers.push(strip);
      }
    }
  }
}
