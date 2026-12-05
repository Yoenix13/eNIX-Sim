import type { AircraftState } from '../physics/types';
import { feet, fpm, headingDeg, knots, percent, trimSetting } from './format';

/**
 * The flight data strip at the bottom of the screen:
 * airspeed, altitude, heading, vertical speed, throttle, flaps and elevator trim.
 */
export function Hud({ a, gamepadName, parkingBrake }: { a: AircraftState; gamepadName: string | null; parkingBrake: boolean }) {
  const climbing = a.verticalSpeed > 0.25;
  const descending = a.verticalSpeed < -0.25;
  const trim = trimSetting(a.pitchTrim);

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
        <div className="tile">
          <div className="label">Trim</div>
          <div className="tile__value">{trim.value}</div>
          {/* Nose down on the left, nose up on the right; the tick in the middle is the takeoff mark. */}
          <div className="trim-scale" aria-hidden>
            <span className="trim-scale__pointer" style={{ left: `${50 + a.pitchTrim * 50}%` }} />
          </div>
          <div className="tile__sub">{trim.sub}</div>
        </div>
      </div>
      <div className="hud__chips">
        {parkingBrake ? (
          <span className="pill pill--amber">PARKING BRAKE</span>
        ) : (
          a.brakes > 0 && <span className="pill pill--amber">BRAKES</span>
        )}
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
