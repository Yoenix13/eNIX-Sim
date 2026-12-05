# eNIX Sim

**A realistic flight simulator in your browser, by YOENIX Labs.**

Fly a Cessna 172 in one of two worlds:

- **Virtual** (default): eNIX Sim's own world, built into the app and drawn with Babylon.js.
  Nothing is streamed, so it works offline. You fly over **eNIX Island**: 60 × 60 km of hills,
  farm fields, a 1,500 m mountain on the coast, a river valley, beaches and the sea, with a
  physically based look (a scattering sky, sun shadows, haze, filmic tone mapping). It has three
  airports: eNIX International (ENXI), a big lit airport with a terminal and a tower; eNIX Hills
  (ENXH), an 800 m grass strip in the hills; and eNIX Altiport (ENXM), a 600 m mountain runway
  that climbs at 10 %: land uphill on 08, take off downhill on 26. More scenery is on the
  [roadmap](docs/ROADMAP.md).
- **Real world**: the real Earth, with real 3D terrain, satellite imagery, the ocean, and
  Casablanca's buildings in 3D with windows and floors, sun shadows, haze and a real sky, all
  streamed by CesiumJS.

In the Virtual world you start lined up on runway 27 at eNIX International (ENXI), the home
airport of eNIX Island; in the Real world on runway 35R at Casablanca Mohammed V (GMMN).
Click **Position** (top left) to start somewhere else: any airport of the world, on a runway or
at a parking stand. The same in the address: `?airport=ENXH` picks the airport, `?spawn=` a
runway (`?spawn=09`) or a stand (`?spawn=stand3`). At a stand, and on the altiport's steep runway,
you start with the parking brake set (`.` releases it). Or start in the air: on final
(`?spawn=final27`, 3 NM out at 1,000 ft) or over the airport at 3,000 ft (`?spawn=overhead`).

Built with React, TypeScript, Vite, Babylon.js and CesiumJS. The flight physics is
[JSBSim](https://github.com/JSBSim-Team/jsbsim), the open-source flight dynamics engine,
compiled to WebAssembly so it runs in the browser.

---

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer. The Real world also needs a free Cesium ion
token; the Virtual world needs nothing else.

```bash
git clone https://github.com/Yoenix13/eNIX-Sim.git
```

```bash
cd eNIX-Sim
```

```bash
npm install
```

```bash
cp .env.example .env.local
```

Open `.env.local` and paste your token (see below):

```
VITE_CESIUM_ION_TOKEN=eyJhbGciOi...your token...
```

Then start it:

```bash
npm run dev
```

Open http://localhost:5173 in Chrome, Edge or Firefox.

> No token yet? The Virtual world does not need one. The Real world still starts without it,
> on a plain globe with the GMMN runways drawn in grey; terrain and satellite imagery need the token.

## Get a free Cesium ion token

1. Go to **https://ion.cesium.com/signup** and create a free account (the Community plan is free
   for personal and non-commercial use).
2. Once signed in, open **Access Tokens** in the top menu.
3. Use the **Default Token**, or click **Create token**, give it a name such as `eNIX Sim local`,
   keep the `assets:read` scope ticked, and create it.
4. Copy the token and paste it into `.env.local` after `VITE_CESIUM_ION_TOKEN=`.
5. Restart `npm run dev` (Vite reads `.env.local` only at startup).

Cesium World Terrain, Bing Maps aerial imagery and Cesium OSM Buildings are in every new ion
account's assets.

### Optional: Google photorealistic cities

**Google photoreal** in the Graphics panel shows Google's photo-scanned 3D cities. Google has
scanned big cities in North America, Europe and Asia, but **nowhere in Morocco yet**, so it is
off by default. To try it elsewhere, add `Google Photorealistic 3D Tiles` from the ion
**Asset Depot** to **My Assets**. Its usage counts towards your ion plan, and its credits must
stay on screen.

## Controls

| Key | Action |
| --- | --- |
| `↑` / `↓` | Pitch: `↑` pushes the nose down, `↓` pulls it up (like a yoke) |
| `←` / `→` | Roll |
| `Q` / `E` | Rudder (also steers the nose wheel on the ground) |
| `+` / `−` or `Page Up` / `Page Down` | Throttle |
| `B` (hold) | Brakes |
| `.` | Parking brake (set or release; set when you start at a stand) |
| `F` / `V` | Flaps up / down (0°, 10°, 20°, 30°) |
| `Home` / `End` (hold) | Elevator trim: nose down / nose up (also numpad `7` / `1`) |
| `C` | Camera: chase → cockpit → tower |
| `G` | Graphics: world (Virtual / Real world), scenery (Real world) and quality (Low / High / Ultra) |
| `Z` | Autopilot on / off (panel top right: AP, HDG, ALT, VS, UP, DN, ARM) |
| `X` / `A` | Autopilot heading mode / altitude hold |
| `U` / `J` | Autopilot up / down: vertical speed ±100 fpm, or the held altitude ±20 ft |
| `[` / `]` | Heading bug ∓1° (with Shift ∓10°) |
| `O` / `L` | Selected altitude ±100 ft (the autopilot climbs or descends to it and levels off) |
| `K` | Checklists: C172 normal and emergency procedures; items tick themselves as you fly (Space ticks the next one) |
| `M` | Map: full-screen moving map with your flight track; export it as GPX, KML or CSV |
| `N` | Mini map in the corner (show or hide) |
| `P` | Pause |
| `R` | Reset to the start |
| `H` | Show / hide the help panel |
| Mouse (chase view) | Drag to look around, scroll to zoom, double-click to reset |

**Gamepad** (Xbox, PlayStation and most USB pads): left stick to fly, right stick for rudder,
RT / LT for throttle, A for brakes, LB / RB for flaps, D-pad up / down for trim, Y for camera,
Back to reset, Start to pause.

**Joystick** (any non-gamepad controller): stick X/Y to fly, throttle lever on axis 3, twist for
rudder, trigger for brakes, button 2 for camera, buttons 3 / 4 for flaps.

Plug the controller in and press any button so the browser detects it.

### Your first takeoff

1. Check the **Trim** tile shows `T/O` (the takeoff mark).
2. Press `Page Up` until the throttle shows 100 %.
3. The propeller pulls the aircraft to the left, like a real Cessna: hold right rudder (`E`) to stay on the centerline.
4. At **55 kt**, hold `↓` gently to lift the nose.
5. Climb at about **75 kt** (expect about 700 fpm), still with a little right rudder and right aileron.
6. Level off, reduce power to about 2,400–2,600 RPM, and **trim**: hold the nose where you want it,
   then press `Home` / `End` until it stays there on its own. Trimmed for cruise, the aircraft flies
   straight hands-off.

Landing: slow to 65 kt, flaps down with `V`, and keep the vertical speed under 500 fpm at touchdown.
Sink faster than about 1,000 fpm and you crash (press `R`).

## Graphics

Open **Graphics** with the button at the top right or `G`. Your choice is remembered.

| World | |
| --- | --- |
| **Virtual** (default) | eNIX Sim's own world, drawn with Babylon.js and shipped with the app: no streaming, works offline. eNIX Island: terrain, farmland, woods of 3D trees, a river and the sea, with a real sky, sun shadows and haze. |
| **Real world** | The real Earth streamed by CesiumJS (needs a Cesium ion token and an internet connection). |

Switching world reloads the page. You can also pick it in the address: add `?world=virtual` or
`?world=real` (this overrides the saved choice for that visit). Each world's library is loaded
only when you fly it, so the Virtual world never downloads Cesium.

**Scenery** (Real world only):

| Scenery | What you see |
| --- | --- |
| **3D city** (default) | Real terrain with satellite photos, the Atlantic with moving water, and every OpenStreetMap building in 3D, its real footprint and height, dressed with generated walls, floors and windows (like Microsoft Flight Simulator's "autogen"). Works everywhere. |
| **Google photoreal** | Google's photo-scanned 3D cities. Only where Google has scanned: none in Morocco yet. |

| Quality | |
| --- | --- |
| **Low** | No shadows, plain walls, less detail far away. For laptops and older GPUs. |
| **High** (default) | Sharp city, windows on the buildings, sun shadows, anti-aliasing. |
| **Ultra** | Full screen resolution (Retina / 4K), the most detail, crisp shadows. Needs a strong GPU. |

In the Virtual world: Low has no shadows and no multisampling and draws the terrain one level
coarser, and shows the woods only as a canopy colour on the ground; High adds soft sun shadows,
4× MSAA and 3D trees up to 2.5 km away; Ultra adds full Retina resolution, sharper shadows, fine
terrain detail further away and 3D trees up to 4.5 km. The **FPS** readout in the top bar
shows the frame rate (amber under 50, red under 30).

The aircraft rolls on the surface you see, and flying into a building's roof counts as hitting the ground.


### eNIX Island in Unreal Engine

The same island can be imported into Unreal Engine 5 (a desktop version of eNIX Sim is being
built there). `npm run unreal:export` writes `exports/unreal/`:

- `heightmap.png`: 2017 × 2017, 16-bit. In Unreal: Landscape mode → Import from File, section size
  63 × 63, 2 × 2 sections per component, 16 × 16 components.
- `layer-grass.png`, `layer-rock.png`, `layer-sand.png`, `layer-farm.png`, `layer-forest.png`: the
  ground cover as paint-layer weight maps (they add up to 255 everywhere).
- `eNIX-Island.json`: the Landscape's location (−3,000,000, −3,000,000, 70,000) cm and scale
  (2976.19, 2976.19, 400), every runway threshold and the river, all in Unreal's centimeters
  (X east, Y south, Z up; sea level at Z = 0).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm test` | Unit tests (physics, input, HUD formatting) |
| `npm run typecheck` | TypeScript checks |
| `npm run build` | Type check and production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run model:c172` | Rebuild the Cessna 172 3D model (`public/models/c172.glb`) from code |
| `npm run jsbsim:build` | Rebuild JSBSim to WebAssembly (only needed to change it, see below) |

## How it is built

```
src/
  physics/   the flight model (lift, drag, thrust, gravity, wheels); no Cesium, fully unit tested
  input/     keyboard and Gamepad API → pilot controls
  sim/       the game loop that runs everything once per frame
  aircraft/  how the control surfaces, wheels and propeller turn (renderer-free maths)
  camera/    chase, cockpit and tower views (shared settings and the chase orbit)
  world/     the WorldRenderer interface, world choice, graphics presets, airports
    real/    Real world: the Cesium globe, the 3D city (Scenery.ts, autogen.ts facades), aircraft, cameras
    virtual/ Virtual world: the Babylon.js scene, aircraft and cameras
  map/       the moving map and the flight track recorder (GPX/KML/CSV export)
  ui/        HUD, help panel, map panel and other React overlays
```

The game loop draws through a small `WorldRenderer` interface (`src/world/WorldRenderer.ts`):
ground heights, the aircraft model, the cameras, graphics settings and a per-frame hook. The
Cesium and Babylon.js renderers implement it, and each is a separate, lazily loaded chunk.

The physics sits behind a small `FlightModel` interface (`src/physics/types.ts`). Two models
implement it:

- **JSBSim** (default): JSBSim 1.3.3 flying its `c172p` aircraft, compiled to WebAssembly
  (`public/jsbsim/`, about 0.5 MB compressed). It handles aerodynamics, the engine and propeller
  (including the left-turning tendency), and the landing gear springs, brakes and steering.
  The ground it rolls on is tilted to the slope under the wheels (our small change to JSBSim's
  ground, in `native/jsbsim/bridge.cpp`), and grass rolls harder and grips less than pavement.
  The c172p is tuned against the Cessna 172P handbook (static RPM, takeoff roll, climb, top
  speed, stall speeds, all within about 7 %) and rigged like a real 172 so it flies straight
  hands-off in cruise. The numbers and how they are checked:
  [`docs/flight-model-tuning.md`](docs/flight-model-tuning.md).
- **Simple**: the small built-in model from phase 1. Add `?fm=simple` to the URL to fly it.
  It also takes over automatically if JSBSim cannot start.

The **Physics** readout in the top-left corner shows which one is flying.

### Rebuilding JSBSim

The WebAssembly files in `public/jsbsim/` are committed, so you do not need this to run or deploy.
To change JSBSim or the bridge (`native/jsbsim/bridge.cpp`), install the
[Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html), then on Linux, macOS or WSL:

```bash
source /path/to/emsdk/emsdk_env.sh
```

```bash
npm run jsbsim:build
```

### The aircraft model

The Cessna 172 in `public/models/c172.glb` is built from code by `scripts/build-c172-model.mjs`
(`npm run model:c172`), at real dimensions: 11 m span, 8.3 m long, high wing with 1.7°
dihedral and struts, NACA 2412 wing sections, fixed tricycle gear with wheel fairings, a 1.9 m
two-blade propeller. Its moving parts are separate nodes on their real hinge lines, turned every
frame from the surface positions the flight model reports (JSBSim's actual actuator positions,
so they lag the controls slightly like the real cables and pushrods).

To use another aircraft model, see [`public/models/README.md`](public/models/README.md).
It must keep the same node names and hinge axes; `src/aircraft/modelContract.test.ts` checks them.

## Roadmap

1. **World**: globe, terrain, imagery, C172 on GMMN 35R, simple physics, controls, cameras, HUD *(done)*
2. **JSBSim flight physics** *(done)*
3. **Moving control surfaces**: ailerons, elevator, rudder, flaps, nose-wheel steering, wheels and propeller follow the flight model *(done)*
4. **Cockpit instruments**
5. **Working switches**
6. **Navigation and radios**
7. **SkyBrief integration**: real weather and live traffic
8. **Polish**

## Credits

Photorealistic 3D Tiles © Google and its data providers, via Cesium ion. Buildings ©
OpenStreetMap contributors (Cesium OSM Buildings). Terrain and imagery © Cesium and Microsoft Bing Maps via Cesium ion. Runway data from
[OurAirports](https://ourairports.com) (public domain). The Cessna 172 3D model is
generated by eNIX Sim's own script (no third-party model).

eNIX Island is generated by eNIX Sim's own script (`npm run island:build`; no third-party map data).

The Virtual world is drawn with [Babylon.js](https://www.babylonjs.com) (Apache License 2.0);
the Real world with [CesiumJS](https://cesium.com/platform/cesiumjs/) (Apache License 2.0).

Flight dynamics by [JSBSim](https://github.com/JSBSim-Team/jsbsim) and its c172p model, used under
the GNU Lesser General Public License 2.1 (`public/jsbsim/JSBSIM-LICENSE.txt`). eNIX Sim modifies
the c172p's drag and propeller data (documented in `scripts/build-jsbsim.sh` and
`docs/flight-model-tuning.md`). The build script and the bridge source let anyone rebuild eNIX Sim
with a modified JSBSim.

© YOENIX Labs
