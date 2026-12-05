import { describe, expect, it } from 'vitest';
import type { AircraftState } from '../physics/types';
import { NEUTRAL_SURFACES } from '../physics/types';
import { ALL_CHECKLISTS, EMERGENCY_CHECKLISTS, NORMAL_CHECKLISTS, type ChecklistContext } from './checklists';
import { ChecklistRunner, firstChecklist } from './ChecklistRunner';

const KT = 0.514444;
const FT = 0.3048;
const DEG = Math.PI / 180;

const aircraft = (over: Partial<AircraftState> = {}): AircraftState => ({
  latitude: 0, longitude: 0, height: 200, altitudeMsl: 200, altitudeAgl: 0, heading: 0, pitch: 0, roll: 0,
  indicatedAirspeed: 0, trueAirspeed: 0, groundSpeed: 0, verticalSpeed: 0, alpha: 0, beta: 0, throttle: 0,
  flapsDeg: 0, flapsNotch: 0, pitchTrim: 0, brakes: 0, engineRpm: 700, phase: 'ground', stallWarning: false,
  lastTouchdownRate: null, surfaces: NEUTRAL_SURFACES, ...over,
});
/** The aircraft staying in that state for 2 s (automatic items need 1.5 s). */
const hold = (run: ChecklistRunner, c: ChecklistContext) => {
  for (let k = 0; k < 20; k++) run.update(c, 0.1);
};
const ctx = (a: Partial<AircraftState> = {}, over: Partial<ChecklistContext> = {}): ChecklistContext => ({
  aircraft: aircraft(a), parkingBrake: false, autopilotEngaged: false, ...over,
});

describe('checklists', () => {
  it('have unique ids, and every item a challenge and a response', () => {
    const ids = ALL_CHECKLISTS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const list of ALL_CHECKLISTS) {
      expect(list.items.length).toBeGreaterThan(1);
      for (const item of list.items) {
        expect(item.challenge.length).toBeGreaterThan(2);
        expect(item.response.length).toBeGreaterThan(1);
      }
    }
    expect(NORMAL_CHECKLISTS.every((c) => c.kind === 'normal')).toBe(true);
    expect(EMERGENCY_CHECKLISTS.every((c) => c.kind === 'emergency')).toBe(true);
  });

  it('runs the before-takeoff list by itself during a run-up, in order', () => {
    const run = new ChecklistRunner('before-takeoff');
    const items = run.active.items;
    const tick = () => run.snapshot().checked;
    // Lined up with the brake off: "RELEASE" waits until the brake has been set first.
    hold(run, ctx({ engineRpm: 700 }));
    expect(tick()[items.length - 1]).toBe(false);
    hold(run, ctx({ engineRpm: 700 }, { parkingBrake: true }));
    expect(tick()[0]).toBe(true); // parking brake set
    expect(tick()[items.findIndex((i) => i.response === 'TAKEOFF')]).toBe(true); // trim at the mark
    expect(tick()[items.length - 1]).toBe(false); // not released yet
    hold(run, ctx({ engineRpm: 1_700, throttle: 0.3 }, { parkingBrake: true }));
    expect(tick()[items.findIndex((i) => i.response === '1,700 RPM')]).toBe(true);
    hold(run, ctx({ engineRpm: 1_000, throttle: 0.1 }, { parkingBrake: true }));
    expect(tick()[items.findIndex((i) => i.response === '1,000 RPM')]).toBe(true);
    // Releasing the brake ticks the last item; the first stays ticked.
    hold(run, ctx({ engineRpm: 1_000, throttle: 0.1 }, { parkingBrake: false }));
    expect(tick()[0]).toBe(true);
    expect(tick()[items.length - 1]).toBe(true);
    // The manual items are left for the pilot.
    expect(tick().filter((t) => !t).length).toBe(items.filter((i) => !i.done).length);
    expect(run.snapshot().nextId).toBe('takeoff');
  });

  it('ticks the takeoff as it is flown', () => {
    const run = new ChecklistRunner('takeoff');
    hold(run, ctx({ throttle: 1, engineRpm: 2_350 }));
    hold(run, ctx({ throttle: 1, engineRpm: 2_400, indicatedAirspeed: 56 * KT, pitch: 6 * DEG }));
    hold(run, ctx({ phase: 'air', throttle: 1, indicatedAirspeed: 74 * KT, altitudeAgl: 300 * FT }));
    expect(run.snapshot().checked).toEqual([true, true, true, true, true, true]);
  });

  it('only ticks the active list, and lets the pilot tick and untick', () => {
    const run = new ChecklistRunner('before-takeoff');
    hold(run, ctx({ throttle: 0 }, { parkingBrake: true }));
    expect(run.snapshot().done.securing ?? 0).toBe(0); // "Throttle — IDLE" there is not ticked
    run.toggle(1);
    expect(run.snapshot().checked[1]).toBe(true);
    run.toggle(1);
    expect(run.snapshot().checked[1]).toBe(false);
    run.checkNext();
    expect(run.snapshot().checked[1]).toBe(true); // the first unticked item
    const v = run.version;
    run.select('securing');
    expect(run.version).toBeGreaterThan(v);
    expect(run.snapshot().done['before-takeoff']).toBeGreaterThan(2);
    run.resetAll('before-start');
    expect(run.snapshot()).toMatchObject({ activeId: 'before-start', done: {} });
    expect(run.snapshot().nextId).toBe('engine-start');
    run.select('forced-landing');
    expect(run.snapshot().nextId).toBeNull();
  });

  it('does not tick an item the aircraft only passes through', () => {
    const run = new ChecklistRunner('before-takeoff');
    const i = run.active.items.findIndex((it) => it.response === '1,700 RPM');
    for (let k = 0; k < 10; k++) run.update(ctx({ throttle: 0.4, engineRpm: 1_700 }), 0.1);
    run.update(ctx({ throttle: 0.4, engineRpm: 1_900 }), 0.1);
    for (let k = 0; k < 10; k++) run.update(ctx({ throttle: 0.4, engineRpm: 1_700 }), 0.1);
    expect(run.snapshot().checked[i]).toBe(false);
    // Idle after a start spins down through 1,700 RPM with the throttle closed: not a run-up.
    hold(run, ctx({ throttle: 0, engineRpm: 1_700 }));
    expect(run.snapshot().checked[i]).toBe(false);
  });

  it('picks the first list from the start', () => {
    expect(firstChecklist({ parked: true }, false)).toBe('before-start');
    expect(firstChecklist({}, false)).toBe('before-takeoff');
    expect(firstChecklist({ air: { airspeed: 41 } }, true)).toBe('before-landing');
    expect(firstChecklist({ air: { airspeed: 51 } }, false)).toBe('cruise');
  });

  it('ticks a landing from the approach to the end of the roll', () => {
    const run = new ChecklistRunner('landing');
    hold(run, ctx({ phase: 'air', indicatedAirspeed: 70 * KT, altitudeAgl: 300 * FT }));
    hold(run, ctx({ phase: 'air', flapsNotch: 2, indicatedAirspeed: 65 * KT }));
    hold(run, ctx({ phase: 'ground', flapsNotch: 2, lastTouchdownRate: 1, groundSpeed: 25 }));
    hold(run, ctx({ phase: 'ground', flapsNotch: 2, lastTouchdownRate: 1, groundSpeed: 3 }));
    expect(run.snapshot().checked).toEqual([true, true, true, true, false, true]);
  });
});
