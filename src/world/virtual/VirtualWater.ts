import { Constants } from '@babylonjs/core/Engines/constants';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { PBRCustomMaterial } from '@babylonjs/materials/custom/pbrCustomMaterial';
import type { IslandTerrain } from '../island/IslandTerrain';
import { waveNormalTexture } from './terrainTextures';

/** Edge of the sea plane, m: past the haze and the sky box, so its edge is never seen. */
const SEA_SIZE = 200_000;
/** One tile of the wave normal map covers this many meters. */
const WAVE_TILE = 48;
/** Depth texture: water depth in eighths of a meter, so 0–32 m fits a byte. */
const DEPTH_STEPS_PER_METER = 8;

/**
 * The sea around eNIX Island and its river.
 *
 * The sea is a flat plane at sea level with a physically based material: it reflects the sky (the
 * same image-based light as everything else), catches the sun's glitter on wind waves (a
 * scrolling normal map), and takes its colour from the water depth: turquoise over sand near the
 * beach, deep blue offshore, with a band of foam where waves break. The depth comes from the
 * island's heightmap, uploaded once as a small texture.
 */
export class VirtualWater {
  private readonly sea: Mesh;
  private readonly river: Mesh | null;
  private readonly seaMaterial: PBRCustomMaterial;
  private readonly riverMaterial: PBRMaterial;
  private readonly waves: DynamicTexture;
  private readonly riverWaves: DynamicTexture;
  private time = 0;

  constructor(scene: Scene, terrain: IslandTerrain, river: [number, number, number][]) {
    this.waves = waveNormalTexture(scene);
    this.waves.uScale = SEA_SIZE / WAVE_TILE;
    this.waves.vScale = SEA_SIZE / WAVE_TILE;
    this.waves.level = 0.45;

    this.sea = CreateGround('sea', { width: SEA_SIZE, height: SEA_SIZE, subdivisions: 200 }, scene);
    this.sea.isPickable = false;
    this.seaMaterial = this.createSeaMaterial(scene, terrain);
    this.sea.material = this.seaMaterial;

    // Its own copy: a clone of a canvas texture never receives the drawing, and is never ready.
    this.riverWaves = waveNormalTexture(scene);
    this.riverWaves.uScale = 1;
    this.riverWaves.vScale = 1;
    this.riverWaves.level = 0.25;
    const rm = new PBRMaterial('river', scene);
    rm.albedoColor = new Color3(0.012, 0.035, 0.03);
    rm.metallic = 0;
    rm.roughness = 0.06;
    rm.bumpTexture = this.riverWaves;
    this.riverMaterial = rm;
    this.river = river.length > 1 ? this.createRiver(scene, river) : null;
    if (this.river) this.river.material = rm;
  }

  /** Mirror reflections are the image-based sky for now; shadows land on the sea too. */
  setReceiveShadows(receive: boolean): void {
    this.sea.receiveShadows = receive;
    if (this.river) this.river.receiveShadows = receive;
  }

  /** Once per frame: the waves drift with the wind and the foam pulses. */
  update(dt: number): void {
    this.time += dt;
    this.waves.uOffset = (this.waves.uOffset + dt * 0.0011) % 1;
    this.waves.vOffset = (this.waves.vOffset + dt * 0.0007) % 1;
    this.riverWaves.vOffset = (this.riverWaves.vOffset - dt * 0.02) % 1;
    this.seaMaterial._newUniformInstances['float-uTime'] = this.time;
  }

  dispose(): void {
    this.sea.dispose(false, true);
    this.river?.dispose(false, true);
    this.riverMaterial.dispose(true, true);
  }

  private createSeaMaterial(scene: Scene, terrain: IslandTerrain): PBRCustomMaterial {
    const m = new PBRCustomMaterial('seaMaterial', scene);
    m.metallic = 0;
    m.roughness = 0.07;
    m.albedoColor = Color3.White();
    m.bumpTexture = this.waves;
    m.AddUniform('depthTex', 'sampler2D', this.depthTexture(scene, terrain));
    m.AddUniform('uTime', 'float', 0.0001);
    const half = (terrain.extent / 2).toFixed(1);
    const extent = terrain.extent.toFixed(1);
    m.Fragment_Custom_Albedo(`
vec2 wp = vec2(vPositionW.x, -vPositionW.z);
vec2 depthUV = vec2((wp.x + ${half}) / ${extent}, (${half} - wp.y) / ${extent});
float depth = texture2D(depthTex, depthUV).r * ${(255 / DEPTH_STEPS_PER_METER).toFixed(4)};
vec3 deepC = vec3(0.004, 0.022, 0.042);
vec3 shallowC = vec3(0.03, 0.19, 0.18);
surfaceAlbedo = mix(shallowC, deepC, smoothstep(0.3, 20.0, depth));
float surf = 0.55 + 0.45 * sin(depth * 7.0 - uTime * 1.4 + wp.x * 0.013 + wp.y * 0.011);
float foam = (1.0 - smoothstep(0.15, 1.4, depth)) * surf;
surfaceAlbedo = mix(surfaceAlbedo, vec3(0.7, 0.72, 0.72), foam * 0.85);
`);
    return m;
  }

  /** Water depth over the island's map, a byte per sample (every second sample: about 59 m). */
  private depthTexture(scene: Scene, terrain: IslandTerrain): RawTexture {
    const size = (terrain.size - 1) / 2 + 1;
    const data = new Uint8Array(size * size);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const depth = -terrain.sample(c * 2, r * 2);
        data[r * size + c] = Math.max(0, Math.min(255, Math.round(depth * DEPTH_STEPS_PER_METER)));
      }
    }
    const texture = RawTexture.CreateLuminanceTexture(data, size, size, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
    texture.wrapU = Texture.CLAMP_ADDRESSMODE;
    texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    return texture;
  }

  /**
   * The river as a ribbon of water along its course, at the water height the generator carved
   * the valley for (a little wider than the channel, so its edges tuck under the banks).
   */
  private createRiver(scene: Scene, river: [number, number, number][]): Mesh {
    const halfWidth = 30;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let along = 0;
    for (let i = 0; i < river.length; i++) {
      const [e, n, h] = river[i];
      const [e0, n0] = river[Math.max(i - 1, 0)];
      const [e1, n1] = river[Math.min(i + 1, river.length - 1)];
      const len = Math.hypot(e1 - e0, n1 - n0) || 1;
      // Sideways (to the right of the flow), in map axes.
      const se = (n1 - n0) / len;
      const sn = -(e1 - e0) / len;
      if (i > 0) along += Math.hypot(e - river[i - 1][0], n - river[i - 1][1]);
      positions.push(e - se * halfWidth, h, -(n - sn * halfWidth), e + se * halfWidth, h, -(n + sn * halfWidth));
      uvs.push(0, along / (2 * halfWidth), 1, along / (2 * halfWidth));
      if (i > 0) {
        const a = (i - 1) * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const mesh = new Mesh('river', scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.uvs = uvs;
    data.normals = positions.map((_, k) => (k % 3 === 1 ? 1 : 0));
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    return mesh;
  }
}
