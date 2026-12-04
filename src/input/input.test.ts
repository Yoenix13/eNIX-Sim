import { describe, expect, it } from 'vitest';
import { applyDeadzone, rampAxis } from './axes';
import { GamepadMapper, type GamepadLike } from './gamepad';
import { keyName } from './keyboard';

const pad = (axes: number[], pressed: number[] = [], mapping = 'standard'): GamepadLike => ({
  id: 'Test pad',
  mapping,
  axes,
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
});

describe('axes', () => {
  it('ignores stick noise and keeps full travel', () => {
    expect(applyDeadzone(0.05)).toBe(0);
    expect(applyDeadzone(-1)).toBe(-1);
    expect(applyDeadzone(0.54)).toBeCloseTo(0.5, 2);
  });

  it('ramps keyboard axes instead of jumping', () => {
    const after = rampAxis(0, 1, 0.1);
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(1);
    expect(rampAxis(0.5, 0, 1)).toBe(0);
  });
});

describe('keyName', () => {
  it('maps the numpad and letters', () => {
    expect(keyName({ key: '+', code: 'NumpadAdd' })).toBe('+');
    expect(keyName({ key: 'Q', code: 'KeyQ' })).toBe('q');
    expect(keyName({ key: 'PageUp', code: 'PageUp' })).toBe('PageUp');
  });

  it('reads numpad 7 / 1 as Home / End (trim) with Num Lock on or off', () => {
    expect(keyName({ key: '7', code: 'Numpad7' })).toBe('Home');
    expect(keyName({ key: 'End', code: 'Numpad1' })).toBe('End');
    expect(keyName({ key: '7', code: 'Digit7' })).toBe('7');
  });
});

describe('GamepadMapper', () => {
  it('reads a standard gamepad', () => {
    const m = new GamepadMapper();
    const r = m.read(pad([0.5, 1, -1, 0], [0, 5]));
    expect(r.roll).toBeGreaterThan(0.4);
    expect(r.pitch).toBe(1); // stick pulled back = nose up
    expect(r.yaw).toBe(-1);
    expect(r.brakes).toBe(true);
    expect(r.actions).toEqual(['flapsDown']);
  });

  it('trims with the D-pad: down = nose up, up = nose down, held', () => {
    const m = new GamepadMapper();
    expect(m.read(pad([0, 0, 0, 0], [13])).trim).toBe(1);
    expect(m.read(pad([0, 0, 0, 0], [13])).trim).toBe(1); // keeps going while held
    expect(m.read(pad([0, 0, 0, 0], [12])).trim).toBe(-1);
    expect(m.read(pad([0, 0, 0, 0], [])).trim).toBe(0);
  });

  it('fires a button action only once per press', () => {
    const m = new GamepadMapper();
    expect(m.read(pad([0, 0, 0, 0], [3])).actions).toEqual(['cycleCamera']);
    expect(m.read(pad([0, 0, 0, 0], [3])).actions).toEqual([]);
    expect(m.read(pad([0, 0, 0, 0], [])).actions).toEqual([]);
    expect(m.read(pad([0, 0, 0, 0], [3])).actions).toEqual(['cycleCamera']);
  });

  it('returns null for centered sticks so the keyboard keeps control', () => {
    const r = new GamepadMapper().read(pad([0.01, -0.02, 0, 0]));
    expect(r.pitch).toBeNull();
    expect(r.roll).toBeNull();
  });

  it('only takes the joystick throttle once the lever moves', () => {
    const m = new GamepadMapper();
    expect(m.read(pad([0, 0, 1, 0], [], '')).throttle).toBeNull();
    expect(m.read(pad([0, 0, -1, 0], [], '')).throttle).toBe(1);
  });
});
