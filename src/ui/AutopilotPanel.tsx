import type { AutopilotCommand, AutopilotStatus } from '../autopilot/Autopilot';
import { headingDeg, M_TO_FT } from './format';

const DEG = Math.PI / 180;
const FT = 0.3048;

const feet = (m: number) => `${(Math.round((m * M_TO_FT) / 10) * 10).toLocaleString('en-US')}`;
const fpm = (ms: number) => {
  const v = Math.round((ms * M_TO_FT * 60) / 100) * 100;
  return `${v > 0 ? '+' : ''}${v.toLocaleString('en-US')}`;
};

interface Props {
  ap: AutopilotStatus;
  onCommand: (cmd: AutopilotCommand) => void;
}

/**
 * The autopilot, laid out like a KAP 140: a display with the active modes (lateral left, AP in
 * the middle, vertical right) and the targets, then its buttons, the heading bug and the altitude
 * selector. Every button has a key (shown in its tooltip and in the help panel).
 */
export function AutopilotPanel({ ap, onCommand }: Props) {
  const on = ap.engaged;
  const alert = ap.disconnectAlert > 0;
  const btn = (label: string, cmd: AutopilotCommand, key: string, active = false, disabled = false) => (
    <button
      type="button"
      className={`chip ap__btn${active ? ' chip--active' : ''}`}
      disabled={disabled}
      title={key ? `${label} (${key})` : label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onCommand(cmd)}
    >
      {label}
    </button>
  );
  return (
    <aside className="ap glass" aria-label="Autopilot">
      <div className={`ap__display${on ? ' ap__display--on' : ''}`} aria-live="polite">
        <span className="ap__mode">{on ? ap.lateral : ''}</span>
        <span className={`ap__engaged${alert ? ' ap__engaged--alert' : ''}${on ? ' ap__engaged--on' : ''}`}>{on || alert ? 'AP' : ''}</span>
        <span className="ap__mode">
          {on ? ap.vertical : ''}
          {on && ap.altitudeArmed && <span className="ap__arm">ARM</span>}
        </span>
        <span className="ap__value">
          {on && ap.vertical === 'VS' && (
            <>
              {fpm(ap.verticalSpeedTarget)}
              <small>FPM</small>
            </>
          )}
          {on && ap.vertical === 'ALT' && (
            <>
              {feet(ap.altitudeTarget)}
              <small>FT</small>
            </>
          )}
          {!on && <span className="ap__off">{ap.disconnectReason ?? 'AP OFF'}</span>}
        </span>
      </div>
      <div className="ap__buttons">
        {btn('AP', 'toggle', 'Z', on)}
        {btn('HDG', 'hdg', 'X', on && ap.lateral === 'HDG', !on)}
        {btn('ALT', 'alt', 'A', on && ap.vertical === 'ALT', !on)}
        {btn('VS', 'vs', '', on && ap.vertical === 'VS', !on)}
        {btn('UP', 'up', 'U', false, !on)}
        {btn('DN', 'down', 'J', false, !on)}
        {btn('ARM', 'arm', '', on && ap.altitudeArmed, !on || ap.selectedAltitude === null)}
      </div>
      <div className="ap__knobs">
        <div className="ap__knob">
          <span className="label">HDG bug</span>
          <button type="button" className="chip" title="Heading bug −10° ([ : −1°)" onMouseDown={(e) => e.preventDefault()} onClick={() => onCommand({ headingBugBy: -10 * DEG })}>
            −
          </button>
          <span className="ap__knob-value">{headingDeg(ap.headingBug)}°</span>
          <button type="button" className="chip" title="Heading bug +10° (] : +1°)" onMouseDown={(e) => e.preventDefault()} onClick={() => onCommand({ headingBugBy: 10 * DEG })}>
            +
          </button>
        </div>
        <div className="ap__knob">
          <span className="label">ALT sel</span>
          <button type="button" className="chip" title="Selected altitude −500 ft (L: −100 ft)" onMouseDown={(e) => e.preventDefault()} onClick={() => onCommand({ selectedAltitudeBy: -500 * FT })}>
            −
          </button>
          <span className="ap__knob-value">{ap.selectedAltitude === null ? '—' : feet(ap.selectedAltitude)}</span>
          <button type="button" className="chip" title="Selected altitude +500 ft (O: +100 ft)" onMouseDown={(e) => e.preventDefault()} onClick={() => onCommand({ selectedAltitudeBy: 500 * FT })}>
            +
          </button>
        </div>
      </div>
    </aside>
  );
}
