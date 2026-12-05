import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { RunwayMarker } from '../island/airportGeometry';
import type { PapiUnit } from '../island/airportLights';
import type { AirportSign, SignPanel } from '../island/airportSigns';
import type { IslandTerrain } from '../island/IslandTerrain';
import { windsockAxis } from '../island/windsock';

/** Sign face height and the height of its bottom edge above the ground, m. */
const FACE_HEIGHT = 0.9;
const FACE_BOTTOM = 0.45;
const SIGN_DEPTH = 0.3;
/** Width of a panel: per character, plus margins, m. */
const CHAR_WIDTH = 0.42;
const PANEL_MARGIN = 0.5;
/** Atlas resolution, pixels per meter of sign face. */
const ATLAS_PPM = 140;
const ATLAS_WIDTH = 2048;
const POLE_HEIGHT = 6;
const SOCK_LENGTH = 3.6;

const SIGN_STYLE: Record<SignPanel['kind'], { background: string; text: string; border?: string }> = {
  mandatory: { background: '#c4122f', text: '#ffffff' },
  location: { background: '#111111', text: '#f5c400', border: '#f5c400' },
  direction: { background: '#f5c400', text: '#111111' },
};

export interface WindsockSite {
  e: number;
  n: number;
}

/**
 * The airport's furniture: taxiway signs (one texture atlas for every face, one mesh), the PAPI
 * boxes, and wind cones on their poles. Signs and boxes are merged into a few meshes, so the
 * whole set costs a handful of draw calls.
 */
export class VirtualAirportFixtures {
  private readonly meshes: Mesh[] = [];
  private readonly materials: PBRMaterial[] = [];
  private readonly textures: Texture[] = [];
  private readonly socks: { node: TransformNode; phase: number }[] = [];
  private wind = { fromDeg: 0, speedKt: 0 };

  constructor(
    private readonly scene: Scene,
    signs: AirportSign[],
    papi: PapiUnit[],
    windsocks: WindsockSite[],
    terrain: IslandTerrain,
    markers: RunwayMarker[] = [],
  ) {
    const body = new PBRMaterial('fixture body', scene);
    body.albedoColor = Color3.FromHexString('#4a4d50').toLinearSpace();
    body.metallic = 0.2;
    body.roughness = 0.6;
    this.materials.push(body);

    const parts: Mesh[] = [];
    const ground = (e: number, n: number) => Math.max(terrain.heightAt(e, n), 0);
    // Rotation about the vertical that turns a part's local +Z to face map direction (e, n).
    const yaw = (f: [number, number]) => Math.atan2(f[0], -f[1]);

    // ---- Signs: a dark body on two legs, the faces in one atlas-textured mesh ----
    const faces = this.signFaces(signs, ground);
    if (faces) this.meshes.push(faces);
    for (const sign of signs) {
      const width = signWidth(sign);
      const y = ground(sign.e, sign.n);
      const box = CreateBox('sign', { width: width + 0.08, height: FACE_HEIGHT + 0.08, depth: SIGN_DEPTH }, scene);
      box.position.set(sign.e, y + FACE_BOTTOM + FACE_HEIGHT / 2, -sign.n);
      box.rotation.y = yaw(sign.facing);
      parts.push(box);
      for (const side of [-1, 1]) {
        const leg = CreateBox('leg', { width: 0.08, height: FACE_BOTTOM, depth: 0.08 }, scene);
        const right = rightOf(sign.facing);
        const offset = side * (width / 2 - 0.3);
        leg.position.set(sign.e + right[0] * offset, y + FACE_BOTTOM / 2, -(sign.n + right[1] * offset));
        parts.push(leg);
      }
    }

    // ---- PAPI units: a box with the lamp window facing the approach, on short legs ----
    for (const unit of papi) {
      const y = ground(unit.e, unit.n);
      const box = CreateBox('papi', { width: 1.3, height: 0.6, depth: 0.9 }, scene);
      // The lamps (the light points) sit at 0.75 m, in front of the box.
      box.position.set(unit.e - unit.facing[0] * 0.5, y + 0.75, -(unit.n - unit.facing[1] * 0.5));
      box.rotation.y = yaw(unit.facing);
      parts.push(box);
      const stand = CreateBox('papi stand', { width: 1.0, height: 0.45, depth: 0.15 }, scene);
      stand.position.set(box.position.x, y + 0.225, box.position.z);
      stand.rotation.y = box.rotation.y;
      parts.push(stand);
    }

    // ---- Wind cones: a pole, and the striped sock hanging from a pivot at its top ----
    const stripes = stripeTexture(scene);
    this.textures.push(stripes);
    const sockMaterial = new PBRMaterial('windsock', scene);
    sockMaterial.albedoTexture = stripes;
    sockMaterial.metallic = 0;
    sockMaterial.roughness = 0.9;
    sockMaterial.backFaceCulling = false; // an open cone: its inside shows at the mouth
    this.materials.push(sockMaterial);
    windsocks.forEach((site, i) => {
      const y = ground(site.e, site.n);
      const pole = CreateCylinder('windsock pole', { height: POLE_HEIGHT, diameterTop: 0.08, diameterBottom: 0.16, tessellation: 10 }, scene);
      pole.position.set(site.e, y + POLE_HEIGHT / 2, -site.n);
      parts.push(pole);
      const pivot = new TransformNode('windsock pivot', scene);
      pivot.position.set(site.e, y + POLE_HEIGHT - 0.1, -site.n);
      pivot.rotationQuaternion = new Quaternion();
      const sock = CreateCylinder(
        'windsock',
        { height: SOCK_LENGTH, diameterTop: 0.3, diameterBottom: 0.9, tessellation: 20, cap: Mesh.NO_CAP },
        scene,
      );
      // Its mouth (the wide end) at the pivot, its length along the pivot's +Y.
      sock.bakeTransformIntoVertices(Matrix.Translation(0, SOCK_LENGTH / 2, 0));
      sock.parent = pivot;
      sock.material = sockMaterial;
      sock.isPickable = false;
      sock.receiveShadows = true;
      this.meshes.push(sock);
      this.socks.push({ node: pivot, phase: i * 1.7 });
    });

    // ---- Grass runway markers: low white boards, one mesh ----
    if (markers.length > 0) {
      const boards = markers.map((m) => {
        const board = CreateBox('marker', { width: m.width, height: m.height, depth: m.length }, scene);
        board.position.set(m.e, ground(m.e, m.n) + m.height / 2, -m.n);
        board.rotation.y = yaw(m.along);
        return board;
      });
      const mesh = Mesh.MergeMeshes(boards, true, true);
      if (mesh) {
        const white = new PBRMaterial('runway markers', scene);
        white.albedoColor = Color3.FromHexString('#e8e8e2').toLinearSpace();
        white.metallic = 0;
        white.roughness = 0.7;
        this.materials.push(white);
        mesh.name = 'runway markers';
        mesh.material = white;
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        mesh.freezeWorldMatrix();
        this.meshes.push(mesh);
      }
    }

    const merged = Mesh.MergeMeshes(parts, true, true);
    if (merged) {
      merged.name = 'airport fixtures';
      merged.material = body;
      merged.isPickable = false;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      this.meshes.push(merged);
    }
    this.update(0);
  }

  /** For the weather (B1): where the wind comes from (true) and its speed. */
  setWind(fromDeg: number, speedKt: number): void {
    this.wind = { fromDeg, speedKt };
  }

  /** Once per frame: the socks sway a little around the way the wind holds them. */
  update(time: number): void {
    const up = Vector3.Up();
    const axis = new Vector3();
    for (const sock of this.socks) {
      const sway = Math.sin(time * 0.9 + sock.phase) * 6 + Math.sin(time * 2.3 + sock.phase * 2) * 2;
      const [e, n, u] = windsockAxis(this.wind.fromDeg + sway, this.wind.speedKt + 0.6 * Math.sin(time * 0.5 + sock.phase));
      axis.set(e, u, -n);
      Quaternion.FromUnitVectorsToRef(up, axis.normalize(), sock.node.rotationQuaternion!);
    }
  }

  /** Every sign face as quads in one mesh, textured from one atlas canvas. */
  private signFaces(signs: AirportSign[], ground: (e: number, n: number) => number): Mesh | null {
    const panels = signs.flatMap((sign) => sign.panels.map((panel) => ({ sign, panel, width: panelWidth(panel) })));
    if (panels.length === 0) return null;
    // Lay the panels out in rows on the atlas.
    const slotHeight = Math.round(FACE_HEIGHT * ATLAS_PPM);
    let x = 0;
    let row = 0;
    const slots = panels.map((p) => {
      const w = Math.round(p.width * ATLAS_PPM);
      if (x + w > ATLAS_WIDTH) {
        x = 0;
        row++;
      }
      const slot = { x, y: row * slotHeight, w };
      x += w;
      return slot;
    });
    const height = 2 ** Math.ceil(Math.log2((row + 1) * slotHeight));
    const atlas = new DynamicTexture('sign atlas', { width: ATLAS_WIDTH, height }, this.scene, true);
    const ctx = atlas.getContext() as CanvasRenderingContext2D;
    panels.forEach(({ panel }, i) => paintPanel(ctx, slots[i].x, slots[i].y, slots[i].w, slotHeight, panel));
    atlas.update(true);
    atlas.anisotropicFilteringLevel = 8;
    this.textures.push(atlas);

    const positions: number[] = [];
    const uvs: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    // Panels of a sign follow one another from the left as read.
    const startOf = new Map<AirportSign, number>();
    panels.forEach(({ sign, width }, i) => {
      const from = startOf.get(sign) ?? -signWidth(sign) / 2;
      startOf.set(sign, from + width);
      const right = rightOf(sign.facing);
      const front = SIGN_DEPTH / 2 + 0.005;
      const y0 = ground(sign.e, sign.n) + FACE_BOTTOM;
      const corner = (along: number, up: number) => [
        sign.e + right[0] * along + sign.facing[0] * front,
        y0 + up,
        -(sign.n + right[1] * along + sign.facing[1] * front),
      ];
      const base = positions.length / 3;
      positions.push(...corner(from, 0), ...corner(from + width, 0), ...corner(from + width, FACE_HEIGHT), ...corner(from, FACE_HEIGHT));
      const s = slots[i];
      // The atlas is uploaded upside down (v = 0 at the canvas's bottom row).
      const [u0, u1] = [s.x / ATLAS_WIDTH, (s.x + s.w) / ATLAS_WIDTH];
      const [v0, v1] = [1 - (s.y + slotHeight) / height, 1 - s.y / height];
      uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
      for (let k = 0; k < 4; k++) normals.push(sign.facing[0], 0, -sign.facing[1]);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const mesh = new Mesh('sign faces', this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.uvs = uvs;
    data.normals = normals;
    data.indices = indices;
    data.applyToMesh(mesh, false);
    const material = new PBRMaterial('sign faces', this.scene);
    material.albedoTexture = atlas;
    // Signs are lit from inside: readable in the shade and, later, at night.
    material.emissiveTexture = atlas;
    material.emissiveIntensity = 0.55;
    material.emissiveColor = Color3.White();
    material.metallic = 0;
    material.roughness = 0.5;
    material.backFaceCulling = false;
    material.zOffset = -2;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.materials.push(material);
    return mesh;
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.dispose();
    for (const sock of this.socks) sock.node.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
  }
}

/** The reader's right, for a face looking towards map direction `facing`. */
function rightOf(facing: [number, number]): [number, number] {
  // The reader looks along -facing; their right is that turned 90° clockwise.
  return [-facing[1], facing[0]];
}

function panelWidth(panel: SignPanel): number {
  return [...panel.text].length * CHAR_WIDTH + PANEL_MARGIN;
}

function signWidth(sign: AirportSign): number {
  return sign.panels.reduce((sum, p) => sum + panelWidth(p), 0);
}

function paintPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, panel: SignPanel): void {
  const style = SIGN_STYLE[panel.kind];
  ctx.fillStyle = style.background;
  ctx.fillRect(x, y, w, h);
  if (style.border) {
    ctx.strokeStyle = style.border;
    ctx.lineWidth = h * 0.05;
    ctx.strokeRect(x + h * 0.12, y + h * 0.12, w - h * 0.24, h * 0.76);
  }
  ctx.fillStyle = style.text;
  ctx.font = `bold ${Math.round(h * 0.6)}px "Arial Narrow", Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(panel.text, x + w / 2, y + h * 0.54, w - h * 0.3);
}

/** Five bands from the mouth: orange, white, orange, white, orange. */
function stripeTexture(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture('windsock stripes', { width: 4, height: 160 }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ff5200' : '#f4f1ea';
    // v = 0 (the mouth, cylinder bottom) is the canvas's bottom row.
    ctx.fillRect(0, 160 - (i + 1) * 32, 4, 32);
  }
  texture.update(true);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}
