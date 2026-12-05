import type { AircraftState } from '../physics/types';

/**
 * Checklists as data, renderer-free. Each item is a challenge and its response ("Flaps — UP").
 * An item with `done` ticks itself once the sim state has satisfied it for a moment
 * (`AUTO_HOLD_SECONDS`, so passing through a value does not count) while its list is
 * the active one (and stays ticked: "rotate at 55 KIAS" is a moment, not a state); the others
 * are ticked by the pilot. Items for systems the sim does not model yet (master switch,
 * magnetos, mixture) are manual until those systems exist (roadmap C3).
 */

/** What an automatic item can look at. */
export interface ChecklistContext {
  aircraft: AircraftState;
  parkingBrake: boolean;
  autopilotEngaged: boolean;
}

export interface ChecklistItem {
  challenge: string;
  response: string;
  /**
   * True when the item is done; missing: ticked by the pilot. `ticked` is the list's ticks so far,
   * for an item that only counts after an earlier one ("brake RELEASE" after "brake SET").
   */
  done?: (c: ChecklistContext, ticked: readonly boolean[]) => boolean;
}

export interface Checklist {
  id: string;
  title: string;
  kind: 'normal' | 'emergency';
  items: ChecklistItem[];
}

const KT = 0.514444;
const FT = 0.3048;
const DEG = Math.PI / 180;

const ias = (c: ChecklistContext) => c.aircraft.indicatedAirspeed / KT;
const inAir = (c: ChecklistContext) => c.aircraft.phase === 'air';
const onGround = (c: ChecklistContext) => c.aircraft.phase === 'ground';
const rpm = (c: ChecklistContext) => c.aircraft.engineRpm;
const between = (v: number, lo: number, hi: number) => v >= lo && v <= hi;

const parkingBrakeSet = (c: ChecklistContext) => c.parkingBrake;
const autopilotOff = (c: ChecklistContext) => !c.autopilotEngaged;
const trimTakeoff = (c: ChecklistContext) => Math.abs(c.aircraft.pitchTrim) < 0.06;
const flapsTakeoff = (c: ChecklistContext) => c.aircraft.flapsNotch <= 1;

/**
 * Cessna 172 normal procedures, from before engine start to securing the aircraft, in the order
 * they are flown. Speeds are the C172P's (rotate 55, climb 70–80, approach 65–75 flaps up and
 * 60–70 flaps down, best glide 65 KIAS).
 */
export const NORMAL_CHECKLISTS: Checklist[] = [
  {
    id: 'before-start',
    title: 'Before engine start',
    kind: 'normal',
    items: [
      { challenge: 'Preflight inspection', response: 'COMPLETE' },
      { challenge: 'Seats, belts', response: 'ADJUSTED, LOCKED' },
      { challenge: 'Fuel selector', response: 'BOTH' },
      { challenge: 'Brakes', response: 'TEST, SET', done: parkingBrakeSet },
      { challenge: 'Circuit breakers', response: 'CHECK IN' },
      { challenge: 'Avionics', response: 'OFF' },
    ],
  },
  {
    id: 'engine-start',
    title: 'Engine start',
    kind: 'normal',
    items: [
      { challenge: 'Mixture', response: 'RICH' },
      { challenge: 'Carburetor heat', response: 'COLD' },
      { challenge: 'Throttle', response: 'OPEN 1/4 INCH' },
      { challenge: 'Master switch', response: 'ON' },
      { challenge: 'Propeller area', response: 'CLEAR' },
      { challenge: 'Ignition', response: 'START, then BOTH', done: (c) => rpm(c) > 500 },
      { challenge: 'Oil pressure', response: 'CHECK' },
      { challenge: 'Avionics', response: 'ON' },
    ],
  },
  {
    id: 'before-takeoff',
    title: 'Before takeoff',
    kind: 'normal',
    items: [
      { challenge: 'Parking brake', response: 'SET', done: parkingBrakeSet },
      { challenge: 'Flight controls', response: 'FREE, CORRECT' },
      { challenge: 'Flight instruments', response: 'SET' },
      { challenge: 'Fuel selector', response: 'BOTH' },
      { challenge: 'Mixture', response: 'RICH' },
      { challenge: 'Elevator trim', response: 'TAKEOFF', done: trimTakeoff },
      { challenge: 'Throttle', response: '1,700 RPM', done: (c) => onGround(c) && c.aircraft.throttle > 0.1 && between(rpm(c), 1_600, 1_800) },
      { challenge: 'Magnetos', response: 'CHECK (125 RPM drop max)' },
      { challenge: 'Carburetor heat', response: 'CHECK' },
      { challenge: 'Throttle', response: '1,000 RPM', done: (c) => onGround(c) && between(c.aircraft.throttle, 0.01, 0.3) && between(rpm(c), 900, 1_100) },
      { challenge: 'Flaps', response: '0°–10°', done: flapsTakeoff },
      { challenge: 'Autopilot', response: 'OFF', done: autopilotOff },
      { challenge: 'Doors and windows', response: 'CLOSED, LOCKED' },
      { challenge: 'Parking brake', response: 'RELEASE', done: (c, ticked) => ticked[0] && !c.parkingBrake },
    ],
  },
  {
    id: 'takeoff',
    title: 'Takeoff',
    kind: 'normal',
    items: [
      { challenge: 'Flaps', response: '0°–10°', done: flapsTakeoff },
      { challenge: 'Throttle', response: 'FULL', done: (c) => c.aircraft.throttle > 0.95 },
      { challenge: 'Engine', response: '2,300 RPM MIN', done: (c) => rpm(c) > 2_250 },
      { challenge: 'Rotate', response: '55 KIAS', done: (c) => ias(c) >= 53 && c.aircraft.pitch > 3 * DEG },
      { challenge: 'Climb speed', response: '70–80 KIAS', done: (c) => inAir(c) && between(ias(c), 70, 80) },
      { challenge: 'Flaps', response: 'UP (above 200 ft)', done: (c) => inAir(c) && c.aircraft.flapsNotch === 0 && c.aircraft.altitudeAgl > 200 * FT },
    ],
  },
  {
    id: 'climb',
    title: 'Enroute climb',
    kind: 'normal',
    items: [
      { challenge: 'Airspeed', response: '70–85 KIAS', done: (c) => inAir(c) && between(ias(c), 70, 85) },
      { challenge: 'Throttle', response: 'FULL', done: (c) => c.aircraft.throttle > 0.95 },
      { challenge: 'Mixture', response: 'RICH (lean above 3,000 ft)' },
    ],
  },
  {
    id: 'cruise',
    title: 'Cruise',
    kind: 'normal',
    items: [
      { challenge: 'Power', response: '2,100–2,700 RPM', done: (c) => inAir(c) && between(rpm(c), 2_100, 2_700) },
      { challenge: 'Elevator trim', response: 'ADJUST (level)', done: (c) => inAir(c) && Math.abs(c.aircraft.verticalSpeed) < 100 * (FT / 60) },
      { challenge: 'Mixture', response: 'LEAN' },
    ],
  },
  {
    id: 'descent',
    title: 'Descent',
    kind: 'normal',
    items: [
      { challenge: 'Fuel selector', response: 'BOTH' },
      { challenge: 'Power', response: 'AS DESIRED', done: (c) => inAir(c) && c.aircraft.verticalSpeed < -200 * (FT / 60) },
      { challenge: 'Mixture', response: 'ENRICHEN' },
      { challenge: 'Carburetor heat', response: 'ON (as required)' },
    ],
  },
  {
    id: 'before-landing',
    title: 'Before landing',
    kind: 'normal',
    items: [
      { challenge: 'Seats, belts', response: 'SECURE' },
      { challenge: 'Fuel selector', response: 'BOTH' },
      { challenge: 'Mixture', response: 'RICH' },
      { challenge: 'Carburetor heat', response: 'ON' },
      { challenge: 'Autopilot', response: 'OFF', done: autopilotOff },
      { challenge: 'Landing light', response: 'ON' },
    ],
  },
  {
    id: 'landing',
    title: 'Normal landing',
    kind: 'normal',
    items: [
      { challenge: 'Airspeed (flaps up)', response: '65–75 KIAS', done: (c) => inAir(c) && c.aircraft.flapsNotch === 0 && between(ias(c), 65, 75) },
      { challenge: 'Flaps', response: 'AS DESIRED (below 85 KIAS)', done: (c) => inAir(c) && c.aircraft.flapsNotch >= 1 },
      { challenge: 'Airspeed (flaps down)', response: '60–70 KIAS', done: (c) => inAir(c) && c.aircraft.flapsNotch >= 2 && between(ias(c), 60, 70) },
      { challenge: 'Touchdown', response: 'MAIN WHEELS FIRST', done: (c) => onGround(c) && c.aircraft.lastTouchdownRate !== null },
      { challenge: 'Landing roll', response: 'LOWER NOSE WHEEL GENTLY' },
      { challenge: 'Braking', response: 'MINIMUM REQUIRED', done: (c) => onGround(c) && c.aircraft.groundSpeed < 10 * KT },
    ],
  },
  {
    id: 'after-landing',
    title: 'After landing',
    kind: 'normal',
    items: [
      { challenge: 'Flaps', response: 'UP', done: (c) => onGround(c) && c.aircraft.flapsNotch === 0 && c.aircraft.flapsDeg < 1 },
      { challenge: 'Carburetor heat', response: 'COLD' },
    ],
  },
  {
    id: 'securing',
    title: 'Securing the aircraft',
    kind: 'normal',
    items: [
      { challenge: 'Parking brake', response: 'SET', done: (c) => onGround(c) && c.parkingBrake },
      { challenge: 'Throttle', response: 'IDLE', done: (c) => c.aircraft.throttle < 0.05 },
      { challenge: 'Avionics', response: 'OFF' },
      { challenge: 'Mixture', response: 'IDLE CUT-OFF' },
      { challenge: 'Ignition', response: 'OFF' },
      { challenge: 'Master switch', response: 'OFF' },
      { challenge: 'Control lock', response: 'INSTALL' },
    ],
  },
];

/** Emergency procedures: memory items first, as in the handbook. */
export const EMERGENCY_CHECKLISTS: Checklist[] = [
  {
    id: 'engine-failure-takeoff-roll',
    title: 'Engine failure during takeoff roll',
    kind: 'emergency',
    items: [
      { challenge: 'Throttle', response: 'IDLE', done: (c) => c.aircraft.throttle < 0.05 },
      { challenge: 'Brakes', response: 'APPLY', done: (c) => c.aircraft.brakes > 0.5 },
      { challenge: 'Flaps', response: 'RETRACT', done: (c) => c.aircraft.flapsNotch === 0 },
      { challenge: 'Mixture', response: 'IDLE CUT-OFF' },
      { challenge: 'Ignition', response: 'OFF' },
      { challenge: 'Master switch', response: 'OFF' },
    ],
  },
  {
    id: 'engine-failure-after-takeoff',
    title: 'Engine failure after takeoff',
    kind: 'emergency',
    items: [
      { challenge: 'Airspeed', response: '65 KIAS (60 flaps down)', done: (c) => inAir(c) && between(ias(c), 58, 70) },
      { challenge: 'Mixture', response: 'IDLE CUT-OFF' },
      { challenge: 'Fuel shutoff valve', response: 'OFF' },
      { challenge: 'Ignition', response: 'OFF' },
      { challenge: 'Flaps', response: 'AS REQUIRED' },
      { challenge: 'Master switch', response: 'OFF' },
      { challenge: 'Land', response: 'STRAIGHT AHEAD (no turn back)', done: (c) => onGround(c) && c.aircraft.lastTouchdownRate !== null },
    ],
  },
  {
    id: 'engine-failure-flight',
    title: 'Engine failure in flight (restart)',
    kind: 'emergency',
    items: [
      { challenge: 'Airspeed', response: '65 KIAS (best glide)', done: (c) => inAir(c) && between(ias(c), 62, 68) },
      { challenge: 'Carburetor heat', response: 'ON' },
      { challenge: 'Fuel selector', response: 'BOTH' },
      { challenge: 'Mixture', response: 'RICH' },
      { challenge: 'Ignition', response: 'BOTH (START if the propeller stopped)' },
      { challenge: 'Primer', response: 'IN, LOCKED' },
    ],
  },
  {
    id: 'forced-landing',
    title: 'Emergency landing without engine power',
    kind: 'emergency',
    items: [
      { challenge: 'Airspeed', response: '65 KIAS (60 flaps down)', done: (c) => inAir(c) && between(ias(c), 58, 70) },
      { challenge: 'Mixture', response: 'IDLE CUT-OFF' },
      { challenge: 'Fuel shutoff valve', response: 'OFF' },
      { challenge: 'Ignition', response: 'OFF' },
      { challenge: 'Flaps', response: 'AS REQUIRED (30° recommended)', done: (c) => c.aircraft.flapsNotch >= 1 },
      { challenge: 'Master switch', response: 'OFF (when landing is assured)' },
      { challenge: 'Doors', response: 'UNLATCH before touchdown' },
      { challenge: 'Touchdown', response: 'SLIGHTLY TAIL LOW', done: (c) => onGround(c) && c.aircraft.lastTouchdownRate !== null },
      { challenge: 'Brakes', response: 'APPLY HEAVILY', done: (c) => onGround(c) && c.aircraft.lastTouchdownRate !== null && c.aircraft.brakes > 0.5 },
    ],
  },
  {
    id: 'engine-fire-flight',
    title: 'Engine fire in flight',
    kind: 'emergency',
    items: [
      { challenge: 'Mixture', response: 'IDLE CUT-OFF' },
      { challenge: 'Fuel shutoff valve', response: 'OFF' },
      { challenge: 'Master switch', response: 'OFF' },
      { challenge: 'Cabin heat and air', response: 'OFF (except overhead vents)' },
      { challenge: 'Airspeed', response: '100 KIAS (find a speed that puts the fire out)', done: (c) => inAir(c) && between(ias(c), 90, 110) },
      { challenge: 'Forced landing', response: 'EXECUTE' },
    ],
  },
];

export const ALL_CHECKLISTS: Checklist[] = [...NORMAL_CHECKLISTS, ...EMERGENCY_CHECKLISTS];
