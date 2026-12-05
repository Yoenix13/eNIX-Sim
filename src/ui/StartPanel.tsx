import type { Airport, SpawnPoint } from '../world/airports';

/**
 * Where to start the next flight: every airport of this world with its runway ends and parking
 * stands. Opened from the Position readout; a choice reloads the page at that spot.
 */
export function StartPanel({
  airports,
  current,
  onPick,
  onClose,
}: {
  airports: readonly Airport[];
  current: { airport: Airport; spawn: SpawnPoint };
  onPick: (airport: string, spawn: string) => void;
  onClose: () => void;
}) {
  return (
    <aside className="start glass" aria-label="Start position">
      <div className="graphics__head">
        <span className="label">Start position</span>
        <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      {airports.map((airport) => (
        <section key={airport.icao} className="start__airport">
          <div className="start__name">
            <b>{airport.icao}</b> {airport.name}
            <span className="start__elevation">{Math.round(highest(airport)).toLocaleString('en-US')} ft</span>
          </div>
          <div className="graphics__options">
            {Object.keys(airport.runways).sort().map((end) => (
              <Option key={end} active={current.spawn.label === `${airport.icao} RWY ${end}`} onClick={() => onPick(airport.icao, end)}>
                {`RWY ${end}`}
              </Option>
            ))}
            {Object.keys(airport.runways).sort().map((end) => (
              <Option key={`final${end}`} active={current.spawn.label === `${airport.icao} FINAL ${end}`} onClick={() => onPick(airport.icao, `final${end}`)}>
                {`Final ${end}`}
              </Option>
            ))}
            <Option active={current.spawn.label === `${airport.icao} OVERHEAD`} onClick={() => onPick(airport.icao, 'overhead')}>
              Overhead
            </Option>
            {Object.keys(airport.stands ?? {}).map((stand) => (
              <Option key={stand} active={current.spawn.label === `${airport.icao} STAND ${stand}`} onClick={() => onPick(airport.icao, `stand${stand}`)}>
                {`Stand ${stand}`}
              </Option>
            ))}
          </div>
        </section>
      ))}
      <p className="graphics__about">Runways start lined up for takeoff; stands start parked, with the parking brake set. Final starts 3 NM out at 1,000 ft above the runway; Overhead at 3,000 ft above the field, to try the autopilot.</p>
    </aside>
  );
}

/** The airport's elevation: its highest runway end (the altiport's runway climbs). */
function highest(airport: Airport): number {
  return Math.max(airport.elevationFt, ...Object.values(airport.runways).map((r) => r.from.elevationFt));
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      className={active ? 'chip chip--active' : 'chip'}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()} // keep keyboard focus on the sim
      onClick={onClick}
    >
      {children}
    </button>
  );
}
