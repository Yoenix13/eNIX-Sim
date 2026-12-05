const CONTROLS: [string[], string][] = [
  [['↑', '↓'], 'Pitch (↓ pulls the nose up)'],
  [['←', '→'], 'Roll'],
  [['Q', 'E'], 'Rudder · nose wheel'],
  [['+', '−'], 'Throttle (or PgUp / PgDn)'],
  [['B'], 'Brakes (hold)'],
  [['F', 'V'], 'Flaps up / down'],
  [['.'], 'Parking brake (toggle)'],
  [['Home', 'End'], 'Trim nose down / up (hold)'],
  [['C'], 'Camera: chase · cockpit · tower'],
  [['G'], 'Graphics: scenery and quality'],
  [['Z'], 'Autopilot on / off (X heading, A altitude)'],
  [['[', ']'], 'AP heading bug · O / L altitude · U / J up / down'],
  [['K'], 'Checklists (Space ticks the next item)'],
  [['M'], 'Map and flight track'],
  [['N'], 'Mini map (show / hide)'],
  [['P'], 'Pause'],
  [['R'], 'Reset to the start'],
  [['H'], 'Show / hide this panel'],
];

/** Small list of controls, bottom left. H hides it. */
export function HelpPanel({ open, gamepadName }: { open: boolean; gamepadName: string | null }) {
  if (!open) {
    return (
      <div className="help-closed glass">
        <kbd>H</kbd> controls
      </div>
    );
  }
  return (
    <aside className="help glass" aria-label="Controls">
      <div className="help__title label">Controls</div>
      <dl>
        {CONTROLS.map(([keys, what]) => (
          <div className="help__row" key={what}>
            <dt>
              {keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <div className="help__foot">
        {gamepadName ? (
          <>
            <span className="dot dot--live" /> {gamepadName}: left stick fly, right stick rudder, RT/LT throttle, A brakes, LB/RB flaps, D-pad trim, Y camera
          </>
        ) : (
          <>Gamepad or joystick: plug it in and press any button.</>
        )}
      </div>
      <div className="help__foot">Take off: trim on T/O, full throttle, hold right rudder (E) to stay straight, rotate at 55 kt, climb at 75 kt.</div>
      <div className="help__foot">Then trim: hold the attitude you want with the yoke and press Home / End until it stays there by itself.</div>
    </aside>
  );
}
