import type { AircraftState } from '../physics/types';
import { feet, fpm, headingDeg, knots, percent } from './format';

/**
 * The flight data strip at the bottom of the screen:
 * airspeed, altitude, heading, vertical speed, throttle and flaps.
 */
export function Hud({ a, gamepadName }: { a: AircraftState; gamepadName: string | null }) {
  const climbing = a.verticalSpeed > 0.25;
  const descending = a.verticalSpeed < -0.25;

  return (
    <section className="hud glass" aria-label="Flight data">
      <div className="hud__tiles">
        <Tile label="Airspeed" value={knots(a.indicatedAirspeed)} unit="kt" sub={`GS ${knots(a.groundSpeed)}`} warn={a.stallWarning} />
        <Tile label="Altitude" value={feet(a.altitudeMsl)} unit="ft" sub={`AGL ${feet(a.altitudeAgl)}`} />
        <Tile label="Heading" value={`${headingDeg(a.heading)}°`} sub="true" />
        <Tile
          label="V/S"
          value={fpm(a.verticalSpeed)}
          unit="fpm"
          sub={climbing ? '▲ climbing' : descending ? '▼ descending' : 'level'}
        />
        <div className="tile">
          <div className="label">Throttle</div>
          <div className="tile__value">
            {percent(a.throttle)}
            <span className="unit">%</span>
          </div>
          <div className="bar" aria-hidden>
            <div className="bar__fill" style={{ width: `${a.throttle * 100}%` }} />
          </div>
          <div className="tile__sub">{Math.round(a.engineRpm / 10) * 10} RPM</div>
        </div>
        <div className="tile">
          <div className="label">Flaps</div>
          <div className="tile__value">
            {Math.round(a.flapsDeg)}
            <span className="unit">°</span>
          </div>
          <div className="notches" aria-hidden>
            {[0, 1, 2, 3].map((n) => (
              <span key={n} className={n <= a.flapsNotch ? 'notch notch--on' : 'notch'} />
            ))}
          </div>
          <div className="tile__sub">{a.flapsNotch === 0 ? 'UP' : `set ${a.flapsNotch * 10}°`}</div>
        </div>
      </div>
      <div className="hud__chips">
        {a.brakes > 0 && <span className="pill pill--amber">BRAKES</span>}
        {a.stallWarning && <span className="pill pill--red pill--blink">STALL</span>}
        {gamepadName && <span className="pill">🎮 {gamepadName}</span>}
      </div>
    </section>
  );
}

function Tile({ label, value, unit, sub, warn }: { label: string; value: string; unit?: string; sub?: string; warn?: boolean }) {
  return (
    <div className={warn ? 'tile tile--warn' : 'tile'}>
      <div className="label">{label}</div>
      <div className="tile__value">
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
      {sub && <div className="tile__sub">{sub}</div>}
    </div>
  );
}
