# eNIX Sim

A realistic flight simulator that runs in the browser, by **YOENIX Labs**.
The world is the real Earth (CesiumJS: Cesium World Terrain + satellite imagery); the first
aircraft is a Cessna 172 starting on runway 35R at Casablanca Mohammed V (GMMN).
Sister project: **SkyBrief** (live air traffic and weather). eNIX Sim shares its look and,
in phase 7, its data.

## Stack

- **React 19 + TypeScript + Vite** for the app and UI.
- **CesiumJS** for the 3D globe, terrain, imagery, the aircraft model and the camera.
- **Vitest** for unit tests (physics, input, formatting run in Node, no browser).
- No state library: the simulator publishes snapshots to a tiny store (`src/sim/telemetry.ts`)
  that React reads with `useSyncExternalStore`.

## Commands

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run typecheck
npm run build      # typecheck + production build in dist/
npm run model:placeholder   # rebuild public/models/c172.glb
```

The Cesium ion token comes from `VITE_CESIUM_ION_TOKEN` in `.env.local` (git-ignored).
**Never hard-code a token or commit one.** Without a token the sim still runs on a plain globe.

## Layout

```
src/
  config.ts              settings: token (from env), model URL, physics step
  App.tsx                full-screen globe + UI overlays; starts/stops the simulator
  sim/Simulator.ts       game loop: input → physics (fixed steps) → model → camera → HUD
  sim/telemetry.ts       store between the loop (every frame) and React (20 Hz)
  physics/               flight model: NO Cesium, NO DOM imports allowed here
    types.ts             FlightModel interface + ControlInputs / AircraftState / Environment
    SimpleFlightModel.ts phase 1 six-degrees-of-freedom model
    c172.ts              Cessna 172 numbers
    atmosphere.ts, math.ts
  input/                 keyboard + Gamepad API → ControlInputs and SimActions
  aircraft/              glTF model in the scene, physics state → Cesium position/orientation
  camera/                chase / cockpit / tower cameras
  world/                 Cesium viewer, airports and runways, terrain sampling
  ui/                    React components (HUD, help, brand, camera bar, notices)
public/models/c172.glb   placeholder aircraft (see public/models/README.md)
scripts/                 build-placeholder-model.mjs
```

## Code style

- TypeScript `strict`; no `any`. Prefer small modules with one job.
- **SI units inside physics** (m, s, rad, N, kg). Convert to kt / ft / fpm only in `ui/format.ts`.
- Physics frames: NED world (north, east, down) and body (x nose, y right wing, z belly).
  Heading is true, 0 = north, clockwise, in radians.
- The flight model only talks to the rest of the app through `FlightModel` in `physics/types.ts`.
  Keep it that way so JSBSim can replace it.
- Physics runs in fixed `PHYSICS_STEP` (1/120 s) steps, never with the raw frame time.
- Anything that runs every frame lives outside React. React only renders snapshots.
- Comments explain *why* and the physics, in plain English. Keep names descriptive.
- Pure logic gets a `*.test.ts` next to it. Run `npm test` and `npm run typecheck` before committing.
- UI follows SkyBrief: dark glass panels, cyan (`--cyan`) for live values, amber for selected/caution,
  red for warnings, uppercase spaced labels, monospace numbers. Reuse the CSS variables in `styles.css`.

## Roadmap (8 phases)

1. **World** (done): Cesium globe with terrain and imagery, C172 placeholder on GMMN 35R,
   simple physics, keyboard + gamepad, chase / cockpit / tower cameras, HUD, help panel.
2. **JSBSim flight physics**: compile JSBSim to WebAssembly, run the official c172p model
   behind the `FlightModel` interface, ground reactions from JSBSim's gear model.
3. **Moving control surfaces**: real C172 glTF model with ailerons, elevator, rudder, flaps,
   propeller and wheels animated from the flight model.
4. **Cockpit instruments**: 3D cockpit with the six-pack (airspeed, attitude, altimeter,
   turn coordinator, heading, VSI), tachometer and engine gauges.
5. **Working switches**: master, magnetos and starter, fuel selector, mixture, carb heat,
   lights, parking brake; clickable in the cockpit.
6. **Navigation and radios**: COM/NAV radios, VOR and ILS with CDI/glideslope, ADF, GPS
   flight plan, ATIS for GMMN.
7. **SkyBrief integration**: real METAR weather (wind, visibility, clouds, QNH) and live
   ADS-B traffic from SkyBrief shown around you.
8. **Polish**: sound, more airports and aircraft, settings and key remapping, saved flights,
   performance tuning, mobile/touch support.
