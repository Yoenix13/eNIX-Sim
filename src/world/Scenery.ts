import {
  Cartographic,
  Cesium3DTileset,
  Color,
  createGooglePhotorealistic3DTileset,
  createOsmBuildingsAsync,
  DynamicAtmosphereLightingType,
  ShadowMode,
  type Viewer,
} from 'cesium';
import { AutogenFacades } from './autogen';
import { renderSettings, type GraphicsQuality, type SceneryMode } from './graphicsSettings';
import { sampleGroundHeights } from './terrain';

/** What is actually on screen: the chosen scenery, or the plain globe when there is no ion token. */
export type ActiveScenery = SceneryMode | 'flat';

export interface SceneryResult {
  active: ActiveScenery;
  /** Set when the chosen scenery could not load and another one took over. */
  error: string | null;
}

/**
 * The world the aircraft flies over, and how it is drawn.
 *
 * Two kinds of scenery, both streamed from Cesium ion with the user's token:
 *
 * - photoreal: Google Photorealistic 3D Tiles. Casablanca, the airport and the coast as a real
 *   3D model built from aerial photos. The tiles include the ground itself, so Cesium's own
 *   globe is hidden while they are shown.
 * - terrain: Cesium World Terrain (real elevation, ocean with waves) with satellite imagery,
 *   plus Cesium OSM Buildings dressed with generated facades (see autogen.ts).
 *
 * It also answers "how high is the ground here?" for the physics, from whatever is drawn, so
 * the wheels touch the same surface the player sees (the runway in the photo mesh, a rooftop
 * if you fly low over the city).
 */
export class Scenery {
  private tileset: Cesium3DTileset | null = null;
  private readonly autogen = new AutogenFacades();
  private activeMode: ActiveScenery = 'flat';
  private quality: GraphicsQuality = 'high';
  /** Bumped on every switch, so a slow load that was overtaken does not get added. */
  private generation = 0;

  constructor(
    private readonly viewer: Viewer,
    private readonly hasIon: boolean,
  ) {
    const { scene } = viewer;
    // Sky and haze lit by the real sun position, so the horizon looks right.
    scene.atmosphere.dynamicLighting = DynamicAtmosphereLightingType.SUNLIGHT;
    // Ground and buildings receive the aircraft's shadow; the shadow fades out with distance.
    viewer.terrainShadows = ShadowMode.RECEIVE_ONLY;
    viewer.shadowMap.darkness = 0.45;
    viewer.shadowMap.maximumDistance = 1500;
  }

  get active(): ActiveScenery {
    return this.activeMode;
  }

  /** Switches the scenery. Falls back to terrain + buildings if the photorealistic city fails. */
  async setMode(mode: SceneryMode): Promise<SceneryResult> {
    if (!this.hasIon) return { active: 'flat', error: null };
    const generation = ++this.generation;
    if (mode === 'photoreal') {
      try {
        const tiles = await createGooglePhotorealistic3DTileset(
          // eNIX Sim uses no geocoder at all, which respects Google's "Google geocoder only" rule.
          { onlyUsingWithGoogleGeocoder: true },
          { enableCollision: true, showCreditsOnScreen: true },
        );
        if (!this.install(tiles, generation)) return { active: this.activeMode, error: null };
        this.viewer.scene.globe.show = false; // the tiles have their own ground
        this.activeMode = 'photoreal';
        this.applyQuality(this.quality);
        return { active: 'photoreal', error: null };
      } catch (err) {
        if (generation !== this.generation) return { active: this.activeMode, error: null };
        const result = await this.setMode('terrain');
        return { ...result, error: describeTilesError(err) };
      }
    }

    this.viewer.scene.globe.show = true;
    this.removeTileset();
    this.activeMode = 'terrain';
    this.applyQuality(this.quality);
    try {
      const buildings = await createOsmBuildingsAsync({ defaultColor: Color.fromCssColorString('#e8e2d6') });
      buildings.enableCollision = true; // so groundHeight sees rooftops
      this.install(buildings, generation);
      this.applyQuality(this.quality);
    } catch {
      // Terrain and imagery alone are still a good world; buildings are a bonus.
    }
    return { active: 'terrain', error: null };
  }

  /** Applies a quality preset to the renderer and the current tiles. Cheap; can be called any time. */
  applyQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const r = renderSettings(quality, window.devicePixelRatio);
    const { viewer } = this;
    const { scene } = viewer;
    viewer.resolutionScale = r.resolutionScale;
    scene.msaaSamples = r.msaaSamples;
    scene.postProcessStages.fxaa.enabled = r.fxaa;
    scene.globe.maximumScreenSpaceError = r.terrainError;
    viewer.shadows = r.shadows;
    viewer.shadowMap.size = r.shadowMapSize;
    viewer.shadowMap.softShadows = r.softShadows;
    if (this.tileset) {
      this.tileset.maximumScreenSpaceError = r.tilesError;
      // The photo mesh already has the real shadows baked in: let it only receive the aircraft's.
      // Extruded buildings cast their own, from High up.
      this.tileset.shadows = !r.shadows
        ? ShadowMode.DISABLED
        : this.activeMode === 'photoreal'
          ? ShadowMode.RECEIVE_ONLY
          : ShadowMode.ENABLED;
      if (this.activeMode === 'terrain') this.tileset.customShader = r.autogen ? this.autogen.shader : undefined;
    }
  }

  /** Once per frame, after the camera has moved: keeps the facade pattern fixed to the buildings. */
  update(): void {
    if (this.activeMode === 'terrain' && this.tileset?.customShader) this.autogen.update(this.viewer.camera);
  }

  /**
   * Height of the drawn surface (meters above the ellipsoid) under a point, from the tiles
   * already loaded. Cheap enough for once a frame. Undefined when nothing is loaded there yet.
   */
  groundHeight(point: Cartographic): number | undefined {
    const { scene } = this.viewer;
    const fromTiles = this.tileset?.show ? this.tileset.getHeight(point, scene) : undefined;
    if (this.activeMode === 'photoreal') return fromTiles;
    const fromGlobe = scene.globe.show ? scene.globe.getHeight(point) : undefined;
    if (fromTiles === undefined) return fromGlobe;
    return fromGlobe === undefined ? fromTiles : Math.max(fromTiles, fromGlobe);
  }

  /**
   * Ground heights at a few points (the spawn point, the tower), at full detail. Loads the
   * tiles it needs, so it can take a moment. Falls back to the terrain model.
   */
  async sampleHeights(points: Cartographic[]): Promise<number[]> {
    const { scene } = this.viewer;
    const fromTerrain = () => sampleGroundHeights(this.viewer.terrainProvider, points);
    if (this.activeMode !== 'photoreal' || !scene.sampleHeightSupported) return fromTerrain();
    try {
      const sampled = await scene.sampleHeightMostDetailed(points.map((p) => Cartographic.clone(p)));
      const terrain = await fromTerrain();
      return sampled.map((p, i) => (p && Number.isFinite(p.height) ? p.height : terrain[i]));
    } catch {
      return fromTerrain();
    }
  }

  private install(tileset: Cesium3DTileset, generation: number): boolean {
    if (generation !== this.generation || this.viewer.isDestroyed()) {
      tileset.destroy();
      return false;
    }
    this.removeTileset();
    this.tileset = this.viewer.scene.primitives.add(tileset);
    return true;
  }

  private removeTileset(): void {
    if (this.tileset && !this.viewer.isDestroyed()) this.viewer.scene.primitives.remove(this.tileset); // also destroys it
    this.tileset = null;
  }
}

function describeTilesError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (/401|403|404|asset/i.test(text)) {
    return 'Photorealistic 3D Tiles are not on your Cesium ion account. Add "Google Photorealistic 3D Tiles" from the ion Asset Depot (see README).';
  }
  return `Photorealistic 3D Tiles could not load (${text}).`;
}
