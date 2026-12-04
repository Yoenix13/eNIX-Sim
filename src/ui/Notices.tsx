import { useEffect, useState } from 'react';
import type { Telemetry } from '../sim/telemetry';
import { fpm } from './format';

/** Messages over the 3D view: loading, missing token, errors, pause, crash, landing rate. */
export function Notices({ t }: { t: Telemetry }) {
  const a = t.aircraft;
  const touchdown = useTouchdown(a?.lastTouchdownRate ?? null, a?.phase);

  return (
    <>
      {!t.hasIon && (
        <div className="banner glass" role="status">
          <b>No Cesium ion token.</b> Terrain and satellite imagery are off. Add <code>VITE_CESIUM_ION_TOKEN</code> to{' '}
          <code>.env.local</code> and restart (see README).
        </div>
      )}
      {t.flightModelError && (
        <div className="banner banner--low glass" role="status">
          <b>JSBSim could not start</b> ({t.flightModelError}). Flying with the simple flight model.
        </div>
      )}
      {t.status === 'loading' && (
        <div className="center-card glass" role="status">
          <span className="spinner" />
          {loadingText(t)}
        </div>
      )}
      {t.sceneryError && !t.graphicsOpen && (
        <div className="banner banner--low glass" role="status">
          <b>Google photoreal is off.</b> {t.sceneryError} Flying over the 3D city.
        </div>
      )}
      {t.status === 'error' && (
        <div className="center-card center-card--error glass" role="alert">
          <b>Could not start the simulator</b>
          <span>{t.error}</span>
        </div>
      )}
      {t.paused && t.status === 'running' && (
        <div className="center-card glass" role="status">
          <b>Paused</b>
          <span>
            Press <kbd>P</kbd> to continue
          </span>
        </div>
      )}
      {a?.phase === 'crashed' && (
        <div className="center-card center-card--error glass" role="alert">
          <b>Crashed</b>
          <span>
            Touchdown at {fpm(-(a.lastTouchdownRate ?? 0))} fpm. Press <kbd>R</kbd> to go back to the runway.
          </span>
        </div>
      )}
      {touchdown && (
        <div className="toast glass" role="status">
          Touchdown <b>{fpm(-touchdown)} fpm</b> · {rate(touchdown)}
        </div>
      )}
    </>
  );
}

function loadingText(t: Telemetry): string {
  if (t.graphics.world === 'virtual') return 'Loading the virtual world and flight model…';
  if (t.sceneryLoading && t.graphics.scenery === 'photoreal') return 'Loading 3D Casablanca and the flight model…';
  return 'Loading terrain and flight model…';
}

/** Shows the landing rate for a few seconds after each touchdown. */
function useTouchdown(rate: number | null, phase: string | undefined): number | null {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (rate === null || phase !== 'ground') return;
    setShown(rate);
    const id = window.setTimeout(() => setShown(null), 5000);
    return () => window.clearTimeout(id);
  }, [rate, phase]);
  return shown;
}

function rate(sinkMs: number): string {
  const fpmAbs = sinkMs * 196.85;
  if (fpmAbs < 200) return 'butter';
  if (fpmAbs < 400) return 'good';
  if (fpmAbs < 700) return 'firm';
  return 'hard';
}
