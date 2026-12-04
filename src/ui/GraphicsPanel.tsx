import type { Telemetry } from '../sim/telemetry';
import {
  GRAPHICS_QUALITIES,
  SCENERY_MODES,
  type GraphicsQuality,
  type GraphicsSettings,
  type SceneryMode,
} from '../world/graphicsSettings';

const SCENERY: Record<SceneryMode, { label: string; about: string }> = {
  terrain: {
    label: '3D city',
    about: 'Real terrain, satellite imagery, ocean, and every building in 3D with windows and floors (OpenStreetMap). Works everywhere.',
  },
  photoreal: {
    label: 'Google photoreal',
    about: 'Photo-scanned 3D cities by Google. Only in big cities Google has scanned: none in Morocco yet, so Casablanca shows flat.',
  },
};

const QUALITY: Record<GraphicsQuality, { label: string; about: string }> = {
  low: { label: 'Low', about: 'No shadows, plain walls, less detail. For laptops and older GPUs.' },
  high: { label: 'High', about: 'Sharp city, windows on the buildings, sun shadows, anti-aliasing.' },
  ultra: { label: 'Ultra', about: 'Full screen resolution, most detail, crisp shadows. Needs a strong GPU.' },
};

/** Scenery and quality choices, top right under the camera bar. G opens and closes it. */
export function GraphicsPanel({ t, onChange, onClose }: { t: Telemetry; onChange: (g: GraphicsSettings) => void; onClose: () => void }) {
  const g = t.graphics;
  return (
    <aside className="graphics glass" aria-label="Graphics">
      <div className="graphics__head">
        <span className="label">Graphics</span>
        <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      <div className="label graphics__group">Scenery</div>
      <div className="graphics__options">
        {SCENERY_MODES.map((m) => (
          <Choice key={m} active={g.scenery === m} disabled={!t.hasIon} onClick={() => onChange({ ...g, scenery: m })}>
            {SCENERY[m].label}
          </Choice>
        ))}
      </div>
      <p className="graphics__about">{t.hasIon ? SCENERY[g.scenery].about : 'Needs a Cesium ion token (see README).'}</p>
      <SceneryStatus t={t} />

      <div className="label graphics__group">Quality</div>
      <div className="graphics__options">
        {GRAPHICS_QUALITIES.map((q) => (
          <Choice key={q} active={g.quality === q} onClick={() => onChange({ ...g, quality: q })}>
            {QUALITY[q].label}
          </Choice>
        ))}
      </div>
      <p className="graphics__about">{QUALITY[g.quality].about}</p>
    </aside>
  );
}

function SceneryStatus({ t }: { t: Telemetry }) {
  if (t.sceneryLoading) {
    return (
      <p className="graphics__status">
        <span className="dot dot--live" /> Loading scenery…
      </p>
    );
  }
  if (t.sceneryError) return <p className="graphics__status graphics__status--warn">{t.sceneryError}</p>;
  return null;
}

function Choice({ active, disabled, onClick, children }: { active: boolean; disabled?: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      className={active ? 'chip chip--active' : 'chip'}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep keyboard focus on the sim
      onClick={onClick}
    >
      {children}
    </button>
  );
}
