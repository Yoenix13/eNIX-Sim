# eNIX Sim roadmap: a complete, offline, high-quality flight simulator

This is the working plan. Agents pick the **first item not marked done**, build it completely
(code, tests, docs, screenshots), tick it here with the pull request number, and open a pull
request. One item per run. If an item is too big for one run, split it into numbered sub-items
here first, then do the first one.

## Decisions (from the owner)

- **Two worlds, one sim.** *Virtual* (default): our own island, airports and map, built and
  shipped with the app: no streaming, no lag, fully offline. *Real world*: the existing Cesium
  globe, as an option.
- **Stay on web tech.** TypeScript + React UI + JSBSim (WebAssembly). The virtual world renders
  with **Babylon.js** (WebGPU when available, WebGL2 otherwise). Cesium is only used in
  Real-world mode and is loaded only then.
- **Downloadable desktop app** with **Tauri** (Windows, macOS, Linux). It works offline. The
  browser version stays.
- **AI crew uses the internet; everything else works offline.** ATC, first officer, captain and
  instructor run on the Claude API with the user's own key, stored locally and never committed.
  Scripted ATC takes over when offline or when no key is set.
- **Target performance:** 60 fps at 1080p on a mid-range laptop GPU on High. Every item that
  adds rendering work checks the frame time.
- The owner may later build a separate version in a game engine (Unreal or Godot) to learn it.
  Keep the physics, aircraft data, airport data and ATC logic engine-neutral (plain data and
  TypeScript with no renderer imports), so they can be ported.

## Done

- [x] Phase 1: world, controls, cameras, HUD (#1)
- [x] Phase 2: JSBSim physics, tuned to the C172P POH, rigging and trim (#2, #3)
- [x] Real-world graphics: autogen 3D city, graphics presets (#4, #5)
- [x] Phase 3: procedural Cessna 172 with moving control surfaces (#6)

## Next, in order

### A. Virtual world foundation
- [x] **A1. World abstraction.** (#7) Done: `WorldRenderer` interface, Cesium code in
  `src/world/real/`, a flat Babylon.js placeholder in `src/world/virtual/`, `?world=` plus the
  World choice, Cesium and Babylon.js each loaded lazily in their own chunk.
  - Split `Simulator` from Cesium behind a `WorldRenderer` interface: ground height, aircraft
    pose, cameras, scenery quality, frame hook.
  - Move the Cesium code into `src/world/real/`.
  - Add `?world=virtual|real` and a World choice in the Graphics panel, with Virtual as the
    default. Load Cesium lazily, only for Real.
  - Nothing should change visually yet: Virtual can show a placeholder flat ground.
- [x] **A2. Babylon.js renderer.** (#8) Done: Preetham scattering sky (also the image-based
  light for PBR), sun with soft shadows, haze, PBR grass and runways, HDR pipeline with ACES tone
  mapping and MSAA/FXAA per preset, FPS readout. Still WebGL2: WebGPU is left for H5 (the sky
  shader would need its WGSL path checked offline).
  - Scene, sun, sky (atmospheric scattering), fog, PBR, shadows, ACES tone mapping, FXAA/MSAA.
  - The aircraft glb with its moving surfaces.
  - Chase, cockpit and tower cameras.
  - Fixed-step physics unchanged.
  - Show an fps counter in the Brand bar.
- [x] **A3. Virtual island "eNIX Island".** (#9) Done: 2049² heightmap (29 m) generated at
  build time and shipped gzipped (2 MB), 16 × 16 terrain chunks with five levels of detail and
  skirts, a splat shader (grass, rock, sand, procedural farm plots), the sea with depth colour,
  foam, waves and sky reflections, a river in its valley, height-thinning haze, and physics ground
  from the heightmap on the drawn triangles. Later: mirror reflections of the land in the sea, and
  finer detail than 29 m near the ground (A6).
  - About 60 × 60 km of procedural terrain from a seeded heightmap, generated at build time and
    shipped as a file: a coast, hills, a river valley, a 1,500 m mountain.
  - Terrain chunks with LOD, splat textures (grass, rock, sand, farmland), ocean with waves and
    reflections.
  - Ground height for the physics comes from the same heightmap, not from GPU picking.
- [x] **A4. Home airport "eNIX International" (code ENXI).** Built in three steps, each merged
  on its own:
  - [x] **A4a. Layout, pavement and markings.** Done: `src/world/island/airports/enxi.json`
    (airport grid, runways 09/27 3,000 m and 14/32 1,800 m, taxiway graph A/B with holds,
    main apron, 11 stands, elevation 656 ft, magnetic variation 1.5° W); asphalt runways with
    shoulders and rubber, filleted taxiways, a concrete apron; ICAO markings (threshold,
    designation, centerline, aiming point, touchdown zone, side stripes, taxiway centerlines that
    curve into every turn and onto the runway, holding positions, stand lead-in lines, stop bars
    and numbers); start on a runway or at a stand (`?spawn=27`, `?spawn=stand3`).
  - [x] **A4b. Lights and signs.** Done: runway edge lights (yellow over the last 600 m),
    threshold/end lights, centerline lights with the red/white end coding, a CAT I approach
    system with a crossbar and sequenced flashers, a working PAPI on every runway end, blue
    taxiway and apron edge lights, flashing runway guard lights, holding-position signs (location
    + mandatory, made automatically) and destination signs from the file, three wind cones (calm
    until B1 brings wind: `VirtualAirportFixtures.setWind`). All lights are one point mesh whose
    shader does the beams, PAPI colour, flashing and haze, so they cost the CPU nothing. They are
    on day and night for now; A7 dims them by day.
  - [x] **A4c. Buildings.** Done: buildings listed in the airport JSON and built as simple
    solids (`airportBuildings.ts`): a terminal with a glass concourse, a main hall under a white
    floating roof, the airport's name board and a jet bridge at every large stand; three hangars
    with ribbed walls, arched roofs and doors; a fuel station and its tanks; the control tower
    with a glass cab (the tower view stands in it; a test checks it sees every stand), a rotating
    beacon and red obstruction lights. Their shadows on the apron are flat decals worked out from
    the sun (the sun's shadow map only covers the aircraft). A parking brake (`.`) is set when
    you start at a stand, so idle thrust no longer creeps the aircraft into the terminal.
- [x] **A5. Second and third airfields.** Done: eNIX Hills (ENXH, `airports/enxh.json`), an
  800 m grass strip in a hollow of the hills 9 km north-east of ENXI, with white edge markers, a
  hangar, a clubhouse and grass parking; eNIX Altiport (ENXM, `airports/enxm.json`), a 600 m
  runway on the mountain's west flank climbing 10 % (3,190 → 3,387 ft) to a level parking
  platform (land uphill on 08, take off downhill on 26). The island generator grades both sites
  (`ISLAND.airfields`); both are unlit and have no tower (the tower view stands at the
  clubhouse). Physics: JSBSim's ground is now a plane tilted to the slope under the wheels (a
  ground callback in `bridge.cpp`), and grass has its own friction (takeoff roll about +20 %, as
  the POH says). A Start panel (click Position) picks any airport, runway or stand.
- [ ] **A6. Scenery detail.**
  - [x] **A6a. Forests and trees.** Done: woods cover about 29 % of the island (`forestAt` in
    `landcover.ts`: on the hills and the mountain's lower flanks, never on farmland, beaches,
    cliffs, above the ~1,000 m treeline, near an airport or in an approach path), painted on the
    terrain as a dark canopy seen from any height, and grown as 3D trees around the camera
    (`trees.ts`: a seeded jittered grid, about 140 trees per hectare in a closed wood, a few lone
    trees on open grass, none in the river). Two low-poly shapes (`treeModels.ts`: a spruce-like
    conifer that takes over with altitude, a broadleaf tree in the lowland), each in a detailed
    and a cheap level; 1 km cells drawn as thin instances (one draw call per cell and shape), the
    detailed shapes near the camera, the cheap ones further out, trees growing out of the ground
    at the edge of range instead of popping. Low: canopy only; High: 2.5 km; Ultra: 4.5 km.
  - [ ] **A6b.** Roads and towns of autogen houses along them.
  - [ ] **A6c.** Lit windows at night (with A7).
- [ ] **A7. Day and night.**
  - Time of day and a sun/moon cycle, runway and aircraft lights (nav, beacon, strobe, landing,
    taxi), lit cockpit at night.

### B. Weather
- [ ] **B1.** Weather model: wind by altitude, gusts, turbulence and temperature/QNH, fed to
  JSBSim. Presets plus a METAR-style text input.
- [ ] **B2.** Clouds: volumetric or ray-marched cumulus and stratus layers, visibility/fog, rain
  and snow particles, wet runway look. Quality scales with the Graphics preset.

### C. Cockpit and systems
- [ ] **C1. 3D cockpit.**
  - A procedural C172 interior: panel, yoke, rudder pedals, throttle, mixture, trim wheel, seats
    and windows.
  - Head look with the mouse, zoom, and a virtual-cockpit camera.
- [ ] **C2. Six-pack and engine gauges.**
  - Airspeed, attitude, altimeter (Kollsman knob), turn coordinator, heading indicator (with
    gyro drift), VSI, tachometer, oil, fuel, EGT, ammeter and suction.
  - Driven by JSBSim, drawn as live textures.
- [ ] **C3. Electrical and engine systems.**
  - Master, alternator, avionics, magnetos and starter, primer, mixture, carb heat, fuel selector
    and shutoff, parking brake, lights.
  - All clickable in the cockpit, with the matching keyboard shortcuts.
  - Cold-and-dark start option.
- [x] **C4. Checklists.**
  - The C172 normal procedures (before engine start through securing) as data
    (`src/checklists/checklists.ts`), and five emergency checklists.
  - An interactive checklist panel (K) that ticks items automatically when the sim state has
    matched them for 1.5 s; Space ticks the next item. Items for systems not simulated yet
    (master, magnetos, mixture) are manual until C3.
- [ ] **C5. Failures.**
  - Engine failure, vacuum failure, electrical failure and instrument failures, scheduled or
    random, for training.

### D. Navigation
- [ ] **D1.** Navaids in the virtual world as data (VOR/DME, NDB, ILS for ENXI 27, fixes).
  NAV1/NAV2, COM1/COM2 and ADF radios with the CDI, glideslope, DME and marker beacons.
- [ ] **D2.** GPS (GNS430-style or a modern moving map): flight plans, direct-to, nearest, and
  a moving map with terrain, airports and airspace.
- [x] **D3.** A full-screen world map (M) and a mini map (N): eNIX Island's relief map
  (`npm run map:build`), airports and runways, the river, the aircraft and its flight track
  coloured by altitude, takeoff and landing marks with the touchdown rate; the track exports as
  GPX, KML or CSV. Later: track replay, VFR and IFR charts, approach plates for ENXI.
- [x] **D4.** An autopilot (KAP140-style): ROL (wings level), HDG with the heading bug, VS with
  UP/DN, ALT hold, altitude preselect with ARM and capture, auto-trim, disconnect on yoke or trim
  (flashing AP). Tested flying the real c172p. Also airborne starts (Final and Overhead) to try it.
  Later: NAV/APR (with D1's VOR and ILS).

### E. Ground operations
- [ ] **E1.** Taxi: realistic ground handling checks, taxi guidance lines (optional
  "follow-me"), a taxi route along the taxiway graph, hold-short detection, a pushback
  alternative (tow bar), and parking guidance.

### F. ATC and AI crew
- [ ] **F1. Scripted ATC (offline).**
  - A state machine for clearance delivery, ground, tower, departure, approach and center, using
    ICAO phraseology and the airport data.
  - Text radio log plus speech synthesis.
  - The pilot replies by picking from a menu.
- [ ] **F2. Voice input.**
  - Push-to-talk speech recognition (Web Speech API or a local model in the desktop app), mapped
    to F1's intents.
- [ ] **F3. AI crew (online).**
  - Claude API with the user's key, set in a settings screen and stored locally.
  - Roles: ATC, first officer (callouts and checklists on request), captain, instructor (lesson
    plans, debriefs).
  - Each gets the live sim state and the airport data as context and talks by voice. It falls
    back to F1 when offline.
- [ ] **F4. AI traffic.**
  - Other aircraft flying patterns and arrivals at ENXI, following ATC and visible on the radar
    and the map.

### G. Aircraft
- [ ] **G1.** A higher-detail C172 exterior and livery system.
- [ ] **G2.** A second aircraft: a twin (for example a Baron-class twin), or a light jet later,
  each with its own JSBSim model, cockpit and checklists.

### H. App and polish
- [ ] **H1.** Tauri desktop app: an offline build that bundles every world asset, installers for
  Windows, macOS and Linux, built by GitHub Actions, plus auto-update.
- [ ] **H2.** Sound: engine by RPM and load, wind, gear rumble, stall horn, radio, switches and
  spatial audio.
- [ ] **H3.** Settings: key remapping, joystick calibration, units, saved flights (save/load
  state) and a flight logbook.
- [ ] **H4.** Main menu: free flight setup (airport, stand or runway, time, weather, aircraft),
  lessons, and the logbook.
- [ ] **H5.** A performance pass: profiling, worker threads for physics, asset compression
  (KTX2/Draco), and a CI frame-time budget.
