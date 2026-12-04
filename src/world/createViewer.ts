import {
  CesiumTerrainProvider,
  Color,
  createWorldTerrainAsync,
  EllipsoidTerrainProvider,
  ImageryLayer,
  Ion,
  JulianDate,
  Viewer,
} from 'cesium';
import { CESIUM_ION_TOKEN } from '../config';
import { GMMN } from './airports';
import { drawRunways } from './runwayOverlay';

export interface World {
  viewer: Viewer;
  /** False when no Cesium ion token is set: flat globe, no imagery. */
  hasIon: boolean;
}

/**
 * Creates the Cesium 3D globe: Cesium World Terrain (real elevation) and
 * satellite imagery, both streamed from Cesium ion with the user's token.
 *
 * Without a token the sim still starts, on a plain smooth globe, so the
 * physics, controls and HUD can be tried and tested.
 */
export async function createWorld(container: HTMLElement): Promise<World> {
  const hasIon = CESIUM_ION_TOKEN.length > 0;
  if (hasIon) Ion.defaultAccessToken = CESIUM_ION_TOKEN;

  const viewer = new Viewer(container, {
    // Hide all of Cesium's built-in widgets; the sim has its own UI.
    animation: false,
    timeline: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    // Cesium ion's default world imagery: Bing Maps aerial, i.e. satellite photos.
    baseLayer: hasIon ? ImageryLayer.fromWorldImagery({}) : false,
    terrainProvider: new EllipsoidTerrainProvider(),
    // Render every frame: the aircraft is always moving.
    requestRenderMode: false,
    msaaSamples: 4,
    // Render errors are shown in our own UI (App.tsx) instead of Cesium's dialog.
    showRenderLoopErrors: false,
  });

  const { scene } = viewer;
  // The aircraft and cameras drive the view; switch off mouse camera control.
  scene.screenSpaceCameraController.enableInputs = false;
  // Hide things behind hills, and give the sky a real atmosphere.
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.enableLighting = true;
  scene.globe.baseColor = Color.fromCssColorString('#1d2a22');
  if (scene.skyAtmosphere) scene.skyAtmosphere.show = true;
  scene.fog.enabled = true;
  // Load sharper terrain and imagery near the camera (default 2; lower is sharper).
  scene.globe.maximumScreenSpaceError = 1.5;

  // A fixed late-morning sun over Morocco, so the scene is always in daylight.
  const today = new Date();
  today.setUTCHours(10, 30, 0, 0);
  viewer.clock.currentTime = JulianDate.fromDate(today);
  viewer.clock.shouldAnimate = false;

  if (!hasIon) drawRunways(viewer, GMMN);

  if (hasIon) {
    const terrain: CesiumTerrainProvider = await createWorldTerrainAsync({ requestWaterMask: true });
    if (viewer.isDestroyed()) return { viewer, hasIon };
    viewer.terrainProvider = terrain;
  }

  return { viewer, hasIon };
}
