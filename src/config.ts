/**
 * App-wide settings in one place.
 *
 * The Cesium ion token is read from the build environment (`VITE_CESIUM_ION_TOKEN` in
 * `.env.local`). It is never written into the source code.
 */
export const CESIUM_ION_TOKEN: string = (import.meta.env.VITE_CESIUM_ION_TOKEN ?? '').trim();

/** The aircraft's 3D model. Replace the file (same name) to use a real model. */
export const AIRCRAFT_MODEL_URL = '/models/c172.glb';

/** Physics runs in fixed steps of this many seconds, whatever the screen's frame rate. */
export const PHYSICS_STEP = 1 / 120;

/** How often the HUD re-renders, per second. The 3D view itself runs at full frame rate. */
export const HUD_UPDATES_PER_SECOND = 20;

/** eNIX Island's data (heightmap and river), built by `npm run island:build`. */
export const ISLAND_DATA_URL = '/worlds/enix-island/';
