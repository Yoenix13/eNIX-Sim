import { Autopilot, type AutopilotCommand } from '../autopilot/Autopilot';
import { ChecklistRunner, firstChecklist } from '../checklists/ChecklistRunner';
import { nextCameraMode, type CameraMode } from '../camera/cameraModes';
import { AIRCRAFT_MODEL_URL, HUD_UPDATES_PER_SECOND, PHYSICS_STEP } from '../config';
import { InputManager } from '../input/InputManager';
import type { AutopilotAction, SimAction } from '../input/types';
import { createFlightModel, requestedFlightModel } from '../physics/createFlightModel';
import { browserLocation } from '../physics/jsbsim/module';
import { SimpleFlightModel } from '../physics/SimpleFlightModel';
import type { Environment, FlightModel, InitialConditions } from '../physics/types';
import type { Airport, SpawnPoint } from '../world/airports';
import { saveGraphicsSettings, type GraphicsSettings } from '../world/graphicsSettings';
import { nextGroundHeight } from '../world/terrain';
import type { WorldRenderer } from '../world/WorldRenderer';
import { FlightTrack } from '../map/flightTrack';
import { FpsMeter } from './fpsMeter';
import type { TelemetryStore } from './telemetry';

const DEG = Math.PI / 180;
const FT = 0.3048;

/** What each autopilot key does on the panel. */
const AUTOPILOT_KEYS: Record<AutopilotAction, AutopilotCommand> = {
  apToggle: 'toggle',
  apHdg: 'hdg',
  apAlt: 'alt',
  apVs: 'vs',
  apUp: 'up',
  apDown: 'down',
  apArm: 'arm',
  apBugLeft: { headingBugBy: -DEG },
  apBugRight: { headingBugBy: DEG },
  apBugLeft10: { headingBugBy: -10 * DEG },
  apBugRight10: { headingBugBy: 10 * DEG },
  apAltSelectUp: { selectedAltitudeBy: 100 * FT },
  apAltSelectDown: { selectedAltitudeBy: -100 * FT },
};

/**
 * The game loop. Owns the pieces and runs them in order, once per rendered frame:
 *
 *   input → physics (fixed 1/120 s steps) → 3D model → camera → HUD snapshot
 *
 * Physics uses fixed steps so the aircraft flies the same at 30 or 144 frames per second.
 * It draws through a `WorldRenderer` (the Cesium real world or the Babylon.js virtual world)
 * and never imports either library itself.
 */
export class Simulator {
  /** Replaced by JSBSim (or the simple model, if asked for with ?fm=simple) in `start`. */
  private flightModel: FlightModel = new SimpleFlightModel();
  private readonly input: InputManager;
  private aircraftLoaded = false;

  private initial: InitialConditions | null = null;
  /** Ground height at the start point (the threshold, for an airborne start). */
  private startGroundHeight = 0;
  private environment: Environment = { groundHeight: 0, geoidOffset: 0, windNorth: 0, windEast: 0, windDown: 0 };

  private paused = false;
  /** KAP 140-style autopilot: flies the yoke and the trim when engaged. */
  private readonly autopilot = new Autopilot();
  /** Checklists: the active one ticks its items from the sim state. */
  private readonly checklists: ChecklistRunner;
  private checklistOpen = false;
  /** Where the aircraft has been, for the map and for export. */
  readonly track = new FlightTrack();
  /** When the recorded flight began (wall clock), for the times in an exported track. */
  trackStarted = new Date();
  /** Simulated seconds flown (pauses excluded): the track's clock. */
  private flightTime = 0;
  private mapOpen = false;
  private miniMapOpen = true;
  private helpOpen = true;
  private graphicsOpen = false;
  private accumulator = 0;
  private lastFrame = 0;
  private lastPublish = 0;
  /** Rendered frames per second, shown in the Brand bar (every item that adds rendering work checks it). */
  private readonly fpsMeter = new FpsMeter();
  private removeFrameListener: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly world: WorldRenderer,
    private readonly telemetry: TelemetryStore,
    private readonly airport: Airport,
    private readonly spawn: SpawnPoint,
    /** The settings in use; `world` already matches the renderer. */
    private graphics: GraphicsSettings,
  ) {
    this.input = new InputManager(window, (a) => this.handleAction(a));
    this.attachMouse();
    // Parked at a stand: start with the parking brake set, or idle thrust creeps the aircraft away.
    this.input.parkingBrake = this.spawn.parked === true;
    this.checklists = new ChecklistRunner(this.firstChecklist());
  }

  private firstChecklist(): string {
    return firstChecklist(this.spawn, this.spawn.label.includes('FINAL'));
  }

  private get camera() {
    return this.world.camera;
  }

  async start(): Promise<void> {
    this.telemetry.publish({ spawnLabel: this.spawn.label, graphics: this.graphics });
    this.world.setQuality(this.graphics.quality);

    // Load the flight model while the scenery loads and finds the real ground height at the
    // runway and the tower (in the photorealistic city, the height of the runway in the mesh).
    const [loaded, [groundHeight, towerGround]] = await Promise.all([
      createFlightModel(
        requestedFlightModel(window.location.search),
        browserLocation(window.location.href, import.meta.env.BASE_URL),
      ),
      this.loadScenery().then(() =>
        this.world.groundHeightsAt([
          // An airborne start knows the elevation of the runway threshold, not of the ground below.
          this.spawn.groundPoint ?? { latitude: this.spawn.latitude, longitude: this.spawn.longitude },
          { latitude: this.airport.tower.latitude * DEG, longitude: this.airport.tower.longitude * DEG },
        ]),
      ),
    ]);
    if (this.disposed) return;
    this.flightModel = loaded.model;
    this.telemetry.publish({ flightModel: loaded.kind, flightModelError: loaded.fallbackReason });
    // Terrain heights are above the ellipsoid; the runway's published elevation is above sea level.
    // The difference is the local geoid offset, used to show altitude above sea level.
    const geoidOffset = groundHeight - this.spawn.elevationMsl;
    const air = this.spawn.air;
    this.startGroundHeight = groundHeight;
    this.environment = { ...this.environment, groundHeight, geoidOffset };
    this.sampleGroundDetail(this.spawn.groundPoint ?? this.spawn);
    this.camera.setTowerGroundHeight(towerGround);

    this.initial = {
      latitude: this.spawn.latitude,
      longitude: this.spawn.longitude,
      height: air ? air.altitudeMsl + geoidOffset : groundHeight,
      heading: this.spawn.heading,
      airspeed: air?.airspeed ?? 0,
      onGround: !air,
      geoidOffset,
      groundSlope: this.environment.groundSlope,
      surface: this.environment.surface,
    };
    this.flightModel.reset(this.initial);
    this.autopilot.reset(this.spawn.heading);
    this.setStartPower();

    await this.world.loadAircraft(AIRCRAFT_MODEL_URL);
    if (this.disposed) return;
    this.aircraftLoaded = true;
    this.world.setAircraftVisible(this.camera.mode !== 'cockpit');

    this.lastFrame = performance.now();
    this.removeFrameListener = this.world.onFrame(() => this.frame());
    this.publish(true);
  }

  dispose(): void {
    this.disposed = true;
    this.removeFrameListener?.();
    this.input.dispose();
    this.detachMouse?.();
  }

  /**
   * Applies a choice from the Graphics panel and remembers it for the next visit. A different
   * world needs another renderer: the page reloads for that (see App), so it is only saved here.
   */
  setGraphics(next: GraphicsSettings): void {
    saveGraphicsSettings(next);
    if (next.world !== this.world.kind) return;
    const sceneryChanged = next.scenery !== this.graphics.scenery;
    this.graphics = next;
    this.world.setQuality(next.quality);
    this.telemetry.publish({ graphics: next });
    if (sceneryChanged) void this.loadScenery();
  }

  setGraphicsOpen(open: boolean): void {
    this.graphicsOpen = open;
    this.publish(true);
  }

  private async loadScenery(): Promise<void> {
    this.telemetry.publish({ sceneryLoading: true, sceneryError: null });
    const result = await this.world.setScenery(this.graphics.scenery);
    if (this.disposed) return;
    this.telemetry.publish({ scenery: result.active, sceneryLoading: false, sceneryError: result.error });
  }

  setMapOpen(open: boolean): void {
    this.mapOpen = open;
    this.publish(true);
  }

  setMiniMapOpen(open: boolean): void {
    this.miniMapOpen = open;
    this.publish(true);
  }

  /** Starts a new recording (a reset to the start does this too). */
  clearTrack(): void {
    this.track.clear();
    this.trackStarted = new Date();
    this.publish(true);
  }

  setChecklistOpen(open: boolean): void {
    this.checklistOpen = open;
    // The checklist takes the left side, where the controls help is.
    if (open) this.helpOpen = false;
    this.publish(true);
  }

  /** The checklist panel: pick a list, tick an item, check the next one, or start a list again. */
  checklistCommand(cmd: { select: string } | { toggle: number } | 'next' | 'reset'): void {
    if (cmd === 'next') this.checklists.checkNext();
    else if (cmd === 'reset') this.checklists.resetActive();
    else if ('select' in cmd) this.checklists.select(cmd.select);
    else this.checklists.toggle(cmd.toggle);
    this.publish(true);
  }

  /** A button or knob on the autopilot panel. */
  autopilotCommand(cmd: AutopilotCommand): void {
    this.autopilot.command(cmd, this.flightModel.getState());
    this.publish(true);
  }

  setCamera(mode: CameraMode): void {
    this.camera.setMode(mode);
    this.world.setAircraftVisible(mode !== 'cockpit');
    this.publish(true);
  }

  // ---------------------------------------------------------------------------

  private frame(): void {
    const now = performance.now();
    this.fpsMeter.tick(now);
    // Clamp long gaps (tab in the background) so the aircraft does not jump.
    const dt = Math.min((now - this.lastFrame) / 1000, 0.25);
    this.lastFrame = now;

    this.input.update(dt);

    if (!this.paused) {
      this.accumulator += dt;
      // Asking the 3D tiles for the height is a ray test: once per frame, not per physics step.
      const sampled = this.sampleGround();
      this.sampleGroundDetail(this.flightModel.getState());
      while (this.accumulator >= PHYSICS_STEP) {
        this.updateGroundHeight(sampled);
        const controls = this.autopilot.step(PHYSICS_STEP, this.flightModel.getState(), this.input.controls, this.input.trimming);
        // The autopilot's trim servo turns the same trim wheel the pilot uses.
        this.input.controls.pitchTrim = controls.pitchTrim;
        this.flightModel.step(PHYSICS_STEP, controls, this.environment);
        this.accumulator -= PHYSICS_STEP;
        this.flightTime += PHYSICS_STEP;
      }
      this.track.record(this.flightModel.getState(), this.flightTime);
      this.checklists.update({ aircraft: this.flightModel.getState(), parkingBrake: this.input.parkingBrake, autopilotEngaged: this.autopilot.engaged }, dt);
    }

    const state = this.flightModel.getState();
    if (this.aircraftLoaded) this.world.updateAircraft(state, this.paused ? 0 : dt);
    this.camera.update(state, dt);

    if (now - this.lastPublish > 1000 / HUD_UPDATES_PER_SECOND) this.publish();
  }

  /** Ground under the aircraft, from what the world has drawn (the same surface you see). */
  private sampleGround(): number | undefined {
    const s = this.flightModel.getState();
    return this.world.groundHeight({ latitude: s.latitude, longitude: s.longitude });
  }

  /** The ground's slope and surface at a point (the one `groundHeight` is sampled at), for the physics. */
  private sampleGroundDetail(point: { latitude: number; longitude: number }): void {
    const detail = this.world.groundDetail?.({ latitude: point.latitude, longitude: point.longitude });
    if (!detail) return;
    this.environment.groundSlope = { latitude: point.latitude, longitude: point.longitude, north: detail.slopeNorth, east: detail.slopeEast };
    this.environment.surface = detail.surface;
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
        if (this.helpOpen) this.checklistOpen = false;
        break;
      case 'toggleGraphics':
        this.graphicsOpen = !this.graphicsOpen;
        break;
      case 'toggleMap':
        this.mapOpen = !this.mapOpen;
        break;
      case 'toggleMiniMap':
        this.miniMapOpen = !this.miniMapOpen;
        break;
      case 'toggleChecklist':
        this.setChecklistOpen(!this.checklistOpen);
        return;
      case 'checklistNext':
        if (this.checklistOpen) this.checklists.checkNext();
        break;

      default: {
        const cmd = AUTOPILOT_KEYS[action as AutopilotAction];
        if (cmd) this.autopilot.command(cmd, this.flightModel.getState());
        break; // flaps are handled by the input manager itself
      }
    }
    this.publish(true);
  }

  private reset(): void {
    if (!this.initial) return;
    this.flightModel.reset(this.initial);
    this.input.resetControls();
    this.input.parkingBrake = this.spawn.parked === true;
    this.setStartPower();
    this.environment.groundHeight = this.startGroundHeight;
    this.environment.groundSlope = this.initial.groundSlope;
    this.environment.surface = this.initial.surface;
    this.paused = false;
    this.autopilot.reset(this.spawn.heading);
    this.checklists.resetAll(this.firstChecklist());
    this.clearTrack();
    this.camera.setMode(this.camera.mode);
  }

  /** An airborne start flies on with its power set; on the ground the throttle starts at idle. */
  private setStartPower(): void {
    if (this.spawn.air) this.input.controls.throttle = this.spawn.air.throttle;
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
      fps: this.fpsMeter.fps,
      parkingBrake: this.input.parkingBrake,
      mapOpen: this.mapOpen,
      miniMapOpen: this.miniMapOpen,
      trackVersion: this.track.version,
      autopilot: { ...this.autopilot.state },
      checklistOpen: this.checklistOpen,
      checklist: this.checklists.snapshot(),
    });
  }

  // ---- mouse look in chase view ----

  private detachMouse: (() => void) | null = null;

  private attachMouse(): void {
    const canvas = this.world.canvas;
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
