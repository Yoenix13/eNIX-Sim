# eNIX Sim

A realistic flight simulator that runs in the browser, by **YOENIX Labs**.
The world is the real Earth (CesiumJS: Cesium World Terrain + satellite imagery); the first
aircraft is a Cessna 172 starting on runway 35R at Casablanca Mohammed V (GMMN).
Sister project: **SkyBrief** (live air traffic and weather). eNIX Sim shares its look and,
in phase 7, its data.

## Stack

- **React 19 + TypeScript + Vite** for the app and UI.
- **CesiumJS** for the 3D globe, terrain, imagery, the aircraft model and the camera.
- **JSBSim 1.3.3** (C++, LGPL-2.1) compiled to WebAssembly with Emscripten for flight physics,
  flying JSBSim's official `c172p`. The simple phase 1 model stays as a fallback (`?fm=simple`).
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
npm run jsbsim:build        # rebuild public/jsbsim/ (needs the Emscripten SDK activated)
```

`public/jsbsim/` (jsbsim.mjs, .wasm, .data) is a build output that is committed so Vercel needs
no C++ toolchain. Never edit it by hand: change `native/jsbsim/bridge.cpp` or
`scripts/build-jsbsim.sh` and rebuild. The JSBSim source is cached in `.cache/` (git-ignored).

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
    createFlightModel.ts picks JSBSim (default) or the simple model; falls back if JSBSim fails
    jsbsim/              JSBSim adapter: module.ts (wasm loader), JSBSimFlightModel.ts
    SimpleFlightModel.ts phase 1 six-degrees-of-freedom model (fallback, ?fm=simple)
    c172.ts              Cessna 172 numbers
    atmosphere.ts, math.ts
  input/                 keyboard + Gamepad API → ControlInputs and SimActions
  aircraft/              glTF model in the scene, physics state → Cesium position/orientation
  camera/                chase / cockpit / tower cameras
  world/                 Cesium viewer, Scenery.ts (World Terrain + OSM Buildings with autogen.ts
                         facades, or Google Photorealistic 3D Tiles; ground height for physics), graphicsSettings.ts (presets,
                         saved choice), airports and runways, terrain sampling
  ui/                    React components (HUD, help, brand, camera bar, notices)
public/models/c172.glb   placeholder aircraft (see public/models/README.md)
public/jsbsim/           JSBSim WebAssembly build (generated, committed)
native/jsbsim/bridge.cpp C++ bridge exposed to JavaScript with embind
scripts/                 build-placeholder-model.mjs, build-jsbsim.sh (also applies the c172p tuning)
docs/flight-model-tuning.md  c172p tuning, rigging and trim, with the POH comparison
```

## Code style

- TypeScript `strict`; no `any`. Prefer small modules with one job.
- **SI units inside physics** (m, s, rad, N, kg). Convert to kt / ft / fpm only in `ui/format.ts`.
- Physics frames: NED world (north, east, down) and body (x nose, y right wing, z belly).
  Heading is true, 0 = north, clockwise, in radians.
- The flight model only talks to the rest of the app through `FlightModel` in `physics/types.ts`.
  Keep it that way so JSBSim can replace it.
- Physics runs in fixed `PHYSICS_STEP` (1/120 s) steps, never with the raw frame time.
- JSBSim works in feet, knots and the center of gravity; `JSBSimFlightModel` converts to SI and to
  the point under the main wheels (the 3D model's origin). Sign traps: JSBSim's elevator command is
  negative for stick back, and its rudder command is positive for nose LEFT (nose-wheel steering is
  positive right). Tests in `JSBSimFlightModel.test.ts` pin these; keep them.
- Elevator trim: `ControlInputs.pitchTrim` (-1 nose down … +1 nose up, 0 = takeoff mark) becomes
  JSBSim's `fcs/pitch-trim-cmd-norm` = -pitchTrim × 0.4 (positive is nose DOWN in JSBSim). The
  c172p's fixed aileron and rudder tabs are constants in `JSBSimFlightModel` (`AILERON_TAB`,
  `RUDDER_TAB`), written to JSBSim's roll/yaw trim every step. The 172 has no cockpit aileron or
  rudder trim: do not add one.
- The c172p is tuned against the C172P POH at build time (`scripts/build-jsbsim.sh` step 3b:
  CDo 0.052, prop cp_factor 1.16 / ct_factor 1.20). `src/physics/jsbsim/poh.test.ts` checks static RPM,
  takeoff roll, climb, top speed and stall speeds; see `docs/flight-model-tuning.md`.
- JSBSim trap: an air start right after a standing start must point `ic/u-fps` forward before
  `ic/vc-kts`, or JSBSim scales a zero velocity and flies tail first (`reset` does this).
- Scenery: default "3D city" = World Terrain + Cesium OSM Buildings with the autogen facade
  `CustomShader` (`world/autogen.ts`: windows/floors/roofs computed relative to a local origin
  passed in eye coordinates every frame, because float32 cannot hold ECEF positions; off on Low).
  Google Photorealistic 3D Tiles has NO coverage in Morocco, so it is optional, not the default.
  Google photoreal hides Cesium's globe (the Google tiles include the ground). The physics
  ground comes from `Scenery.groundHeight` (tileset `getHeight` with `enableCollision`, or the
  globe), sampled once per frame, never per physics step. Spawn heights use
  `scene.sampleHeightMostDetailed`. Google requires its on-screen credits: never hide them.
- Heights are above the WGS84 ellipsoid everywhere (Cesium and JSBSim agree). Sea-level altitude is
  derived with the geoid offset measured at the runway. Ground height under the wheels comes from
  Cesium's drawn tiles, smoothed on the ground (`world/terrain.ts`).
- Anything that runs every frame lives outside React. React only renders snapshots.
- Comments explain *why* and the physics, in plain English. Keep names descriptive.
- Pure logic gets a `*.test.ts` next to it. Run `npm test` and `npm run typecheck` before committing.
- UI follows SkyBrief: dark glass panels, cyan (`--cyan`) for live values, amber for selected/caution,
  red for warnings, uppercase spaced labels, monospace numbers. Reuse the CSS variables in `styles.css`.

## Roadmap (8 phases)

1. **World** (done): Cesium globe with terrain and imagery, C172 placeholder on GMMN 35R,
   simple physics, keyboard + gamepad, chase / cockpit / tower cameras, HUD, help panel.
2. **JSBSim flight physics** (done): JSBSim compiled to WebAssembly, official c172p model
   behind the `FlightModel` interface, ground reactions from JSBSim's gear model.
   c172p tuned to the C172P POH (within ~7 %), ground-adjustable tabs rigged for cruise, elevator
   trim (Home/End, D-pad). Known: full throttle in level flight over-revs (~2,830 RPM), as the real
   fixed-pitch engine does.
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
8. **Polish** (graphics started early: autogen 3D city, optional Google photoreal, Low/High/Ultra presets, shadows): sound, more airports and aircraft, settings and key remapping, saved flights,
   performance tuning, mobile/touch support.
