import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Engine } from '@babylonjs/core/Engines/engine';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import type { AircraftState } from '../../physics/types';
import type { Airport } from '../airports';
import { renderSettings, type GraphicsQuality } from '../graphicsSettings';
import type { GeoPoint, SceneryResult, WorldOptions, WorldRenderer } from '../WorldRenderer';
import { LocalFrame } from './localFrame';
import { DEFAULT_SUN } from './sun';
import { VirtualAircraft } from './VirtualAircraft';
import { VirtualCamera } from './VirtualCamera';
import { VirtualSky } from './VirtualSky';

const DEG = Math.PI / 180;
/** Size of the placeholder ground, m: far past the haze, so its edge is never seen. */
const GROUND_SIZE = 200_000;
/** The grass texture repeats every this many meters. */
const GRASS_TILE = 24;
/** Half the size of the square the sun's shadow map covers around the aircraft, m. */
const SHADOW_HALF_SIZE = 14;

/**
 * The virtual world, drawn by Babylon.js: a physically based scene (PBR materials lit by the sun
 * and by the sky itself), sun shadows, haze, and an HDR pipeline with ACES tone mapping and
 * anti-aliasing. The ground is still a flat plain at the start runway's elevation with the
 * airport's runways; roadmap item A3 replaces it with the island.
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
  private readonly sky: VirtualSky;
  private readonly pipeline: DefaultRenderingPipeline;
  private shadows: ShadowGenerator | null = null;
  /** Meshes that receive the sun's shadow (the ground and the runways). */
  private readonly shadowReceivers: { receiveShadows: boolean }[] = [];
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

    // No canvas anti-aliasing: the pipeline draws to its own multisampled target instead.
    this.engine = new Engine(this.canvas, false, { stencil: true, preserveDrawingBuffer: false }, true);
    const scene = new Scene(this.engine);
    this.scene = scene;
    // Right-handed with Y up, like glTF: the aircraft file loads with no axis conversion.
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0.5, 0.62, 0.8, 1);
    // Nothing in the world is clickable: skip the per-mouse-move picking work.
    scene.skipPointerMovePicking = true;

    this.groundLevel = options.spawn.elevationMsl;
    this.frame = new LocalFrame(options.spawn.latitude, options.spawn.longitude, this.groundLevel);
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
    this.pipeline.samples = r.msaaSamples;
    this.pipeline.fxaaEnabled = r.fxaa;
    this.setShadows(r.shadows ? r.shadowMapSize : 0, r.softShadows);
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

  /**
   * The grass. Split into many tiles even though it is flat: GPUs interpolate depth badly across
   * triangles kilometers wide, which let the grass poke through the runway and hide the wheels.
   */
  private buildGround(): void {
    const ground = CreateGround('ground', { width: GROUND_SIZE, height: GROUND_SIZE, subdivisions: 200 }, this.scene);
    const grass = new PBRMaterial('grass', this.scene);
    grass.albedoTexture = this.grassTexture();
    grass.metallic = 0;
    grass.roughness = 0.95;
    // Grass reflects a little of the sky at grazing angles, not a mirror sheen.
    grass.environmentIntensity = 0.7;
    ground.material = grass;
    ground.isPickable = false;
    ground.receiveShadows = true;
    this.shadowReceivers.push(ground);
  }

  /**
   * A grass texture drawn on a canvas at start-up (no image file to ship): blades of slightly
   * different greens with darker and drier patches, so the ground shows speed and height instead
   * of a flat colour. It tiles seamlessly because every mark wraps around the edges.
   */
  private grassTexture(): DynamicTexture {
    const size = 256;
    const texture = new DynamicTexture('grassTexture', { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    ctx.fillStyle = '#4c6b34';
    ctx.fillRect(0, 0, size, size);
    let seed = 12345;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const dab = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color;
      for (const dx of [-size, 0, size])
        for (const dy of [-size, 0, size]) {
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
    };
    for (let i = 0; i < 40; i++) dab(random() * size, random() * size, 10 + random() * 22, `rgba(${random() < 0.5 ? '96,118,52' : '52,80,38'},0.25)`);
    for (let i = 0; i < 2600; i++) {
      const g = 70 + Math.floor(random() * 60);
      dab(random() * size, random() * size, 0.6 + random() * 1.1, `rgba(${Math.floor(g * 0.6)},${g + 20},${Math.floor(g * 0.4)},0.55)`);
    }
    texture.update(true);
    texture.wrapU = Texture.WRAP_ADDRESSMODE;
    texture.wrapV = Texture.WRAP_ADDRESSMODE;
    texture.uScale = GROUND_SIZE / GRASS_TILE;
    texture.vScale = GROUND_SIZE / GRASS_TILE;
    texture.anisotropicFilteringLevel = 8; // stays sharp at the low angles a pilot sees it from
    return texture;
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
      const a = this.frame.toScene(rwy.from.latitude * DEG, rwy.from.longitude * DEG, this.groundLevel);
      const b = this.frame.toScene(rwy.to.latitude * DEG, rwy.to.longitude * DEG, this.groundLevel);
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
        strip.position.set((a.x + b.x) / 2, lift, (a.z + b.z) / 2);
        strip.rotation.y = yaw;
        strip.material = material;
        strip.isPickable = false;
        strip.receiveShadows = true;
        this.shadowReceivers.push(strip);
      }
    }
  }
}
