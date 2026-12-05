import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { seededRandom } from '../island/generateIsland';
import { buildingShadows, type AirportBuildings, type BuildingMaterial, type BuildingPart } from '../island/airportBuildings';
import type { IslandTerrain } from '../island/IslandTerrain';

interface MaterialLook {
  color: string;
  metallic: number;
  roughness: number;
  /** Meters per texture repeat, across and up (textures are mapped from world positions). */
  tile?: [number, number];
  texture?: (scene: Scene) => DynamicTexture;
  /** Drawn from both sides (the hangar vaults' end walls wind both ways). */
  twoSided?: boolean;
}

const LOOKS: Record<Exclude<BuildingMaterial, 'towerGlass' | 'sign'>, MaterialLook> = {
  glass: { color: '#8fa6b4', metallic: 0.85, roughness: 0.12, tile: [6, 8], texture: glassTexture },
  cladding: { color: '#ffffff', metallic: 0, roughness: 0.75, tile: [6, 6], texture: claddingTexture },
  concrete: { color: '#b3afa6', metallic: 0, roughness: 0.9 },
  roof: { color: '#8a8c8e', metallic: 0.1, roughness: 0.8, twoSided: true },
  white: { color: '#e9e9e5', metallic: 0, roughness: 0.5 },
  metal: { color: '#a3a8ad', metallic: 0.6, roughness: 0.4 },
  hangarWall: { color: '#ffffff', metallic: 0.3, roughness: 0.55, tile: [4, 4], texture: ribTexture },
  hangarDoor: { color: '#ffffff', metallic: 0.3, roughness: 0.5, tile: [10.25, 7.2], texture: doorTexture },
};

/** How dark the ground is in a building's shadow (the sky still lights it). */
const SHADOW_ALPHA = 0.45;

/**
 * The airport's buildings in the Babylon.js scene: every solid turned to the airport grid, merged
 * into one mesh per material (glass, cladding, metal…) with textures mapped from world positions,
 * the terminal's name board, and their shadows on the ground as one decal mesh.
 *
 * The tower's glass is see-through and only drawn from outside, so the tower view (whose eye is in
 * the cab) looks out through it while the cab's floor and roof frame the view.
 */
export class VirtualAirportBuildings {
  private readonly meshes: Mesh[] = [];
  private readonly materials: PBRMaterial[] = [];
  private readonly textures: Texture[] = [];

  constructor(
    private readonly scene: Scene,
    buildings: AirportBuildings,
    terrain: IslandTerrain,
    toSun: { x: number; y: number; z: number },
  ) {
    const ground = (e: number, n: number) => Math.max(terrain.heightAt(e, n), 0);
    // Turns a part's local X onto the grid's x axis (see the grid in airportLayout.ts).
    const yaw = Math.PI / 2 - buildings.gridHeading;

    const byMaterial = new Map<BuildingMaterial, Mesh[]>();
    for (const part of buildings.parts) {
      const mesh = partMesh(scene, part);
      mesh.position.set(part.e, ground(part.e, part.n) + part.base + (part.shape === 'arch' ? 0 : part.height / 2), -part.n);
      mesh.rotation.y = yaw;
      byMaterial.set(part.material, [...(byMaterial.get(part.material) ?? []), mesh]);
    }
    for (const [name, list] of byMaterial) {
      const merged = Mesh.MergeMeshes(list, true, true);
      if (!merged) continue;
      merged.name = `building ${name}`;
      merged.material = this.material(name);
      if (name !== 'towerGlass') {
        const look = LOOKS[name as keyof typeof LOOKS];
        if (look?.tile) worldUVs(merged, look.tile);
      }
      merged.isPickable = false;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      this.meshes.push(merged);
    }
    for (const board of buildings.nameBoards) this.nameBoard(board, ground(board.e, board.n));
    this.shadows(buildingShadows(buildings, toSun), ground);
  }

  private material(name: BuildingMaterial): PBRMaterial {
    const material = new PBRMaterial(`building ${name}`, this.scene);
    this.materials.push(material);
    if (name === 'towerGlass') {
      // Tinted, mirror-like and see-through; one-sided so it vanishes from inside the cab.
      material.albedoColor = Color3.FromHexString('#2a3c46').toLinearSpace();
      material.metallic = 0.9;
      material.roughness = 0.06;
      material.alpha = 0.32;
      material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      return material;
    }
    const look = LOOKS[name as keyof typeof LOOKS];
    material.albedoColor = Color3.FromHexString(look.color).toLinearSpace();
    material.metallic = look.metallic;
    material.roughness = look.roughness;
    if (look.twoSided) material.backFaceCulling = false;
    if (look.texture) {
      const texture = look.texture(this.scene);
      this.textures.push(texture);
      material.albedoTexture = texture;
    }
    return material;
  }

  /** The airport's name on the terminal, the brand's "NIX" in its cyan, lit from behind. */
  private nameBoard(board: AirportBuildings['nameBoards'][number], groundHeight: number): void {
    const [w, h] = [1024, Math.round((1024 * board.height) / board.width)];
    const texture = new DynamicTexture('name board', { width: w, height: h }, this.scene, true);
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = '#16212a';
    ctx.fillRect(0, 0, w, h);
    ctx.font = `600 ${Math.round(h * 0.62)}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    // Brand casing: "eNIX" with NIX in cyan.
    const pieces: [string, string][] = board.text.startsWith('eNIX')
      ? [['e', '#ffffff'], ['NIX', '#36e3c4'], [board.text.slice(4), '#ffffff']]
      : [[board.text, '#ffffff']];
    const total = pieces.reduce((sum, [t]) => sum + ctx.measureText(t).width, 0);
    let x = (w - total) / 2;
    for (const [t, color] of pieces) {
      ctx.fillStyle = color;
      ctx.fillText(t, x, h * 0.54);
      x += ctx.measureText(t).width;
    }
    texture.update(true);
    this.textures.push(texture);

    const right: [number, number] = [-board.facing[1], board.facing[0]];
    const corner = (along: number, up: number) => [
      board.e + right[0] * along + board.facing[0] * 0.05,
      groundHeight + board.base + up,
      -(board.n + right[1] * along + board.facing[1] * 0.05),
    ];
    const mesh = new Mesh('name board', this.scene);
    const data = new VertexData();
    data.positions = [...corner(-board.width / 2, 0), ...corner(board.width / 2, 0), ...corner(board.width / 2, board.height), ...corner(-board.width / 2, board.height)];
    data.uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    data.normals = Array.from({ length: 4 }, () => [board.facing[0], 0, -board.facing[1]]).flat();
    data.indices = [0, 1, 2, 0, 2, 3];
    data.applyToMesh(mesh, false);
    const material = new PBRMaterial('name board', this.scene);
    material.albedoTexture = texture;
    material.emissiveTexture = texture;
    material.emissiveColor = Color3.White();
    material.emissiveIntensity = 0.6;
    material.metallic = 0;
    material.roughness = 0.4;
    material.backFaceCulling = false;
    material.zOffset = -2;
    mesh.material = material;
    mesh.isPickable = false;
    this.meshes.push(mesh);
    this.materials.push(material);
  }

  /**
   * Shadows as dark polygons just over the ground. They overlap where a building is made of
   * several solids; drawn with a strict depth test and depth writes, a pixel already darkened by
   * one polygon fails the test for the next (they lie in one plane), so it is darkened once.
   */
  private shadows(polygons: [number, number][][], ground: (e: number, n: number) => number): void {
    const positions: number[] = [];
    const indices: number[] = [];
    for (const poly of polygons) {
      if (poly.length < 3) continue;
      const base = positions.length / 3;
      for (const [e, n] of poly) positions.push(e, ground(e, n) + 0.1, -n);
      for (let i = 1; i < poly.length - 1; i++) indices.push(base, base + i, base + i + 1);
    }
    if (indices.length === 0) return;
    const mesh = new Mesh('building shadows', this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
    data.applyToMesh(mesh, false);
    const material = new PBRMaterial('building shadows', this.scene);
    material.unlit = true;
    material.albedoColor = Color3.Black();
    material.alpha = SHADOW_ALPHA;
    material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    material.backFaceCulling = false;
    material.forceDepthWrite = true;
    material.depthFunction = Constants.LESS;
    material.zOffset = -14;
    material.zOffsetUnits = -56;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.meshes.push(mesh);
    this.materials.push(material);
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
  }
}

function partMesh(scene: Scene, part: BuildingPart): Mesh {
  if (part.shape === 'box') return CreateBox('part', { width: part.width, height: part.height, depth: part.depth }, scene);
  if (part.shape === 'prism') {
    return CreateCylinder(
      'part',
      { height: part.height, diameterBottom: part.width, diameterTop: part.topWidth ?? part.width, tessellation: part.sides ?? 12 },
      scene,
    );
  }
  return archMesh(scene, part.width, part.depth, part.height);
}

/** A barrel vault: half an elliptic cylinder along local Z, its springing line at y = 0, with end walls. */
function archMesh(scene: Scene, width: number, length: number, rise: number): Mesh {
  const segments = 16;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI;
    const [x, y] = [(width / 2) * Math.cos(a), rise * Math.sin(a)];
    // The ellipse's outward normal.
    const nx = Math.cos(a) / (width / 2);
    const ny = Math.sin(a) / rise;
    const len = Math.hypot(nx, ny);
    for (const z of [-length / 2, length / 2]) {
      positions.push(x, y, z);
      normals.push(nx / len, ny / len, 0);
    }
  }
  for (let i = 0; i < segments; i++) {
    const k = i * 2;
    indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  // End walls: fans from the middle of the springing line.
  for (const [z, nz] of [[-length / 2, -1], [length / 2, 1]]) {
    const centre = positions.length / 3;
    positions.push(0, 0, z);
    normals.push(0, 0, nz);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI;
      positions.push((width / 2) * Math.cos(a), rise * Math.sin(a), z);
      normals.push(0, 0, nz);
    }
    for (let i = 0; i < segments; i++) indices.push(centre, centre + 1 + i, centre + 2 + i);
  }
  const mesh = new Mesh('arch', scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.uvs = new Array((positions.length / 3) * 2).fill(0);
  data.applyToMesh(mesh, false);
  return mesh;
}

/**
 * Texture coordinates from world positions: walls get (along the wall, height over the mesh's
 * lowest point), roofs (x, z), so façades keep the same scale on every building however big it
 * is, and a door's kick band sits at its foot.
 */
function worldUVs(mesh: Mesh, [tileU, tileV]: [number, number]): void {
  const p = mesh.getVerticesData(VertexBuffer.PositionKind);
  const n = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!p || !n) return;
  let bottom = Infinity;
  for (let i = 1; i < p.length; i += 3) bottom = Math.min(bottom, p[i]);
  const uvs = new Float32Array((p.length / 3) * 2);
  for (let i = 0; i < p.length / 3; i++) {
    const [x, y, z] = [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
    const [nx, ny, nz] = [n[3 * i], n[3 * i + 1], n[3 * i + 2]];
    if (Math.abs(ny) > 0.7) {
      uvs[2 * i] = x / tileU;
      uvs[2 * i + 1] = z / tileU;
    } else {
      const h = Math.hypot(nx, nz) || 1;
      uvs[2 * i] = (x * -nz + z * nx) / h / tileU;
      uvs[2 * i + 1] = (y - bottom) / tileV;
    }
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs, false, 2);
}

function canvasTexture(scene: Scene, name: string, width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): DynamicTexture {
  const texture = new DynamicTexture(name, { width, height }, scene, true);
  paint(texture.getContext() as CanvasRenderingContext2D);
  texture.update(true);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

/** Curtain wall, 6 m × 8 m: panes 1.5 m wide between mullions, a spandrel band at each floor. */
function glassTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, 'glass', 256, 256, (ctx) => {
    const random = seededRandom(404);
    // Panes: slightly different tints (and a few with blinds drawn).
    for (let col = 0; col < 4; col++)
      for (let floor = 0; floor < 2; floor++) {
        const v = 120 + Math.floor(random() * 30);
        ctx.fillStyle = random() < 0.15 ? `rgb(${v + 50},${v + 52},${v + 50})` : `rgb(${v - 30},${v},${v + 20})`;
        ctx.fillRect(col * 64, floor * 128, 64, 128);
      }
    ctx.fillStyle = '#3c4349';
    for (const y of [0, 128]) ctx.fillRect(0, y, 256, 14); // spandrels
    ctx.fillStyle = '#d7dadc';
    for (let col = 0; col <= 4; col++) ctx.fillRect(col * 64 - 2, 0, 4, 256); // mullions
    for (const y of [14, 142, 76, 204]) ctx.fillRect(0, y - 1, 256, 2); // transoms
  });
}

/** Light architectural panels 3 m × 1.5 m with dark joints. */
function claddingTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, 'cladding', 256, 256, (ctx) => {
    const random = seededRandom(77);
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 4; j++) {
        const v = 200 + Math.floor(random() * 18);
        ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
        ctx.fillRect(i * 128, j * 64, 128, 64);
      }
    ctx.fillStyle = 'rgba(50,50,50,0.7)';
    for (let i = 0; i <= 2; i++) ctx.fillRect(i * 128 - 1, 0, 2, 256);
    for (let j = 0; j <= 4; j++) ctx.fillRect(0, j * 64 - 1, 256, 2);
  });
}

/** Trapezoidal ribbed steel sheet: a rib every 25 cm, lit on one side. */
function ribTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, 'hangar wall', 256, 64, (ctx) => {
    for (let x = 0; x < 256; x += 16) {
      ctx.fillStyle = '#b6c0c7';
      ctx.fillRect(x, 0, 16, 64);
      ctx.fillStyle = '#d4dbe0';
      ctx.fillRect(x + 2, 0, 4, 64);
      ctx.fillStyle = '#8c969d';
      ctx.fillRect(x + 10, 0, 3, 64);
    }
  });
}

/** Sliding hangar doors: four leaves with horizontal panels and a black-and-yellow kick band. */
function doorTexture(scene: Scene): DynamicTexture {
  return canvasTexture(scene, 'hangar door', 256, 256, (ctx) => {
    ctx.fillStyle = '#8e9aa3';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(40,46,50,0.55)';
    for (let y = 0; y < 256; y += 36) ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = '#2d3135';
    ctx.fillRect(0, 0, 3, 256);
    ctx.fillRect(126, 0, 4, 256);
    // Kick band at the bottom (the canvas's bottom rows are v = 0, at the door's foot).
    for (let x = -32; x < 256; x += 32) {
      ctx.fillStyle = '#f2c200';
      ctx.beginPath();
      ctx.moveTo(x, 256);
      ctx.lineTo(x + 16, 256);
      ctx.lineTo(x + 32, 238);
      ctx.lineTo(x + 16, 238);
      ctx.fill();
    }
  });
}
