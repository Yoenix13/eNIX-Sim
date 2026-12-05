import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { PBRCustomMaterial } from '@babylonjs/materials/custom/pbrCustomMaterial';
import type { IslandTerrain } from '../island/IslandTerrain';
import { buildChunkMesh, CHUNK_CELLS, CHUNKS_PER_SIDE, chunkHeightRange, lodForDistance } from '../island/terrainMesh';
import { grassTexture, macroTexture, rockTexture, sandTexture } from './terrainTextures';

/**
 * Time a frame may spend rebuilding chunks whose level of detail changed, ms (at least one chunk
 * is rebuilt per frame; a full-detail chunk takes a few ms), so flying never stutters.
 */
const REBUILD_BUDGET_MS = 3;

interface Chunk {
  mesh: Mesh;
  lod: number;
  /** Bounding box in the scene, for the distance to the camera. */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * eNIX Island's ground in Babylon.js: 16 × 16 chunks whose detail follows the camera (every
 * 29 m sample nearby, every 470 m far away), with one physically based material that blends
 * grass, rock, sand and farm fields from the per-vertex weights of `landcover.ts`, with a forest
 * canopy painted over the wooded ground.
 */
export class VirtualTerrain {
  private readonly chunks: Chunk[] = [];
  private readonly material: PBRCustomMaterial;
  private detail = 1;
  private bias = 0;
  private receiveShadows = false;

  constructor(
    private readonly scene: Scene,
    private readonly terrain: IslandTerrain,
  ) {
    this.material = this.createMaterial();
    const spacing = terrain.spacing;
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const mesh = new Mesh(`terrain ${cx},${cy}`, scene);
        mesh.material = this.material;
        mesh.isPickable = false;
        const [minH, maxH] = chunkHeightRange(terrain, cx, cy);
        const west = terrain.position(cx * CHUNK_CELLS, cy * CHUNK_CELLS);
        const size = CHUNK_CELLS * spacing;
        this.chunks.push({ mesh, lod: -1, minX: west.e, maxX: west.e + size, minY: minH, maxY: maxH, minZ: -west.n, maxZ: -west.n + size });
      }
    }
  }

  /** Quality: `detail` scales the level-of-detail distances, `bias` coarsens every chunk. */
  setQuality(detail: number, bias: number): void {
    this.detail = detail;
    this.bias = bias;
  }

  setReceiveShadows(receive: boolean): void {
    this.receiveShadows = receive;
    for (const c of this.chunks) c.mesh.receiveShadows = receive;
  }

  /**
   * Once per frame: picks each chunk's level of detail from its distance to the camera and
   * rebuilds the few nearest that changed. `all` rebuilds every chunk now (the first frame).
   */
  update(camera: Vector3, all = false): void {
    const pending: { chunk: Chunk; lod: number; distance: number }[] = [];
    for (const chunk of this.chunks) {
      const dx = Math.max(chunk.minX - camera.x, 0, camera.x - chunk.maxX);
      const dy = Math.max(chunk.minY - camera.y, 0, camera.y - chunk.maxY);
      const dz = Math.max(chunk.minZ - camera.z, 0, camera.z - chunk.maxZ);
      const distance = Math.hypot(dx, dy, dz);
      const lod = lodForDistance(distance, this.detail, this.bias);
      if (lod !== chunk.lod) pending.push({ chunk, lod, distance });
    }
    pending.sort((a, b) => a.distance - b.distance);
    const start = performance.now();
    for (const p of pending) {
      this.build(p.chunk, p.lod);
      if (!all && performance.now() - start > REBUILD_BUDGET_MS) break;
    }
  }

  dispose(): void {
    for (const c of this.chunks) c.mesh.dispose();
    this.material.dispose(true, true);
  }

  private build(chunk: Chunk, lod: number): void {
    const index = this.chunks.indexOf(chunk);
    const cx = index % CHUNKS_PER_SIDE;
    const cy = Math.floor(index / CHUNKS_PER_SIDE);
    const data = buildChunkMesh(this.terrain, cx, cy, lod);
    const vertexData = new VertexData();
    vertexData.positions = data.positions;
    vertexData.normals = data.normals;
    vertexData.indices = data.indices;
    vertexData.applyToMesh(chunk.mesh, false);
    chunk.mesh.setVerticesData('splat', data.splats, false, 4);
    chunk.mesh.setVerticesData('forest', data.forests, false, 1);
    chunk.mesh.receiveShadows = this.receiveShadows;
    chunk.lod = lod;
  }

  /**
   * One PBR material for the whole island. Its albedo is computed in the shader: four ground
   * textures (in meters on the world, not stretched over a chunk) blended by the vertex weights,
   * with large blotches that break the tiling, and farm fields drawn as a pattern of plots.
   */
  private createMaterial(): PBRCustomMaterial {
    const scene = this.scene;
    const m = new PBRCustomMaterial('terrain', scene);
    m.metallic = 0;
    m.roughness = 0.93;
    m.albedoColor = Color3.White();
    // Grass and soil reflect only a little of the sky.
    m.environmentIntensity = 0.75;
    m.AddAttribute('splat');
    m.AddAttribute('forest');
    m.AddUniform('grassTex', 'sampler2D', grassTexture(scene));
    m.AddUniform('rockTex', 'sampler2D', rockTexture(scene));
    m.AddUniform('sandTex', 'sampler2D', sandTexture(scene));
    m.AddUniform('macroTex', 'sampler2D', macroTexture(scene));
    m.Vertex_Definitions('attribute vec4 splat; attribute float forest; varying vec4 vSplat; varying float vForest;');
    m.Vertex_MainEnd('vSplat = splat; vForest = forest;');
    m.Fragment_Definitions(`
varying vec4 vSplat;
varying float vForest;
float enixHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Farm plots of 260 × 180 m, turned slightly off north; about half are split in two, so plot
// sizes vary. Each plot has its own crop colour and its rows run one way or the other.
vec3 enixField(vec2 p) {
  vec2 q = vec2(p.x * 0.94 + p.y * 0.34, -p.x * 0.34 + p.y * 0.94);
  vec2 cellSize = vec2(260.0, 180.0);
  vec2 cell = floor(q / cellSize);
  vec2 f = fract(q / cellSize);
  vec2 size = cellSize;
  float split = enixHash(cell + 3.1);
  if (split < 0.3) { cell.x += step(0.5, f.x) * 0.5; size.x *= 0.5; f.x = fract(f.x * 2.0); }
  else if (split < 0.55) { cell.y += step(0.5, f.y) * 0.5; size.y *= 0.5; f.y = fract(f.y * 2.0); }
  float r = enixHash(cell);
  vec3 c = r < 0.25 ? vec3(0.26, 0.21, 0.10) : r < 0.5 ? vec3(0.085, 0.15, 0.04) : r < 0.68 ? vec3(0.15, 0.11, 0.065) : r < 0.85 ? vec3(0.14, 0.16, 0.065) : vec3(0.07, 0.12, 0.035);
  c *= 0.9 + 0.2 * enixHash(cell + 11.0);
  float rowDir = enixHash(cell + 7.0) < 0.5 ? q.x : q.y;
  c *= 0.93 + 0.07 * sin(rowDir * 1.6);
  float edge = min(min(f.x, 1.0 - f.x) * size.x, min(f.y, 1.0 - f.y) * size.y);
  return mix(vec3(0.07, 0.10, 0.04), c, smoothstep(1.5, 4.0, edge));
}
`);
    m.Fragment_Custom_Albedo(`
vec2 wp = vec2(vPositionW.x, -vPositionW.z);
float macro = texture2D(macroTex, wp / 3100.0).r;
float macro2 = texture2D(macroTex, wp / 430.0).r;
vec3 grassC = toLinearSpace(texture2D(grassTex, wp / 24.0).rgb) * mix(0.7, 1.25, macro);
grassC = mix(grassC, grassC * vec3(1.25, 1.08, 0.62), smoothstep(0.52, 0.75, macro2));
vec3 rockC = toLinearSpace(texture2D(rockTex, wp / 37.0).rgb) * mix(0.75, 1.15, macro2);
vec3 sandC = toLinearSpace(texture2D(sandTex, wp / 15.0).rgb);
vec3 farmC = enixField(wp) * mix(0.8, 1.15, toLinearSpace(texture2D(grassTex, wp / 7.0).rgb).g * 6.0);
vec4 w = max(vSplat, vec4(0.0));
w /= max(w.x + w.y + w.z + w.w, 1e-4);
surfaceAlbedo = grassC * w.x + rockC * w.y + sandC * w.z + farmC * w.w;
// Woods: from afar, a dark canopy of tree crowns (bright and dark crowns in clumps, a few
// darker gaps); near the camera the 3D trees stand on it and it reads as the shaded forest floor.
// (Only where there are woods: the two extra texture reads cost on slow GPUs.)
if (vForest > 0.02) {
  float crowns = texture2D(macroTex, wp / 37.0).r;
  float clumps = texture2D(macroTex, wp / 260.0).r;
  vec3 canopyC = mix(vec3(0.022, 0.042, 0.018), vec3(0.055, 0.085, 0.03), smoothstep(0.3, 0.75, crowns));
  canopyC *= mix(0.75, 1.2, clumps) * mix(0.85, 1.1, macro);
  float wood = smoothstep(0.05, 0.6, vForest) * (w.x + w.w);
  surfaceAlbedo = mix(surfaceAlbedo, canopyC, wood);
}
`);
    return m;
  }
}
