import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CameraMode } from './camera/CameraController';
import { Simulator } from './sim/Simulator';
import { TelemetryStore } from './sim/telemetry';
import { Brand } from './ui/Brand';
import { CameraBar } from './ui/CameraBar';
import { GraphicsPanel } from './ui/GraphicsPanel';
import type { GraphicsSettings } from './world/graphicsSettings';
import { HelpPanel } from './ui/HelpPanel';
import { Hud } from './ui/Hud';
import { Notices } from './ui/Notices';
import { createWorld } from './world/createViewer';

/**
 * The page: a full-screen Cesium globe with the UI floating on top.
 *
 * React only draws the UI. The simulator runs outside React (every 3D frame) and
 * publishes a snapshot to the telemetry store a few times per second for the HUD.
 */
export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [store] = useState(() => new TelemetryStore());
  const [sim, setSim] = useState<Simulator | null>(null);
  const t = useSyncExternalStore(store.subscribe, store.get);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let simulator: Simulator | null = null;
    let destroyViewer: (() => void) | null = null;

    (async () => {
      try {
        const world = await createWorld(container);
        destroyViewer = () => world.viewer.destroy();
        if (cancelled) return destroyViewer();
        store.publish({ hasIon: world.hasIon });
        world.viewer.scene.renderError.addEventListener((_scene, err) =>
          store.publish({ status: 'error', error: describeError(err) }),
        );
        simulator = new Simulator(world.viewer, world.scenery, store);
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
      destroyViewer?.();
      setSim(null);
    };
  }, [store]);

  const selectCamera = (mode: CameraMode) => sim?.setCamera(mode);
  const setGraphics = (g: GraphicsSettings) => sim?.setGraphics(g);

  return (
    <div className="app">
      <div ref={containerRef} className="world" />
      <Brand t={t} />
      {t.status === 'running' && (
        <CameraBar mode={t.camera} onSelect={selectCamera} graphicsOpen={t.graphicsOpen} onToggleGraphics={() => sim?.setGraphicsOpen(!t.graphicsOpen)} />
      )}
      {t.status === 'running' && t.graphicsOpen && (
        <GraphicsPanel t={t} onChange={setGraphics} onClose={() => sim?.setGraphicsOpen(false)} />
      )}
      {t.aircraft && <Hud a={t.aircraft} gamepadName={t.gamepadName} />}
      <HelpPanel open={t.helpOpen} gamepadName={t.gamepadName} />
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
