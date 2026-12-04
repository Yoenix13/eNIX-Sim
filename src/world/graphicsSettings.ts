/**
 * What the player chooses in the Graphics panel, and what each choice means for the renderer.
 * Pure data and functions (no Cesium), so it can be unit tested.
 */

/**
 * - `photoreal`: Google Photorealistic 3D Tiles, the real city in 3D (buildings, trees, the
 *   port, the airport) from aerial photos. Closest to Microsoft Flight Simulator.
 * - `terrain`: Cesium World Terrain with satellite imagery, plus Cesium OSM Buildings
 *   (every building in OpenStreetMap, in 3D, as plain shapes). Lighter on the GPU.
 */
export type SceneryMode = 'photoreal' | 'terrain';
export type GraphicsQuality = 'low' | 'high' | 'ultra';

export interface GraphicsSettings {
  scenery: SceneryMode;
  quality: GraphicsQuality;
}

export const SCENERY_MODES: readonly SceneryMode[] = ['photoreal', 'terrain'];
export const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ['low', 'high', 'ultra'];
export const DEFAULT_GRAPHICS: GraphicsSettings = { scenery: 'photoreal', quality: 'high' };

/** How the renderer is set up for a quality level. */
export interface RenderSettings {
  /** Pixels rendered per CSS pixel. Above 1 is sharper on high-density (Retina) screens. */
  resolutionScale: number;
  /** Multisample anti-aliasing (smooth edges). 1 = off. */
  msaaSamples: number;
  /** Terrain detail: how many pixels of error a terrain tile may show. Lower = sharper, slower. */
  terrainError: number;
  /** The same for 3D tiles (the photorealistic city and the buildings). Cesium's default is 16. */
  tilesError: number;
  /** Sun shadows: the aircraft on the ground and, from High up, buildings on each other. */
  shadows: boolean;
  /** Shadow map size in pixels. Bigger = crisper shadow edges. */
  shadowMapSize: number;
  /** Soft (filtered) shadow edges. */
  softShadows: boolean;
  /** Smoothing pass over the whole picture (cheap; complements MSAA). */
  fxaa: boolean;
}

export function renderSettings(quality: GraphicsQuality, devicePixelRatio = 1): RenderSettings {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  switch (quality) {
    case 'low':
      return { resolutionScale: 1, msaaSamples: 1, terrainError: 4, tilesError: 24, shadows: false, shadowMapSize: 1024, softShadows: false, fxaa: true };
    case 'high':
      return { resolutionScale: 1, msaaSamples: 4, terrainError: 1.5, tilesError: 8, shadows: true, shadowMapSize: 2048, softShadows: true, fxaa: true };
    case 'ultra':
      // Full screen resolution, capped at 2× so 4K laptops stay playable.
      return { resolutionScale: Math.min(dpr, 2), msaaSamples: 4, terrainError: 1, tilesError: 4, shadows: true, shadowMapSize: 4096, softShadows: true, fxaa: true };
  }
}

const STORAGE_KEY = 'enix-sim.graphics';

/** Reads saved settings, ignoring anything missing or invalid. */
export function parseGraphicsSettings(raw: string | null): GraphicsSettings {
  if (!raw) return { ...DEFAULT_GRAPHICS };
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return { ...DEFAULT_GRAPHICS };
    const { scenery, quality } = data as Record<string, unknown>;
    return {
      scenery: SCENERY_MODES.includes(scenery as SceneryMode) ? (scenery as SceneryMode) : DEFAULT_GRAPHICS.scenery,
      quality: GRAPHICS_QUALITIES.includes(quality as GraphicsQuality) ? (quality as GraphicsQuality) : DEFAULT_GRAPHICS.quality,
    };
  } catch {
    return { ...DEFAULT_GRAPHICS };
  }
}

export function loadGraphicsSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): GraphicsSettings {
  try {
    return parseGraphicsSettings(storage?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return { ...DEFAULT_GRAPHICS }; // storage blocked (private mode, iframe)
  }
}

export function saveGraphicsSettings(settings: GraphicsSettings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Not saved; the choice still applies until the page is closed.
  }
}
