# eNIX Sim

**A realistic flight simulator in your browser, by YOENIX Labs.**

Fly a Cessna 172 over the real Earth. Casablanca is a real 3D city, built from aerial photos
(Google Photorealistic 3D Tiles), with sun shadows, haze and a real sky, all streamed by CesiumJS.
You start lined up on runway 35R at Casablanca Mohammed V (GMMN), ready for takeoff.

Built with React, TypeScript, Vite and CesiumJS. The flight physics is
[JSBSim](https://github.com/JSBSim-Team/jsbsim), the open-source flight dynamics engine,
compiled to WebAssembly so it runs in the browser.

---

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer and a free Cesium ion token.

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

> No token yet? The sim still starts, on a plain globe with the GMMN runways drawn in grey,
> so you can try the controls. Terrain and satellite imagery need the token.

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

### Turn on the photorealistic 3D city

The 3D city uses **Google Photorealistic 3D Tiles** through Cesium ion:

1. On ion, open **Asset Depot** (top menu) and search for `Google Photorealistic 3D Tiles`.
2. If it is not in **My Assets** yet, click **Add to my assets**.
3. Reload the sim. Open **Graphics** (top right, or `G`) and pick **Photoreal 3D** (the default).

If the tiles cannot load, the sim says so and flies over terrain + buildings instead. Google 3D
tiles count towards your ion plan's usage, and their credits (Google and data providers) must stay
on screen, bottom right.

**Keep the token out of git.** `.env.local` is already in `.gitignore`. When you deploy, set
`VITE_CESIUM_ION_TOKEN` in your host's environment settings, and on ion restrict the token to your
site's URL (token settings → *Allowed URLs*), because a browser app's token is visible to its users.

## Controls

| Key | Action |
| --- | --- |
| `↑` / `↓` | Pitch: `↑` pushes the nose down, `↓` pulls it up (like a yoke) |
| `←` / `→` | Roll |
| `Q` / `E` | Rudder (also steers the nose wheel on the ground) |
| `+` / `−` or `Page Up` / `Page Down` | Throttle |
| `B` (hold) | Brakes |
| `F` / `V` | Flaps up / down (0°, 10°, 20°, 30°) |
| `Home` / `End` (hold) | Elevator trim: nose down / nose up (also numpad `7` / `1`) |
| `C` | Camera: chase → cockpit → tower |
| `G` | Graphics: scenery (Photoreal 3D / Terrain + buildings) and quality (Low / High / Ultra) |
| `P` | Pause |
| `R` | Reset to the runway |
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

| Scenery | What you see |
| --- | --- |
| **Photoreal 3D** (default) | Casablanca, the airport, the port and the coast as a real 3D model from aerial photos. Closest to Microsoft Flight Simulator. |
| **Terrain + buildings** | Satellite photos on real terrain, the Atlantic with moving water, and every OpenStreetMap building in 3D. Lighter on the GPU. |

| Quality | |
| --- | --- |
| **Low** | No shadows, less detail far away. For laptops and older GPUs. |
| **High** (default) | Sharp city, sun shadows, anti-aliasing. |
| **Ultra** | Full screen resolution (Retina / 4K), the most detail, crisp shadows. Needs a strong GPU. |

The aircraft rolls on the surface you see: in Photoreal 3D, the runway of the 3D model itself.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm test` | Unit tests (physics, input, HUD formatting) |
| `npm run typecheck` | TypeScript checks |
| `npm run build` | Type check and production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run model:placeholder` | Rebuild the placeholder aircraft model |
| `npm run jsbsim:build` | Rebuild JSBSim to WebAssembly (only needed to change it, see below) |

## How it is built

```
src/
  physics/   the flight model (lift, drag, thrust, gravity, wheels); no Cesium, fully unit tested
  input/     keyboard and Gamepad API → pilot controls
  sim/       the game loop that runs everything once per frame
  aircraft/  the 3D model in the scene
  camera/    chase, cockpit and tower views
  world/     the Cesium globe, the 3D city (Scenery.ts), graphics presets, airports, terrain
  ui/        HUD, help panel and other React overlays
```

The physics sits behind a small `FlightModel` interface (`src/physics/types.ts`). Two models
implement it:

- **JSBSim** (default): JSBSim 1.3.3 flying its `c172p` aircraft, compiled to WebAssembly
  (`public/jsbsim/`, about 0.5 MB compressed). It handles aerodynamics, the engine and propeller
  (including the left-turning tendency), and the landing gear springs, brakes and steering.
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

To use a real aircraft model, see [`public/models/README.md`](public/models/README.md).

## Roadmap

1. **World**: globe, terrain, imagery, C172 on GMMN 35R, simple physics, controls, cameras, HUD *(done)*
2. **JSBSim flight physics** *(done)*
3. **Moving control surfaces**
4. **Cockpit instruments**
5. **Working switches**
6. **Navigation and radios**
7. **SkyBrief integration**: real weather and live traffic
8. **Polish**

## Credits

Photorealistic 3D Tiles © Google and its data providers, via Cesium ion. Buildings ©
OpenStreetMap contributors (Cesium OSM Buildings). Terrain and imagery © Cesium and Microsoft Bing Maps via Cesium ion. Runway data from
[OurAirports](https://ourairports.com) (public domain).

Flight dynamics by [JSBSim](https://github.com/JSBSim-Team/jsbsim) and its c172p model, used under
the GNU Lesser General Public License 2.1 (`public/jsbsim/JSBSIM-LICENSE.txt`). eNIX Sim modifies
the c172p's drag and propeller data (documented in `scripts/build-jsbsim.sh` and
`docs/flight-model-tuning.md`). The build script and the bridge source let anyone rebuild eNIX Sim
with a modified JSBSim.

© YOENIX Labs
