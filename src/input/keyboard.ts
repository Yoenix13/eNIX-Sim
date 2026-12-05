import type { SimAction } from './types';

/**
 * Keys held down for continuous controls. Keys are matched on the character printed on them
 * (`KeyboardEvent.key`, lower-cased), so Q is Q on both QWERTY and AZERTY keyboards.
 */
export const HELD_KEYS = {
  pitchDown: ['ArrowUp'],
  pitchUp: ['ArrowDown'],
  rollLeft: ['ArrowLeft'],
  rollRight: ['ArrowRight'],
  yawLeft: ['q'],
  yawRight: ['e'],
  throttleUp: ['+', '=', 'PageUp'],
  throttleDown: ['-', '_', 'PageDown'],
  brakes: ['b'],
  // Trim wheel: Home rolls it forward (nose down), End back (nose up). Numpad 7 / 1 too.
  trimNoseDown: ['Home'],
  trimNoseUp: ['End'],
} as const;

const ACTION_KEYS: Record<string, SimAction> = {
  c: 'cycleCamera',
  r: 'reset',
  p: 'togglePause',
  h: 'toggleHelp',
  g: 'toggleGraphics',
  f: 'flapsUp',
  v: 'flapsDown',
  '.': 'toggleParkingBrake',
  m: 'toggleMap',
  n: 'toggleMiniMap',
  k: 'toggleChecklist',
  ' ': 'checklistNext',
  // Autopilot: Z on/off, X heading mode, A altitude hold, U / J up / down (VS or ALT),
  // [ ] heading bug (with Shift, { } in 10° steps), O / L the selected altitude.
  z: 'apToggle',
  x: 'apHdg',
  a: 'apAlt',
  u: 'apUp',
  j: 'apDown',
  '[': 'apBugLeft',
  ']': 'apBugRight',
  '{': 'apBugLeft10',
  '}': 'apBugRight10',
  o: 'apAltSelectUp',
  l: 'apAltSelectDown',
};

/** Knobs and UP/DN keep going while their key is held (the key's own repeat). */
const REPEATING: ReadonlySet<SimAction> = new Set<SimAction>(['apUp', 'apDown', 'apBugLeft', 'apBugRight', 'apBugLeft10', 'apBugRight10', 'apAltSelectUp', 'apAltSelectDown']);

/** Normalises a key event to the name used in the tables above. */
export function keyName(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (e.code === 'NumpadAdd') return '+';
  if (e.code === 'NumpadSubtract') return '-';
  // Same key with Num Lock on or off.
  if (e.code === 'Numpad7') return 'Home';
  if (e.code === 'Numpad1') return 'End';
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

export function actionFor(name: string): SimAction | undefined {
  return ACTION_KEYS[name];
}

/** Keeps track of which keys are held down, and reports one-off actions. */
export class KeyboardInput {
  private readonly held = new Set<string>();
  private readonly target: Window;

  constructor(
    target: Window,
    private readonly onAction: (action: SimAction) => void,
  ) {
    this.target = target;
    target.addEventListener('keydown', this.handleDown);
    target.addEventListener('keyup', this.handleUp);
    target.addEventListener('blur', this.handleBlur);
  }

  isHeld(binding: readonly string[]): boolean {
    return binding.some((k) => this.held.has(k));
  }

  /** -1, 0 or +1 from a pair of opposite keys. */
  axis(negative: readonly string[], positive: readonly string[]): number {
    return (this.isHeld(positive) ? 1 : 0) - (this.isHeld(negative) ? 1 : 0);
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.handleDown);
    this.target.removeEventListener('keyup', this.handleUp);
    this.target.removeEventListener('blur', this.handleBlur);
  }

  private readonly handleDown = (e: KeyboardEvent): void => {
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const name = keyName(e);
    const isFlightKey = Object.values(HELD_KEYS).some((keys) => (keys as readonly string[]).includes(name));
    const action = actionFor(name);
    if (isFlightKey || action) e.preventDefault(); // stop arrows and Page Up/Down scrolling the page
    this.held.add(name);
    if (action && (!e.repeat || REPEATING.has(action))) this.onAction(action);
  };

  private readonly handleUp = (e: KeyboardEvent): void => {
    const name = keyName(e);
    this.held.delete(name);
    // Shift changes '=' to '+' and '-' to '_' between keydown and keyup; release both.
    if (name === '+' || name === '=') ['+', '='].forEach((k) => this.held.delete(k));
    if (name === '-' || name === '_') ['-', '_'].forEach((k) => this.held.delete(k));
  };

  /** Switching tabs while holding a key never sends keyup; forget everything. */
  private readonly handleBlur = (): void => this.held.clear();
}

function isTyping(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
