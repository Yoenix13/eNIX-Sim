import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ISLAND_DATA_URL } from './config';
import { mapDataFor } from './map/mapData';
import type { CameraMode } from './camera/cameraModes';
import { Simulator } from './sim/Simulator';
import { TelemetryStore } from './sim/telemetry';
import { Brand } from './ui/Brand';
import { CameraBar } from './ui/CameraBar';
import { GraphicsPanel } from './ui/GraphicsPanel';
import { StartPanel } from './ui/StartPanel';
import { HelpPanel } from './ui/HelpPanel';
import { AutopilotPanel } from './ui/AutopilotPanel';
import { ChecklistPanel } from './ui/ChecklistPanel';
import { MapPanel } from './ui/MapPanel';
import { Hud } from './ui/Hud';
import { Notices } from './ui/Notices';
import { createWorldRenderer } from './world/createWorldRenderer';
import { loadGraphicsSettings, type GraphicsSettings } from './world/graphicsSettings';
import { START_AIRPORTS, startPosition, startUrl } from './world/startPosition';
import { resolveGraphics, urlForSavedWorld } from './world/worldSelection';
import type { WorldRenderer } from './world/WorldRenderer';

/**
 * The page: a full-screen 3D world (Virtual with Babylon.js, or the real Earth with Cesium)
 * with the UI floating on top.
 *
 * React only draws the UI. The simulator runs outside React (every 3D frame) and
 * publishes a snapshot to the telemetry store a few times per second for the HUD.
 */
export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [store] = useState(() => new TelemetryStore());
  const [sim, setSim] = useState<Simulator | null>(null);
  const t = useSyncExternalStore(store.subscribe, store.get);
  // The address (?world=virtual|real) can override the world saved in the Graphics panel,
  // ?airport= pick one of the world's airports (ENXI by default in the Virtual world, GMMN in the
  // Real one) and ?spawn= the runway or stand there.
  const [graphics] = useState(() => resolveGraphics(loadGraphicsSettings(), window.location.search));
  const [start] = useState(() => startPosition(graphics.world, window.location.search));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let simulator: Simulator | null = null;
    let world: WorldRenderer | null = null;
    store.publish({ graphics });

    (async () => {
      try {
        world = await createWorldRenderer(graphics.world, container, {
          airport: start.airport,
          spawn: start.spawn,
          onError: (err) => store.publish({ status: 'error', error: describeError(err) }),
        });
        if (cancelled) return world.dispose();
        store.publish({ hasIon: !world.missingToken });
        simulator = new Simulator(world, store, start.airport, start.spawn, graphics);
        setSim(simulator);
        await simulator.start();
      } catch (err) {
        if (cancelled) return;
        console.error(err);
        store.publish({ status: 'error', error: describeError(err) });
      }
    })();

    return () => {
      cancelled = true;
      simulator?.dispose();
      world?.dispose();
      setSim(null);
    };
  }, [store, graphics, start]);

  const [startOpen, setStartOpen] = useState(false);
  const mapData = useMemo(() => mapDataFor(graphics.world, START_AIRPORTS[graphics.world], start.airport, ISLAND_DATA_URL), [graphics.world, start]);
  const selectCamera = (mode: CameraMode) => sim?.setCamera(mode);
  // A new start is a fresh page, like a new world: the simulator is built around its airport.
  const pickStart = (airport: string, spawn: string) => window.location.assign(startUrl(window.location.href, airport, spawn));
  const towerLabel = `${start.airport.icao} ${start.airport.tower.kind === 'viewpoint' ? 'field' : 'tower'}`;
  const setGraphics = (g: GraphicsSettings) => {
    sim?.setGraphics(g);
    // Each world is its own renderer and library: the simplest clean switch is a fresh page.
    if (g.world !== t.graphics.world) window.location.assign(urlForSavedWorld(window.location.href));
  };

  return (
    <div className="app">
      <div ref={containerRef} className="world" />
      <Brand t={t} startOpen={startOpen} onToggleStart={() => setStartOpen(!startOpen)} />
      {/* Before the camera bar and Graphics panel, which open over it. */}
      {sim && t.status === 'running' && t.autopilot && <AutopilotPanel ap={t.autopilot} onCommand={(cmd) => sim.autopilotCommand(cmd)} />}
      {startOpen && <StartPanel airports={START_AIRPORTS[graphics.world]} current={start} onPick={pickStart} onClose={() => setStartOpen(false)} />}
      {t.status === 'running' && (
        <CameraBar mode={t.camera} towerLabel={towerLabel} onSelect={selectCamera} graphicsOpen={t.graphicsOpen} onToggleGraphics={() => sim?.setGraphicsOpen(!t.graphicsOpen)} />
      )}
      {t.status === 'running' && t.graphicsOpen && (
        <GraphicsPanel t={t} onChange={setGraphics} onClose={() => sim?.setGraphicsOpen(false)} />
      )}
      {sim && t.status === 'running' && t.miniMapOpen && !t.mapOpen && (
        <MapPanel mode="mini" data={mapData} islandUrl={ISLAND_DATA_URL} aircraft={t.aircraft} track={sim.track} trackStarted={sim.trackStarted} onClose={() => sim.setMiniMapOpen(false)} />
      )}
      {sim && t.status === 'running' && t.mapOpen && (
        <MapPanel
          mode="full"
          data={mapData}
          islandUrl={ISLAND_DATA_URL}
          aircraft={t.aircraft}
          track={sim.track}
          trackStarted={sim.trackStarted}
          onClose={() => sim.setMapOpen(false)}
          onClearTrack={() => sim.clearTrack()}
        />
      )}
      {t.aircraft && <Hud a={t.aircraft} gamepadName={t.gamepadName} parkingBrake={t.parkingBrake} />}
      {sim && t.status === 'running' && t.checklistOpen && t.checklist && (
        <ChecklistPanel snapshot={t.checklist} onCommand={(cmd) => sim.checklistCommand(cmd)} onClose={() => sim.setChecklistOpen(false)} />
      )}
      <HelpPanel open={t.helpOpen && !t.checklistOpen} gamepadName={t.gamepadName} />
      <Notices t={t} />
    </div>
  );
}

function describeError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (/401|403|token|unauthori/i.test(text)) {
    return 'Cesium ion refused the token. Check VITE_CESIUM_ION_TOKEN in .env.local (see README).';
  }
  if (/webgl/i.test(text)) return 'Your browser could not start WebGL, which the 3D view needs.';
  return text;
}
