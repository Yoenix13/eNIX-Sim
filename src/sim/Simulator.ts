import { Cartographic, EllipsoidTerrainProvider, type Viewer } from 'cesium';
import { AircraftModel } from '../aircraft/AircraftModel';
import { CameraController, nextCameraMode, type CameraMode } from '../camera/CameraController';
import { AIRCRAFT_MODEL_URL, HUD_UPDATES_PER_SECOND, PHYSICS_STEP } from '../config';
import { InputManager } from '../input/InputManager';
import type { SimAction } from '../input/types';
import { createFlightModel, requestedFlightModel } from '../physics/createFlightModel';
import { browserLocation } from '../physics/jsbsim/module';
import { SimpleFlightModel } from '../physics/SimpleFlightModel';
import type { Environment, FlightModel, InitialConditions } from '../physics/types';
import { GMMN, lineUpPosition, type SpawnPoint } from '../world/airports';
import { loadGraphicsSettings, saveGraphicsSettings, type GraphicsSettings } from '../world/graphicsSettings';
import type { Scenery } from '../world/Scenery';
import { nextGroundHeight } from '../world/terrain';
import type { TelemetryStore } from './telemetry';

/**
 * The game loop. Owns the pieces and runs them in order, once per rendered frame:
 *
 *   input → physics (fixed 1/120 s steps) → 3D model → camera → HUD snapshot
 *
 * Physics uses fixed steps so the aircraft flies the same at 30 or 144 frames per second.
 */
export class Simulator {
  /** Replaced by JSBSim (or the simple model, if asked for with ?fm=simple) in `start`. */
  private flightModel: FlightModel = new SimpleFlightModel();
  private readonly input: InputManager;
  private readonly camera: CameraController;
  private aircraft: AircraftModel | null = null;

  private readonly spawn: SpawnPoint = lineUpPosition(GMMN, '35R');
  private initial: InitialConditions | null = null;
  private environment: Environment = { groundHeight: 0, geoidOffset: 0, windNorth: 0, windEast: 0, windDown: 0 };

  private paused = false;
  private helpOpen = true;
  private graphicsOpen = false;
  private graphics: GraphicsSettings = loadGraphicsSettings();
  private accumulator = 0;
  private lastFrame = 0;
  private lastPublish = 0;
  private removeFrameListener: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly viewer: Viewer,
    private readonly scenery: Scenery,
    private readonly telemetry: TelemetryStore,
  ) {
    this.input = new InputManager(window, (a) => this.handleAction(a));
    this.camera = new CameraController(viewer.camera, GMMN.tower);
    this.attachMouse();
  }

  async start(): Promise<void> {
    this.telemetry.publish({ spawnLabel: this.spawn.label, graphics: this.graphics });
    this.scenery.applyQuality(this.graphics.quality);

    // Load the flight model while the scenery loads and finds the real ground height at the
    // runway and the tower (in the photorealistic city, the height of the runway in the mesh).
    const [loaded, [groundHeight, towerGround]] = await Promise.all([
      createFlightModel(
        requestedFlightModel(window.location.search),
        browserLocation(window.location.href, import.meta.env.BASE_URL),
      ),
      this.loadScenery().then(() =>
        this.scenery.sampleHeights([
          Cartographic.fromRadians(this.spawn.longitude, this.spawn.latitude),
          Cartographic.fromDegrees(GMMN.tower.longitude, GMMN.tower.latitude),
        ]),
      ),
    ]);
    if (this.disposed) return;
    this.flightModel = loaded.model;
    this.telemetry.publish({ flightModel: loaded.kind, flightModelError: loaded.fallbackReason });
    // Terrain heights are above the ellipsoid; the runway's published elevation is above sea level.
    // The difference is the local geoid offset, used to show altitude above sea level.
    const geoidOffset = groundHeight - this.spawn.elevationMsl;
    this.environment = { ...this.environment, groundHeight, geoidOffset };
    this.camera.setTowerGroundHeight(towerGround);

    this.initial = {
      latitude: this.spawn.latitude,
      longitude: this.spawn.longitude,
      height: groundHeight,
      heading: this.spawn.heading,
      airspeed: 0,
      onGround: true,
      geoidOffset,
    };
    this.flightModel.reset(this.initial);

    this.aircraft = await AircraftModel.load(this.viewer.scene, AIRCRAFT_MODEL_URL);
    if (this.disposed) {
      this.aircraft.destroy();
      return;
    }

    this.lastFrame = performance.now();
    this.removeFrameListener = this.viewer.scene.preUpdate.addEventListener(() => this.frame());
    this.publish(true);
  }

  dispose(): void {
    this.disposed = true;
    this.removeFrameListener?.();
    this.input.dispose();
    this.detachMouse?.();
    this.aircraft?.destroy();
  }

  /** Applies a choice from the Graphics panel and remembers it for the next visit. */
  setGraphics(next: GraphicsSettings): void {
    const sceneryChanged = next.scenery !== this.graphics.scenery;
    this.graphics = next;
    saveGraphicsSettings(next);
    this.scenery.applyQuality(next.quality);
    this.telemetry.publish({ graphics: next });
    if (sceneryChanged) void this.loadScenery();
  }

  setGraphicsOpen(open: boolean): void {
    this.graphicsOpen = open;
    this.publish(true);
  }

  private async loadScenery(): Promise<void> {
    this.telemetry.publish({ sceneryLoading: true, sceneryError: null });
    const result = await this.scenery.setMode(this.graphics.scenery);
    if (this.disposed) return;
    this.telemetry.publish({ scenery: result.active, sceneryLoading: false, sceneryError: result.error });
  }

  setCamera(mode: CameraMode): void {
    this.camera.setMode(mode);
    if (this.aircraft) this.aircraft.visible = mode !== 'cockpit';
    this.publish(true);
  }

  // ---------------------------------------------------------------------------

  private frame(): void {
    const now = performance.now();
    // Clamp long gaps (tab in the background) so the aircraft does not jump.
    const dt = Math.min((now - this.lastFrame) / 1000, 0.25);
    this.lastFrame = now;

    this.input.update(dt);

    if (!this.paused) {
      this.accumulator += dt;
      // Asking the 3D tiles for the height is a ray test: once per frame, not per physics step.
      const sampled = this.sampleGround();
      while (this.accumulator >= PHYSICS_STEP) {
        this.updateGroundHeight(sampled);
        this.flightModel.step(PHYSICS_STEP, this.input.controls, this.environment);
        this.accumulator -= PHYSICS_STEP;
      }
    }

    const state = this.flightModel.getState();
    this.aircraft?.update(state, this.paused ? 0 : dt);
    this.camera.update(state, dt);
    this.scenery.update();

    if (now - this.lastPublish > 1000 / HUD_UPDATES_PER_SECOND) this.publish();
  }

  /** Ground under the aircraft, from the scenery Cesium has drawn (the same surface you see). */
  private sampleGround(): number | undefined {
    // The plain globe used without a token is the ellipsoid itself: height 0 everywhere.
    // Sampling its coarse tiles would give heights several meters below that.
    if (this.scenery.active === 'flat' || this.viewer.terrainProvider instanceof EllipsoidTerrainProvider) return undefined;
    const s = this.flightModel.getState();
    return this.scenery.groundHeight(Cartographic.fromRadians(s.longitude, s.latitude));
  }

  private updateGroundHeight(sampled: number | undefined): void {
    const onGround = this.flightModel.getState().phase === 'ground';
    this.environment.groundHeight = nextGroundHeight(this.environment.groundHeight, sampled, onGround, PHYSICS_STEP);
  }

  private handleAction(action: SimAction): void {
    switch (action) {
      case 'cycleCamera':
        this.setCamera(nextCameraMode(this.camera.mode));
        break;
      case 'reset':
        this.reset();
        break;
      case 'togglePause':
        this.paused = !this.paused;
        break;
      case 'toggleHelp':
        this.helpOpen = !this.helpOpen;
        break;
      case 'toggleGraphics':
        this.graphicsOpen = !this.graphicsOpen;
        break;
      default:
        break; // flaps are handled by the input manager itself
    }
    this.publish(true);
  }

  private reset(): void {
    if (!this.initial) return;
    this.flightModel.reset(this.initial);
    this.input.resetControls();
    this.environment.groundHeight = this.initial.height;
    this.paused = false;
    this.camera.setMode(this.camera.mode);
  }

  private publish(force = false): void {
    if (!force && !this.initial) return;
    this.lastPublish = performance.now();
    this.telemetry.publish({
      status: 'running',
      aircraft: this.initial ? this.flightModel.getState() : null,
      camera: this.camera.mode,
      paused: this.paused,
      helpOpen: this.helpOpen,
      graphicsOpen: this.graphicsOpen,
      gamepadName: this.input.gamepadName,
    });
  }

  // ---- mouse look in chase view ----

  private detachMouse: (() => void) | null = null;

  private attachMouse(): void {
    const canvas = this.viewer.scene.canvas;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging || this.camera.mode !== 'chase') return;
      this.camera.orbit(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const up = () => (dragging = false);
    const wheel = (e: WheelEvent) => {
      if (this.camera.mode !== 'chase') return;
      e.preventDefault();
      this.camera.zoom(e.deltaY);
    };
    const dbl = () => this.camera.resetOrbit();
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('dblclick', dbl);
    this.detachMouse = () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('dblclick', dbl);
    };
  }
}
