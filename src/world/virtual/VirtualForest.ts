import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import { PBRCustomMaterial } from '@babylonjs/materials/custom/pbrCustomMaterial';
import type { IslandTerrain } from '../island/IslandTerrain';
import { broadleafMesh, coniferMesh, type TreeDetail, type TreeMesh } from '../island/treeModels';
import { cellOrigin, RiverMask, TREE_CELL, TREE_CELLS_PER_SIDE, TREE_STRIDE, TreeKind, treesInCell } from '../island/trees';

/** Time a frame may spend generating tree cells, ms (at least one cell is built per frame). */
const BUILD_BUDGET_MS = 4;

/** How far trees are drawn, and up to where at full detail, m; by graphics quality. */
export interface ForestQuality {
  /** Trees beyond this are not drawn (the terrain's canopy colour stands in for them). 0 = none. */
  radius: number;
  /** Cells closer than this use the detailed shapes. */
  nearRadius: number;
}

interface Cell {
  cx: number;
  cy: number;
  /** Ground height in the middle of the cell, for the distance to the camera. */
  height: number;
  /** One mesh per kind and detail: [conifer near, conifer far, broadleaf near, broadleaf far]. */
  meshes: Mesh[];
  near: boolean | null;
}

const KINDS = [TreeKind.Conifer, TreeKind.Broadleaf] as const;
const DETAILS: readonly TreeDetail[] = ['near', 'far'];

/**
 * eNIX Island's trees in Babylon.js: every tree around the camera, from the renderer-free
 * placement in `island/trees.ts`. Trees come in 1 km cells; each cell holds one mesh per kind of
 * tree and level of detail, drawing all its trees of that kind in one call (thin instances: one
 * matrix and one tint per tree). Cells near the camera use the detailed shapes, the others the
 * cheap ones; cells beyond the quality's radius are not drawn, and the terrain's canopy colour
 * stands in for them. Near that radius each tree shrinks into the ground (in the vertex shader),
 * so the woods fade in smoothly instead of popping cell by cell.
 */
export class VirtualForest {
  /** Vertex data of each shape: [conifer near, conifer far, broadleaf near, broadleaf far]. */
  private readonly shapes: { name: string; data: VertexData }[] = [];
  private readonly material: PBRCustomMaterial;
  private readonly cells = new Map<number, Cell>();
  private readonly river: RiverMask;
  /** Camera position (x, y, z) and the radius where trees have shrunk away (w), for the shader. */
  private readonly fade = new Vector4(0, 0, 0, 0);
  private quality: ForestQuality = { radius: 0, nearRadius: 0 };
  /** Camera position at the last update (map east, north), to notice a jump. */
  private lastE = Number.NaN;
  private lastN = Number.NaN;

  constructor(
    private readonly scene: Scene,
    private readonly terrain: IslandTerrain,
    river: readonly (readonly [number, number, number])[],
  ) {
    this.river = new RiverMask(river);
    this.material = this.createMaterial();
    const shapes: Record<string, TreeMesh> = {
      'conifer near': coniferMesh('near'),
      'conifer far': coniferMesh('far'),
      'broadleaf near': broadleafMesh('near'),
      'broadleaf far': broadleafMesh('far'),
    };
    for (const kind of KINDS) {
      for (const detail of DETAILS) {
        const name = `${kind === TreeKind.Conifer ? 'conifer' : 'broadleaf'} ${detail}`;
        const shape = shapes[name];
        const data = new VertexData();
        data.positions = shape.positions;
        data.normals = shape.normals;
        data.colors = shape.colors;
        data.indices = shape.indices;
        this.shapes.push({ name: `tree ${name}`, data });
      }
    }
  }

  setQuality(quality: ForestQuality): void {
    this.quality = quality;
    if (quality.radius <= 0) this.clear();
  }

  /** Once per frame: builds the cells coming into range, drops those left behind, picks detail. */
  update(camera: Vector3, all = false): void {
    const { radius, nearRadius } = this.quality;
    this.fade.set(camera.x, camera.y, camera.z, radius);
    if (radius <= 0) return;
    const e = camera.x;
    const n = -camera.z;
    // After a jump (a reset, a new start position) build every cell in range at once rather
    // than a few per frame, so the woods are there right away.
    if (!(Math.hypot(e - this.lastE, n - this.lastN) < 1_000)) all = true;
    this.lastE = e;
    this.lastN = n;
    // Cells already built: detail by distance; hidden out of range, dropped further out (with a
    // margin, so turning back does not rebuild them).
    for (const [key, cell] of this.cells) {
      const distance = this.cellDistance(cell.cx, cell.cy, camera);
      if (distance <= radius) this.setDetail(cell, distance < nearRadius);
      else if (distance > radius + TREE_CELL) this.drop(key, cell);
      else this.hide(cell);
    }
    // Cells in range not built yet.
    const half = TREE_CELLS_PER_SIDE * TREE_CELL * 0.5;
    const wanted: { cx: number; cy: number; distance: number }[] = [];
    const x0 = Math.max(0, Math.floor((e - radius + half) / TREE_CELL));
    const x1 = Math.min(TREE_CELLS_PER_SIDE - 1, Math.floor((e + radius + half) / TREE_CELL));
    const y0 = Math.max(0, Math.floor((n - radius + half) / TREE_CELL));
    const y1 = Math.min(TREE_CELLS_PER_SIDE - 1, Math.floor((n + radius + half) / TREE_CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (this.cells.has(cy * TREE_CELLS_PER_SIDE + cx)) continue;
        const distance = this.cellDistance(cx, cy, camera);
        if (distance <= radius) wanted.push({ cx, cy, distance });
      }
    }
    wanted.sort((a, b) => a.distance - b.distance);
    const start = performance.now();
    for (const w of wanted) {
      const cell = this.build(w.cx, w.cy);
      this.cells.set(w.cy * TREE_CELLS_PER_SIDE + w.cx, cell);
      this.setDetail(cell, w.distance < nearRadius);
      if (!all && performance.now() - start > BUILD_BUDGET_MS) break;
    }
  }

  dispose(): void {
    this.clear();
    this.material.dispose(true, true);
  }

  private clear(): void {
    for (const [key, cell] of this.cells) this.drop(key, cell);
  }

  private drop(key: number, cell: Cell): void {
    for (const m of cell.meshes) m.dispose();
    this.cells.delete(key);
  }

  /** Distance from the camera to the nearest point of a cell (at its middle height), m. */
  private cellDistance(cx: number, cy: number, camera: Vector3): number {
    const o = cellOrigin(cx, cy);
    const e = camera.x;
    const n = -camera.z;
    const de = Math.max(o.e - e, 0, e - (o.e + TREE_CELL));
    const dn = Math.max(o.n - n, 0, n - (o.n + TREE_CELL));
    const h = this.cells.get(cy * TREE_CELLS_PER_SIDE + cx)?.height ?? this.terrain.heightAt(o.e + TREE_CELL / 2, o.n + TREE_CELL / 2);
    return Math.hypot(de, dn, Math.max(0, camera.y - h - 30));
  }

  private hide(cell: Cell): void {
    if (cell.near === null) return;
    cell.near = null;
    for (const m of cell.meshes) m.setEnabled(false);
  }

  private setDetail(cell: Cell, near: boolean): void {
    if (cell.near === near) return;
    cell.near = near;
    // meshes: [conifer near, conifer far, broadleaf near, broadleaf far] (null slots are absent).
    cell.meshes.forEach((m) => m.setEnabled(m.metadata === (near ? 'near' : 'far')));
  }

  /** Generates one cell's trees and its meshes. */
  private build(cx: number, cy: number): Cell {
    const o = cellOrigin(cx, cy);
    const trees = treesInCell(this.terrain, cx, cy, (e, n) => !this.river.near(e, n));
    const cell: Cell = { cx, cy, height: Math.max(0, this.terrain.heightAt(o.e + TREE_CELL / 2, o.n + TREE_CELL / 2)), meshes: [], near: null };
    KINDS.forEach((kind, k) => {
      let count = 0;
      for (let t = 0; t < trees.length; t += TREE_STRIDE) if (trees[t + 6] === kind) count++;
      if (count === 0) return;
      const matrices = new Float32Array(count * 16);
      const colors = new Float32Array(count * 4);
      let i = 0;
      for (let t = 0; t < trees.length; t += TREE_STRIDE) {
        if (trees[t + 6] !== kind) continue;
        const e = trees[t];
        const n = trees[t + 1];
        const height = trees[t + 3];
        const width = trees[t + 4] * height;
        const yaw = trees[t + 5];
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        // Scale (width, height, width), turn about y, then move into place; sunk half a meter so
        // the trunk stays in the ground on a slope. Babylon.js matrices: rows, translation last.
        const m = i * 16;
        matrices[m] = c * width;
        matrices[m + 2] = -s * width;
        matrices[m + 5] = height;
        matrices[m + 8] = s * width;
        matrices[m + 10] = c * width;
        matrices[m + 12] = e;
        matrices[m + 13] = trees[t + 2] - 0.5;
        matrices[m + 14] = -n;
        matrices[m + 15] = 1;
        // Each tree its own shade and a slight change of hue; a few lowland trees yellower.
        const r1 = fract(Math.sin(e * 12.9898 + n * 78.233) * 43758.5453);
        const r2 = fract(Math.sin(e * 39.346 + n * 11.135) * 24634.6345);
        const shade = 0.78 + 0.44 * r1;
        const yellow = kind === TreeKind.Broadleaf && r2 > 0.9 ? 1.45 : 1;
        colors[i * 4] = shade * (0.9 + 0.2 * r2) * yellow;
        colors[i * 4 + 1] = shade * (yellow > 1 ? 1.15 : 1);
        colors[i * 4 + 2] = shade * (0.85 + 0.25 * (1 - r2));
        colors[i * 4 + 3] = 1;
        i++;
      }
      DETAILS.forEach((detail, d) => {
        const shape = this.shapes[k * 2 + d];
        // Its own copy of the shape: meshes sharing one geometry (Mesh.clone, Geometry.applyToMesh)
        // drew none of their thin instances. A shape is a few kilobytes.
        const mesh = new Mesh(`${shape.name} ${cx},${cy}`, this.scene);
        shape.data.applyToMesh(mesh, false);
        mesh.material = this.material;
        mesh.isPickable = false;
        mesh.metadata = detail;
        mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
        mesh.thinInstanceSetBuffer('color', colors, 4, true);
        // The bounding box of all its trees, so the camera skips cells behind it.
        mesh.thinInstanceRefreshBoundingInfo(false);
        mesh.setEnabled(false);
        cell.meshes.push(mesh);
      });
    });
    return cell;
  }

  /**
   * One material for every tree: physically based, lit by the sun and the sky, coloured by the
   * shapes' vertex colours times each tree's tint. Its vertex shader shrinks each tree towards its
   * base over the last 15 % of the drawing radius, so trees grow out of the ground as they come
   * into range.
   */
  private createMaterial(): PBRCustomMaterial {
    const m = new PBRCustomMaterial('trees', this.scene);
    m.metallic = 0;
    m.roughness = 0.88;
    m.albedoColor = Color3.White();
    m.environmentIntensity = 0.8;
    m.AddUniform('treeFade', 'vec4', this.fade);
    m.Vertex_After_WorldPosComputed(`
vec3 treeBase = finalWorld[3].xyz;
float treeDist = distance(treeBase, treeFade.xyz);
float treeGrow = 1.0 - smoothstep(treeFade.w * 0.85, treeFade.w, treeDist);
worldPos.xyz = treeBase + (worldPos.xyz - treeBase) * treeGrow;
vPositionW = worldPos.xyz;
`);
    return m;
  }
}

function fract(x: number): number {
  return x - Math.floor(x);
}
