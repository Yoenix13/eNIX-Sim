import type { Telemetry } from '../sim/telemetry';
import { Logo } from './Logo';

/**
 * Top-left corner: name, maker, where we are and what the aircraft is doing. The position opens
 * the start panel (another airport, runway or stand).
 */
export function Brand({ t, startOpen, onToggleStart }: { t: Telemetry; startOpen: boolean; onToggleStart: () => void }) {
  const phase = t.aircraft?.phase;
  const status =
    t.status === 'loading'
      ? { label: 'LOADING', mod: 'loading' }
      : t.status === 'error'
        ? { label: 'ERROR', mod: 'error' }
        : t.paused
          ? { label: 'PAUSED', mod: 'paused' }
          : phase === 'crashed'
            ? { label: 'CRASHED', mod: 'error' }
            : phase === 'air'
              ? { label: 'AIRBORNE', mod: 'live' }
              : { label: 'ON GROUND', mod: 'ground' };

  return (
    <header className="brand glass">
      <Logo />
      <div className="brand__name">
        <div className="brand__title">
          e<b>NIX</b> Sim
        </div>
        <div className="brand__by">by YOENIX Labs</div>
      </div>
      <div className="divider" />
      <button
        type="button"
        className={startOpen ? 'readout readout--button readout--open' : 'readout readout--button'}
        aria-expanded={startOpen}
        title="Start somewhere else"
        onMouseDown={(e) => e.preventDefault()} // keep keyboard focus on the sim
        onClick={onToggleStart}
      >
        <div className="label">Position ▾</div>
        <div className="readout__value">{t.spawnLabel || '—'}</div>
      </button>
      <div className="divider" />
      <div className="readout">
        <div className="label">Physics</div>
        <div className="readout__value">{t.flightModel === 'jsbsim' ? 'JSBSim c172p' : t.flightModel === 'simple' ? 'Simple' : '—'}</div>
      </div>
      <div className="divider" />
      <div className="readout">
        <div className="label">FPS</div>
        <div className={`readout__value readout__value--fps${fpsClass(t.fps)}`}>{t.fps === null ? '—' : Math.round(t.fps)}</div>
      </div>
      <div className="divider" />
      <div className={`status status--${status.mod}`}>
        <span className="dot" />
        {status.label}
      </div>
    </header>
  );
}

/** Amber under 50 fps, red under 30: the target is 60 (docs/ROADMAP.md). */
function fpsClass(fps: number | null): string {
  if (fps === null || fps >= 50) return '';
  return fps >= 30 ? ' readout__value--caution' : ' readout__value--warning';
}
