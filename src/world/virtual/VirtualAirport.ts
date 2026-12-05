import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { buildAirportBuildings } from '../island/airportBuildings';
import { buildAirportGeometry, grassRunwayMarkers, SURFACE_LAYERS, type AirportGeometry, type SurfaceLayer } from '../island/airportGeometry';
import { gridToMap, type AirportFile } from '../island/airportLayout';
import { buildAirportLighting } from '../island/airportLights';
import { buildAirportSigns } from '../island/airportSigns';
import type { IslandTerrain } from '../island/IslandTerrain';
import { asphaltTexture, concreteTexture, grassTexture, rubberTexture } from './terrainTextures';
import { VirtualAirportBuildings } from './VirtualAirportBuildings';
import { VirtualAirportFixtures } from './VirtualAirportFixtures';
import { VirtualAirportLights } from './VirtualAirportLights';

interface LayerLook {
  /** The surface's average colour as seen (sRGB), texture included. */
  color: string;
  roughness: number;
  /** Height over the terrain, m: a few centimeters, invisible to the wheels. */
  lift: number;
  /** Meters per texture repeat for map-projected textures (none for the rubber's own UVs). */
  tile?: number;
  texture?: 'asphalt' | 'concrete' | 'rubber' | 'grass';
}

/**
 * The textures' own average brightness in linear terms: the asphalt grain is painted mid-grey
 * (so the layer's colour sets its tone), the concrete and rubber in their own colours.
 */
// The mown grass is the terrain's own grass texture, brighter and tiled finer.
const TEXTURE_MEAN = { asphalt: 0.216, concrete: 1, rubber: 1, grass: 0.7 };

/** Bottom to top; the paint is a little smoother than the pavement it is on. */
const LOOKS: Record<SurfaceLayer, LayerLook> = {
  grass: { color: '#f4ffe6', roughness: 0.95, lift: 0.02, tile: 6, texture: 'grass' },
  shoulder: { color: '#67655f', roughness: 0.92, lift: 0.02, tile: 3, texture: 'asphalt' },
  taxiway: { color: '#4f4f4e', roughness: 0.88, lift: 0.03, tile: 3, texture: 'asphalt' },
  apron: { color: '#d4d2cb', roughness: 0.85, lift: 0.04, tile: 20, texture: 'concrete' },
  runway: { color: '#45464a', roughness: 0.86, lift: 0.05, tile: 3, texture: 'asphalt' },
  rubber: { color: '#ffffff', roughness: 0.75, lift: 0.06, texture: 'rubber' },
  white: { color: '#d9d9d4', roughness: 0.62, lift: 0.07 },
  yellow: { color: '#d6a019', roughness: 0.62, lift: 0.07 },
};

/**
 * An airport in the Babylon.js scene: its paved surfaces and markings (one mesh and one PBR
 * material per layer, at most eight draw calls), its lights (one point mesh), its signs, PAPI boxes and
 * wind cones, and its buildings, on the island's terrain.
 *
 * The layers are only centimeters apart, too close for the depth buffer kilometers away, so each
 * one is also drawn with a growing polygon offset: the paint always wins over the asphalt, the
 * runway over the taxiway joining it, the apron's concrete over a taxiway's end.
 */
export class VirtualAirport {
  /** The ground surfaces (they receive the aircraft's shadow). */
  readonly meshes: Mesh[] = [];
  /** Its surfaces as triangles (for the physics: where the ground is paved). */
  readonly geometry: AirportGeometry;
  private readonly textures: Texture[] = [];
  private readonly materials: PBRMaterial[] = [];
  private readonly lights: VirtualAirportLights;
  private readonly fixtures: VirtualAirportFixtures;
  private readonly buildings: VirtualAirportBuildings;
  private readonly start = performance.now();

  /** `toSun`: the sun's direction (scene axes), for the buildings' shadows on the ground. */
  constructor(scene: Scene, file: AirportFile, terrain: IslandTerrain, toSun: { x: number; y: number; z: number }) {
    const geometry = buildAirportGeometry(file);
    this.geometry = geometry;
    const textures = {
      asphalt: asphaltTexture(scene),
      concrete: concreteTexture(scene),
      rubber: rubberTexture(scene),
      grass: grassTexture(scene),
    };
    this.textures.push(...Object.values(textures));

    SURFACE_LAYERS.forEach((layer, index) => {
      const look = LOOKS[layer];
      const g = geometry[layer];
      const count = g.positions.length / 2;
      if (count === 0) return;
      const positions = new Float32Array(count * 3);
      const normals = new Float32Array(count * 3);
      const uvs = new Float32Array(count * 2);
      const indices = new Uint32Array(count);
      for (let i = 0; i < count; i++) {
        const e = g.positions[2 * i];
        const n = g.positions[2 * i + 1];
        // Scene axes: x east, y up, z south.
        positions[3 * i] = e;
        positions[3 * i + 1] = Math.max(terrain.heightAt(e, n), 0) + look.lift;
        positions[3 * i + 2] = -n;
        normals[3 * i + 1] = 1;
        uvs[2 * i] = look.tile ? e / look.tile : g.uvs[2 * i];
        uvs[2 * i + 1] = look.tile ? n / look.tile : g.uvs[2 * i + 1];
        indices[i] = i;
      }
      const mesh = new Mesh(`${file.icao} ${layer}`, scene);
      const data = new VertexData();
      data.positions = positions;
      data.normals = normals;
      data.uvs = uvs;
      data.indices = indices;
      data.applyToMesh(mesh, false);
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.freezeWorldMatrix();

      const material = new PBRMaterial(`${file.icao} ${layer}`, scene);
      // Colours are sRGB; the PBR maths (and the textures, once decoded) are linear.
      const mean = look.texture ? TEXTURE_MEAN[look.texture] : 1;
      material.albedoColor = Color3.FromHexString(look.color).toLinearSpace().scale(1 / mean);
      material.metallic = 0;
      material.roughness = look.roughness;
      // Triangles come in either winding; the ground is only ever seen from above anyway.
      material.backFaceCulling = false;
      material.zOffset = -(index + 1);
      material.zOffsetUnits = -4 * (index + 1);
      if (look.texture) material.albedoTexture = textures[look.texture];
      if (look.texture === 'rubber') {
        material.useAlphaFromAlbedoTexture = true;
        material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      }
      mesh.material = material;
      this.meshes.push(mesh);
      this.materials.push(material);
    });

    const lighting = buildAirportLighting(file);
    this.lights = new VirtualAirportLights(scene, lighting.lights, terrain);
    const windsocks = file.windsocks.map((p) => gridToMap(file, p));
    this.fixtures = new VirtualAirportFixtures(scene, buildAirportSigns(file), lighting.papi, windsocks, terrain, grassRunwayMarkers(file));
    this.buildings = new VirtualAirportBuildings(scene, buildAirportBuildings(file), terrain, toSun);
  }

  /** Once per frame: the lights' shader inputs and the wind cones' sway. */
  update(camera: Camera): void {
    this.lights.update(camera);
    this.fixtures.update((performance.now() - this.start) / 1000);
  }

  dispose(): void {
    this.lights.dispose();
    this.fixtures.dispose();
    this.buildings.dispose();
    for (const mesh of this.meshes) mesh.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
  }
}
