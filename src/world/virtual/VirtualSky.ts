import '@babylonjs/core/Probes/reflectionProbe';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ReflectionProbe } from '@babylonjs/core/Probes/reflectionProbe';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Scene } from '@babylonjs/core/scene';
import { SkyMaterial } from '@babylonjs/materials/sky/skyMaterial';
import { sunDirection, sunLight } from './sun';

/**
 * The sky, the sun and the haze of the virtual world.
 *
 * - The sky dome is Babylon.js's SkyMaterial: the Preetham model of sunlight scattered by air
 *   molecules (Rayleigh: the blue) and by haze droplets (Mie: the white glow around the sun).
 *   It writes linear HDR values; the post-process pipeline's ACES tone mapping turns them into
 *   screen colours once, for the sky and the ground alike.
 * - The same sky is rendered once into a small cube map that lights every PBR material (image
 *   based lighting): shadows facing the sky get its blue, metal reflects it.
 * - The sun is a directional light that casts the shadows (set up by the renderer).
 * - Haze is exponential-squared fog towards the horizon's colour, so distant ground melts into
 *   the sky instead of ending at an edge.
 */
/** Exponential-squared fog density near the ground, 1/m. */
const HAZE_DENSITY = 3.4e-5;

/** Edge of the sky box, m. */
const SKY_BOX_SIZE = 100_000;

export class VirtualSky {
  readonly sun: DirectionalLight;
  /** Unit vector from the ground towards the sun (scene axes). */
  readonly toSun: Vector3;
  private readonly dome: Mesh;
  private readonly probe: ReflectionProbe;

  constructor(
    private readonly scene: Scene,
    elevation: number,
    azimuth: number,
  ) {
    const d = sunDirection(elevation, azimuth);
    this.toSun = new Vector3(d.x, d.y, d.z);

    const sky = new SkyMaterial('sky', scene);
    sky.backFaceCulling = false;
    sky.useSunPosition = true;
    sky.distance = SKY_BOX_SIZE;
    sky.sunPosition = this.toSun.scale(sky.distance);
    sky.turbidity = 4; // a clear day with a little haze
    sky.rayleigh = 1.6;
    sky.mieCoefficient = 0.004;
    sky.mieDirectionalG = 0.8;
    // In raw HDR mode this is a plain gain on the Preetham radiance, which is in arbitrary units:
    // 0.1 puts a clear sky at the brightness the ACES curve and the sun's intensity expect.
    sky.luminance = 0.1;
    sky.rawHdrOutput = true; // tone mapped once, by the pipeline
    sky.dithering = true; // no colour banding in the smooth gradient

    // A box that always stays centred on the camera (infinite distance). It writes depth like any
    // mesh, so it must be bigger than anything we want to see: 100 km across (its corners, 87 km
    // away, stay inside the camera's 120 km far plane). Smaller, it hid the far ground and the
    // aircraft seen from the tower.
    this.dome = CreateBox('skyDome', { size: SKY_BOX_SIZE, sideOrientation: 1 }, scene);
    this.dome.material = sky;
    this.dome.infiniteDistance = true;
    this.dome.applyFog = false;
    this.dome.isPickable = false;

    // Image-based lighting from the sky: rendered once (the sun does not move yet), 128 px a side,
    // half-float so the bright sky near the sun keeps its range. Mip maps give the blur that rough
    // materials need.
    this.probe = new ReflectionProbe('skyLight', 128, scene, true, true, true);
    this.probe.renderList?.push(this.dome);
    this.probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    scene.environmentTexture = this.probe.cubeTexture;
    scene.environmentIntensity = 1.3;

    const light = sunLight(elevation);
    this.sun = new DirectionalLight('sun', this.toSun.negate(), scene);
    this.sun.intensity = 3.2 * light.intensity;
    this.sun.diffuse = new Color3(...light.color);
    this.sun.specular = this.sun.diffuse;

    // A faint fill from below for non-PBR materials and the underside of the aircraft (light
    // bounced off the sunlit ground).
    const bounce = new HemisphericLight('bounce', new Vector3(0, -1, 0), scene);
    bounce.intensity = 0.12;
    bounce.diffuse = Color3.FromHexString('#8a9a70');
    bounce.groundColor = Color3.Black();
    bounce.specular = Color3.Black();

    // Haze: visibility of roughly 50 km near the ground, towards a pale horizon blue (linear
    // colour, like the sky). The ground fades out before the sky box's walls 50 km away.
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = HAZE_DENSITY;
    scene.fogColor = new Color3(0.58, 0.68, 0.82);
  }

  /**
   * Once per frame. Haze is mostly in the lowest kilometers of air: as the camera climbs, the fog
   * thins (a simple stand-in for height fog), so the island stays visible from altitude.
   */
  update(cameraHeight: number): void {
    this.scene.fogDensity = HAZE_DENSITY * Math.max(0.3, Math.exp(-Math.max(0, cameraHeight - 300) / 2_500));
  }

  /** Meshes that must not cast or receive shadows, nor be lit. */
  get meshes(): Mesh[] {
    return [this.dome];
  }

  dispose(): void {
    this.probe.dispose();
    this.dome.dispose(false, true);
    this.sun.dispose();
  }
}
