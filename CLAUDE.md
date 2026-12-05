# eNIX Sim

A realistic flight simulator that runs in the browser, by **YOENIX Labs**.
Two worlds behind one `WorldRenderer` interface: **Virtual** (default; our own offline world drawn
with Babylon.js: eNIX Island, a 60 km generated island with a mountain, hills, a river and the sea) and **Real world** (the real Earth:
CesiumJS, Cesium World Terrain + satellite imagery). The first aircraft is a Cessna 172 starting on
runway 27 at eNIX International (ENXI) in the Virtual world, or 35R at Casablanca Mohammed V (GMMN)
in the Real world.
Sister project: **SkyBrief** (live air traffic and weather). eNIX Sim shares its look and,
in phase 7, its data.

## Stack

- **React 19 + TypeScript + Vite** for the app and UI.
- **Babylon.js** (`@babylonjs/core`, `@babylonjs/loaders` for the glb) for the Virtual world.
- **CesiumJS** for the Real world: the 3D globe, terrain, imagery, the aircraft model and the camera.
- Each renderer is loaded with a dynamic import, only for its world (separate `babylon` and
  `cesium` chunks; `vite.config.ts` keeps Vite's preload helper out of them so neither loads eagerly).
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
npm run model:c172          # rebuild public/models/c172.glb (model:placeholder is an alias)
npm run island:build        # rebuild public/worlds/enix-island/ (eNIX Island's heightmap, ~8 s)
npm run jsbsim:build        # rebuild public/jsbsim/ (needs the Emscripten SDK activated)
npm run unreal:export       # eNIX Island for Unreal Engine → exports/unreal/ (git-ignored, ~5 s)
npm run map:build           # rebuild public/worlds/enix-island/map.png (the moving map's relief)
```

`public/jsbsim/` (jsbsim.mjs, .wasm, .data) is a build output that is committed so Vercel needs
no C++ toolchain. Never edit it by hand: change `native/jsbsim/bridge.cpp` or
`scripts/build-jsbsim.sh` and rebuild. The JSBSim source is cached in `.cache/` (git-ignored).

The Cesium ion token comes from `VITE_CESIUM_ION_TOKEN` in `.env.local` (git-ignored).
**Never hard-code a token or commit one.** Without a token the Real world still runs on a plain
globe; the Virtual world never needs one.

## Layout

```
src/
  config.ts              settings: token (from env), model URL, physics step
  App.tsx                picks the world (?world= or saved), creates its renderer, UI overlays, starts/stops the simulator
  sim/Simulator.ts       game loop: input → physics (fixed steps) → model → camera → HUD; talks only to WorldRenderer
  sim/telemetry.ts       store between the loop (every frame) and React (20 Hz)
  physics/               flight model: NO Cesium, NO DOM imports allowed here
    types.ts             FlightModel interface + ControlInputs / AircraftState / Environment
    createFlightModel.ts picks JSBSim (default) or the simple model; falls back if JSBSim fails
    jsbsim/              JSBSim adapter: module.ts (wasm loader), JSBSimFlightModel.ts
    SimpleFlightModel.ts phase 1 six-degrees-of-freedom model (fallback, ?fm=simple)
    c172.ts              Cessna 172 numbers
    atmosphere.ts, math.ts
  input/                 keyboard + Gamepad API → ControlInputs and SimActions
  checklists/            checklists.ts (C172 normal and emergency procedures as data, AUTO items
                         as conditions on the sim state), ChecklistRunner.ts (ticks, 1.5 s hold)
  autopilot/             Autopilot.ts: KAP 140-style two-axis autopilot (ROL/HDG, VS/ALT, ARM,
                         auto-trim); renderer-free, flown against JSBSim in autopilot.test.ts
  aircraft/              surfaces.ts: node contract, state → node angles (renderer-free, tested); modelContract.test.ts
  camera/                cameraModes.ts (views, FOVs, pilot eye, tower zoom), chaseOrbit.ts (chase swing,
                         orbit, zoom); renderer-free, shared by both worlds
  world/                 WorldRenderer.ts (the interface), createWorldRenderer.ts (lazy import per world),
                         worldSelection.ts (?world=, reload URL), graphicsSettings.ts (world, scenery,
                         presets, saved choice), airports.ts, terrain.ts (ground-height smoothing),
                         startPosition.ts (airport per world, ?spawn= runway or stand)
    real/                Cesium only: RealWorldRenderer, createViewer, cesiumBase, Scenery.ts (World
                         Terrain + OSM Buildings with autogen.ts facades, or Google Photorealistic 3D
                         Tiles; ground height for physics), runwayOverlay, terrainSampling,
                         CameraController, AircraftModel, placement (physics state → Cesium matrices)
    island/              eNIX Island, renderer-free: generateIsland.ts (seeded generator, noise, file
                         format; no imports so Node runs it), IslandTerrain (heightAt on the drawn
                         triangles, normals), landcover.ts (grass/rock/sand/farm weights),
                         terrainMesh.ts (chunks, LOD, skirts), loadIsland.ts (fetch + gunzip),
                         airports/enxi.json (ENXI layout), airportLayout.ts (file format, grid →
                         map → degrees, Airport, stands), enxi.ts, airportGeometry.ts (pavement and
                         ICAO markings as triangles by layer), paintFont.ts (painted numerals),
                         airportGraph.ts (runway frames, taxiway edges, holds), airportLights.ts
                         (every light: colour, beam, PAPI angle, flash), airportSigns.ts, windsock.ts,
                         airportBuildings.ts (terminal, jet bridges, hangars, fuel, tower as
                         solids by material; their flat shadows for a sun direction),
                         airports/enxh.json, enxm.json, islandAirports.ts (every island airport),
                         groundSurface.ts (paved or grass at a point), trees.ts (tree
                         placement per 1 km cell, river mask), treeModels.ts (low-poly tree shapes),
                         unrealExport.ts (Landscape heightmap, layer weights, manifest in Unreal's
                         axes: X east, Y south, Z up, cm)
    virtual/             Babylon.js only: VirtualWorldRenderer (island, runways, sun shadows,
                         HDR pipeline with ACES + MSAA/FXAA), VirtualSky (scattering sky, sky IBL, sun,
                         haze), VirtualTerrain (chunks + splat shader), VirtualWater (sea + river),
                         terrainTextures (canvas-painted textures), VirtualAirport (one mesh per
                         surface layer), VirtualAirportLights (GL points shader), VirtualAirportFixtures
                         (sign atlas, PAPI boxes, wind cones), VirtualAirportBuildings (one
                         mesh per material, canvas textures, shadow decals), VirtualForest (tree
                         cells as thin instances), VirtualAircraft, VirtualCamera;
                         renderer-free: localFrame.ts (lat/lon →
                         flat scene), sun.ts (sun direction and colour)
  map/                   moving map, renderer-free: projection.ts (lat/lon ↔ local meters),
                         flightTrack.ts (recorder, takeoff/landing events, GPX/KML/CSV),
                         mapView.ts (zoom, pan, scale bar, altitude colours), mapData.ts
                         (airports per world), drawMap.ts (canvas 2D drawing)
  ui/                    React components (HUD, help, brand, start panel, camera bar, notices,
                         MapPanel: full map on M, mini map on N)
public/models/c172.glb   Cessna 172 generated by scripts/build-c172-model.mjs (see public/models/README.md)
public/jsbsim/           JSBSim WebAssembly build (generated, committed)
public/worlds/enix-island/  eNIX Island heightmap + river (generated by scripts/build-island.ts, committed)
native/jsbsim/bridge.cpp C++ bridge exposed to JavaScript with embind
scripts/                 build-c172-model.mjs, build-map.mjs (island relief map), png.mjs (PNG writer), build-jsbsim.sh (also applies the c172p tuning),
                         build-island.ts (eNIX Island)
docs/flight-model-tuning.md  c172p tuning, rigging and trim, with the POH comparison
```

## Code style

- TypeScript `strict`; no `any`. Prefer small modules with one job.
- **SI units inside physics** (m, s, rad, N, kg). Convert to kt / ft / fpm only in `ui/format.ts`.
- Physics frames: NED world (north, east, down) and body (x nose, y right wing, z belly).
  Heading is true, 0 = north, clockwise, in radians.
- The flight model only talks to the rest of the app through `FlightModel` in `physics/types.ts`.
  Keep it that way so JSBSim can replace it.
- The simulator only talks to the 3D world through `WorldRenderer` in `world/WorldRenderer.ts`.
  Never import `cesium` outside `world/real/` or `@babylonjs/*` outside `world/virtual/`: that would
  pull the library into the main bundle (after `npm run build`, the `index` chunk must not import
  the `cesium` or `babylon` chunk). Shared camera and aircraft logic stays renderer-free.
- World choice: `GraphicsSettings.world` ('virtual' | 'real', default virtual), saved under
  `enix-sim.graphics.v2` (older entries without `world` stay valid). `?world=` overrides it for the
  visit. Switching world in the Graphics panel saves it and reloads the page without `?world=`.
- Virtual world scene: Babylon.js in right-handed mode with Y up (like glTF, so the glb loads with no
  axis flips): x east, y up, z south, flat and tangent at `ISLAND.origin` at sea level (`LocalFrame`),
  so scene x = map east, z = −map north, y = height above sea level (no geoid offset in this world).
- eNIX Island: the heightmap is generated at build time (`npm run island:build`) and committed;
  `island.test.ts` fails if the files no longer match the generator. The airport plateau is flat at
  exactly the start runway's elevation (656 ft). Physics ground = `IslandTerrain.heightAt` (or the
  sea surface, 0), on the SAME triangles as the full-detail mesh (each cell split NW–SE). Terrain
  indices are clockwise seen from above: Babylon's front faces, even in right-handed mode (the
  other order showed only the underside). Chunks: 16 × 16 of 128 cells, LOD steps 1–16 by distance,
  skirts hide the cracks, rebuilt within a 3 ms budget per frame. Never use `.clone()` on a
  DynamicTexture (the clone is never drawn and the material never becomes ready). Keep big ground
  planes subdivided: kilometer-wide triangles break depth interpolation.
- Virtual-world airports are JSON files on an "airport grid" (x along `grid.headingDeg`, y to its
  LEFT, meters, placed on the island map); `airportGeometry.ts` turns one into triangles per layer
  (shoulder, taxiway, apron, runway, rubber, white, yellow) that `VirtualAirport` draws with
  growing polygon offsets (centimeter lifts alone z-fight kilometers away). Runway designations
  must match the magnetic heading (true + 1.5° at ENXI; tested). The Virtual world starts at ENXI
  (runway 27 by default), the Real world at GMMN 35R; `?airport=` picks another airport of the
  world (`START_AIRPORTS` in `startPosition.ts`), `?spawn=` a runway or `standN`; the Start panel
  (click Position) writes those and reloads.
- Small airfields (A5): ENXH (grass strip) and ENXM (altiport, runway climbing 10 %). Their ground
  is graded by the generator (`ISLAND.airfields`: a strip along the airport grid's heading, with
  a height profile in feet); `islandAirports.test.ts` checks every runway lies on the heightmap
  at its published (threshold) elevations, stands on level ground, buildings off the strips, and
  that the tower view (or a `kind: 'viewpoint'` spot at a field without a tower) sees every stand
  and runway end. Airport files can say `lit: false` (no lights), `surface: 'grass'` on runways,
  taxiways and aprons (grass layer, no paint, white edge markers), `thresholdElevationsFt` for a
  sloped runway. A line-up on a runway steeper than 3 % starts with the parking brake set.
- Ground under the wheels: `WorldRenderer.groundDetail` gives the slope and the surface
  (`island/groundSurface.ts`: paved on the drawn pavement triangles, grass elsewhere), passed to
  the flight model in `Environment`. JSBSim rolls on a plane tilted to that slope: our
  `SlopedGround` callback in `native/jsbsim/bridge.cpp` (`setGroundPlane`); grass sets JSBSim's
  `ground/rolling_friction-factor` 4 and `static-friction-factor` 0.7 (`ground.test.ts`).
- Forests (A6a): `forestAt` (landcover.ts) is the one source of truth: the terrain paints a canopy
  colour from it (`forest` vertex attribute) and `trees.ts` grows 3D trees with it as their
  probability, so both always agree. `airportClearance` keeps trees off every airport and its
  approach funnels (tested). `VirtualForest` draws 1 km cells as thin instances, one mesh per
  cell, shape and level of detail. Each of those meshes needs its OWN vertex data: meshes made
  with `Mesh.clone()` or sharing one `Geometry` drew none of their thin instances. A camera jump
  of over 1 km builds every cell in range at once; otherwise one cell per 4 ms of frame budget.
- Airport lights are GL points (`VirtualAirportLights`): the vertex shader does the beam, the PAPI
  colour (white above the unit's angle), flashing and haze, and pulls each point towards the
  camera so in-pavement lights beat the asphalt's polygon offset. GLSL comments must not sit on
  the same line as declarations (Babylon's shader processor broke on one). Sign faces need their
  own polygon offset in front of the sign body, or half of each face disappears.
- Airport buildings come from the JSON's `buildings` list and `tower` (grid x, y, size); tests keep
  them clear of runways and taxiways and keep the tower cab's line of sight to every stand. Their
  shadows are flat decal polygons (each part's hull along the sun) drawn with depth LESS and depth
  write, so overlapping shadows darken a pixel once. Spawns at a stand set the parking brake
  (`SpawnPoint.parked`): at idle the c172p creeps at 5–7 kt.
- Virtual world look: HDR rendering, tone mapped ONCE by the `DefaultRenderingPipeline` (ACES). The
  SkyMaterial runs with `rawHdrOutput` (no tone map of its own) and `luminance` 0.1 as a plain gain;
  the same sky is rendered once into a reflection probe that is `scene.environmentTexture` (image
  based lighting for every PBR material). Haze thins with the camera's height. The sky box writes
  depth, so it is 100 km across: anything
  outside it is hidden (a 1 km box hid the tower view). The sun's shadow map is a fixed ±14 m box that
  follows the aircraft. `sim/fpsMeter.ts` feeds the FPS readout in the Brand bar: check it whenever
  you add rendering work (the software GPU in the cloud is ~100× slower than a real one: compare
  against the previous version there, not against 60 fps).
- Physics runs in fixed `PHYSICS_STEP` (1/120 s) steps, never with the raw frame time.
- JSBSim works in feet, knots and the center of gravity; `JSBSimFlightModel` converts to SI and to
  the point under the main wheels (the 3D model's origin). Sign traps: JSBSim's elevator command is
  negative for stick back, and its rudder command is positive for nose LEFT (nose-wheel steering is
  positive right). Tests in `JSBSimFlightModel.test.ts` pin these; keep them.
- 3D model node contract (`public/models/README.md`): origin on the ground under the main
  wheels, +Y up, +Z nose, +X left wing. Animated nodes `aileron_left`, `aileron_right`,
  `flap_left`, `flap_right`, `elevator`, `rudder`, `nose_gear` (parent of `wheel_nose`),
  `wheel_left`, `wheel_right`, `propeller`, each turning about its LOCAL X axis on its hinge line;
  positive = trailing edge down (ailerons, flaps, elevator), trailing edge right (rudder), steer
  right (nose_gear), rolling forward (wheels), clockwise from the cockpit (propeller).
  `AircraftState.surfaces` uses the same senses (not JSBSim's): JSBSim's elevator and aileron
  positions are already trailing-edge-down positive, its rudder position is flipped, and the nose
  wheel angle comes from `fcs/steer-pos-deg[0]` (`gear/unit[0]/steering-angle-deg` only exists for
  castering gear; the bridge's `bind` creates missing properties silently, so check new names).
- Autopilot (D4): `Autopilot.step` runs every physics step between the input and the flight
  model; when engaged it replaces the yoke's pitch and roll and moves `pitchTrim` (auto-trim),
  which the Simulator copies back to the input so the trim wheel stays where the servo left it.
  Throttle and rudder stay the pilot's (the KAP 140 has neither). It disconnects on the ground,
  on yoke input over 0.35 and on manual trim. Airborne starts (`?spawn=final27`, `overhead`)
  give `SpawnPoint.air`; their ground (and geoid offset) is sampled at `groundPoint`, the threshold.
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
- Real-world scenery: default "3D city" = World Terrain + Cesium OSM Buildings with the autogen facade
  `CustomShader` (`world/real/autogen.ts`: windows/floors/roofs computed relative to a local origin
  passed in eye coordinates every frame, because float32 cannot hold ECEF positions; off on Low).
  Google Photorealistic 3D Tiles has NO coverage in Morocco, so it is optional, not the default.
  Google photoreal hides Cesium's globe (the Google tiles include the ground). The physics
  ground comes from `Scenery.groundHeight` (tileset `getHeight` with `enableCollision`, or the
  globe), sampled once per frame, never per physics step. Spawn heights use
  `scene.sampleHeightMostDetailed`. Google requires its on-screen credits: never hide them.
- Heights are above the WGS84 ellipsoid everywhere (Cesium and JSBSim agree). Sea-level altitude is
  derived with the geoid offset measured at the runway. Ground height under the wheels comes from
  the renderer's drawn surface (Cesium's tiles, or the Virtual world's flat ground), smoothed on the
  ground (`world/terrain.ts`).
- Anything that runs every frame lives outside React. React only renders snapshots.
- Comments explain *why* and the physics, in plain English. Keep names descriptive.
- Pure logic gets a `*.test.ts` next to it. Run `npm test` and `npm run typecheck` before committing.
- UI follows SkyBrief: dark glass panels, cyan (`--cyan`) for live values, amber for selected/caution,
  red for warnings, uppercase spaced labels, monospace numbers. Reuse the CSS variables in `styles.css`.

## Roadmap

**The live plan is `docs/ROADMAP.md`** (virtual offline world on Babylon.js, desktop app with
Tauri, cockpit, systems, checklists, navigation, ATC, AI crew). Agents take the first unchecked
item there, one per run. Done so far: A1 (world abstraction), A2 (Babylon.js renderer), A3 (eNIX Island),
A4 (ENXI: A4a layout, pavement and markings; A4b lights, PAPI, signs, wind cones; A4c buildings),
A5 (ENXH grass strip, ENXM sloped altiport, sloped and grass ground physics, Start panel), A6a (forests
and 3D trees), C4 (checklists), D3 (moving map and flight track), D4 (autopilot). The original 8 phases below are kept for history.

## Original roadmap (8 phases)

1. **World** (done): Cesium globe with terrain and imagery, C172 placeholder on GMMN 35R,
   simple physics, keyboard + gamepad, chase / cockpit / tower cameras, HUD, help panel.
2. **JSBSim flight physics** (done): JSBSim compiled to WebAssembly, official c172p model
   behind the `FlightModel` interface, ground reactions from JSBSim's gear model.
   c172p tuned to the C172P POH (within ~7 %), ground-adjustable tabs rigged for cruise, elevator
   trim (Home/End, D-pad). Known: full throttle in level flight over-revs (~2,830 RPM), as the real
   fixed-pitch engine does.
3. **Moving control surfaces** (done): procedural C172 glTF (real dimensions, under 0.5 MB) with
   ailerons, elevator, rudder, flaps, nose-wheel steering, wheels and propeller animated from the
   flight model's actual surface positions.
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
