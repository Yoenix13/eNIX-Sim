/**
 * What the player chooses in the Graphics panel, and what each choice means for the renderer.
 * Pure data and functions (no Cesium), so it can be unit tested.
 */

/**
 * Which world the aircraft flies in.
 * - `virtual` (default): our own world drawn with Babylon.js, shipped with the app. Fully offline.
 *   For now a flat placeholder ground with the start runway; the island and its airports follow.
 * - `real`: the real Earth, streamed by CesiumJS (terrain, satellite imagery, 3D city).
 */
export type WorldKind = 'virtual' | 'real';

/**
 * Real world only:
 * - `terrain` ("3D city"): Cesium World Terrain with satellite imagery, plus every building in
 *   OpenStreetMap in 3D with generated facades (windows, floors, roofs), like Microsoft Flight
 *   Simulator's autogen. Works everywhere, including all of Morocco.
 * - `photoreal`: Google Photorealistic 3D Tiles, photo-scanned 3D cities. Only where Google has
 *   scanned (big cities in North America, Europe, Asia…); none in Morocco yet.
 */
export type SceneryMode = 'photoreal' | 'terrain';
export type GraphicsQuality = 'low' | 'high' | 'ultra';

export interface GraphicsSettings {
  world: WorldKind;
  /** Real world only; kept while flying the virtual world so switching back restores it. */
  scenery: SceneryMode;
  quality: GraphicsQuality;
}

export const WORLD_KINDS: readonly WorldKind[] = ['virtual', 'real'];
export const SCENERY_MODES: readonly SceneryMode[] = ['terrain', 'photoreal'];
export const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ['low', 'high', 'ultra'];
export const DEFAULT_GRAPHICS: GraphicsSettings = { world: 'virtual', scenery: 'terrain', quality: 'high' };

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
  /** Generated facades (windows, floors) on the 3D buildings. Off on Low: plain walls. */
  autogen: boolean;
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
      return { resolutionScale: 1, msaaSamples: 1, terrainError: 4, tilesError: 24, shadows: false, autogen: false, shadowMapSize: 1024, softShadows: false, fxaa: true };
    case 'high':
      return { resolutionScale: 1, msaaSamples: 4, terrainError: 1.5, tilesError: 8, shadows: true, autogen: true, shadowMapSize: 2048, softShadows: true, fxaa: true };
    case 'ultra':
      // Full screen resolution, capped at 2× so 4K laptops stay playable.
      return { resolutionScale: Math.min(dpr, 2), msaaSamples: 4, terrainError: 1, tilesError: 4, shadows: true, autogen: true, shadowMapSize: 4096, softShadows: true, fxaa: true };
  }
}

// v2: the default scenery changed to the autogen 3D city (Google has no 3D tiles in Morocco).
// `world` was added later without a new key on purpose: a v2 entry without it is still valid
// and simply gets the default world (Virtual), so the player's scenery and quality are kept.
const STORAGE_KEY = 'enix-sim.graphics.v2';

/** Reads saved settings, ignoring anything missing or invalid. */
export function parseGraphicsSettings(raw: string | null): GraphicsSettings {
  if (!raw) return { ...DEFAULT_GRAPHICS };
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return { ...DEFAULT_GRAPHICS };
    const { world, scenery, quality } = data as Record<string, unknown>;
    return {
      world: WORLD_KINDS.includes(world as WorldKind) ? (world as WorldKind) : DEFAULT_GRAPHICS.world,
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
