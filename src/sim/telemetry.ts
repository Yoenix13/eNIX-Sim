import type { CameraMode } from '../camera/cameraModes';
import type { FlightModelKind } from '../physics/createFlightModel';
import type { AutopilotStatus } from '../autopilot/Autopilot';
import type { ChecklistSnapshot } from '../checklists/ChecklistRunner';
import type { AircraftState } from '../physics/types';
import { DEFAULT_GRAPHICS, type GraphicsSettings } from '../world/graphicsSettings';
import type { ActiveScenery } from '../world/WorldRenderer';

/** Everything the React UI shows. Published by the simulator a few times per second. */
export interface Telemetry {
  status: 'loading' | 'running' | 'error';
  error: string | null;
  hasIon: boolean;
  aircraft: AircraftState | null;
  camera: CameraMode;
  paused: boolean;
  helpOpen: boolean;
  gamepadName: string | null;
  spawnLabel: string;
  /** Which physics is flying the aircraft. */
  flightModel: FlightModelKind | null;
  /** Why JSBSim could not start, when the simple model took over. */
  flightModelError: string | null;
  /** What the player picked in the Graphics panel. */
  graphics: GraphicsSettings;
  graphicsOpen: boolean;
  /** The scenery actually on screen (it can differ from the choice while loading or after a failure). */
  scenery: ActiveScenery | null;
  sceneryLoading: boolean;
  sceneryError: string | null;
  /** Rendered frames per second (null until measured). */
  fps: number | null;
  parkingBrake: boolean;
  /** The full-screen map (M) and the mini map (N). */
  mapOpen: boolean;
  miniMapOpen: boolean;
  /** Changes whenever the flight track does, so the map redraws it. */
  trackVersion: number;
  /** The autopilot panel (null until the simulator starts). */
  autopilot: AutopilotStatus | null;
  /** The checklist panel (K) and the ticks of its active list. */
  checklistOpen: boolean;
  checklist: ChecklistSnapshot | null;
}

type Listener = () => void;

/**
 * A tiny store that sits between the simulator (which runs every frame, outside React)
 * and the React UI. React reads it with `useSyncExternalStore`, so the HUD re-renders
 * only when a new snapshot is published, not on every 3D frame.
 */
export class TelemetryStore {
  private snapshot: Telemetry = {
    status: 'loading',
    error: null,
    hasIon: true,
    aircraft: null,
    camera: 'chase',
    paused: false,
    helpOpen: true,
    gamepadName: null,
    spawnLabel: '',
    flightModel: null,
    flightModelError: null,
    graphics: DEFAULT_GRAPHICS,
    graphicsOpen: false,
    scenery: null,
    sceneryLoading: false,
    sceneryError: null,
    fps: null,
    parkingBrake: false,
    mapOpen: false,
    miniMapOpen: true,
    trackVersion: 0,
    autopilot: null,
    checklistOpen: false,
    checklist: null,
  };
  private readonly listeners = new Set<Listener>();

  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly get = (): Telemetry => this.snapshot;

  publish(patch: Partial<Telemetry>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }
}
