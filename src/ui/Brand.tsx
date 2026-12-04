import type { Telemetry } from '../sim/telemetry';
import { Logo } from './Logo';

/** Top-left corner: name, maker, where we are and what the aircraft is doing. */
export function Brand({ t }: { t: Telemetry }) {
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
      <div className="readout">
        <div className="label">Position</div>
        <div className="readout__value">{t.spawnLabel || '—'}</div>
      </div>
      <div className="divider" />
      <div className="readout">
        <div className="label">Physics</div>
        <div className="readout__value">{t.flightModel === 'jsbsim' ? 'JSBSim c172p' : t.flightModel === 'simple' ? 'Simple' : '—'}</div>
      </div>
      <div className="divider" />
      <div className={`status status--${status.mod}`}>
        <span className="dot" />
        {status.label}
      </div>
    </header>
  );
}
