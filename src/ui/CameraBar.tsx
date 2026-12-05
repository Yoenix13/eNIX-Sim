import { CAMERA_MODES, type CameraMode } from '../camera/cameraModes';

const LABELS: Record<CameraMode, string> = { chase: 'Chase', cockpit: 'Cockpit', tower: 'Tower' };
const HINTS: Record<CameraMode, (towerLabel: string) => string> = {
  chase: () => 'drag to look around · scroll to zoom',
  cockpit: () => 'pilot’s view',
  tower: (towerLabel) => towerLabel,
};

interface Props {
  mode: CameraMode;
  /** Where the tower view stands: "ENXI tower", or "ENXH field" at an airfield without a tower. */
  towerLabel: string;
  onSelect: (m: CameraMode) => void;
  graphicsOpen: boolean;
  onToggleGraphics: () => void;
}

/** Camera picker and the Graphics button, top right. C cycles the cameras, G opens Graphics. */
export function CameraBar({ mode, towerLabel, onSelect, graphicsOpen, onToggleGraphics }: Props) {
  return (
    <nav className="camera-bar glass" aria-label="Camera">
      <span className="label">Camera</span>
      {CAMERA_MODES.map((m) => (
        <button
          key={m}
          type="button"
          className={m === mode ? 'chip chip--active' : 'chip'}
          aria-pressed={m === mode}
          onMouseDown={(e) => e.preventDefault()} // keep keyboard focus on the sim
          onClick={() => onSelect(m)}
        >
          {LABELS[m]}
        </button>
      ))}
      <span className="camera-bar__hint">
        <kbd>C</kbd> {HINTS[mode](towerLabel)}
      </span>
      <span className="divider" />
      <button
        type="button"
        className={graphicsOpen ? 'chip chip--active' : 'chip'}
        aria-pressed={graphicsOpen}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggleGraphics}
        title="Graphics (G)"
      >
        Graphics
      </button>
    </nav>
  );
}
