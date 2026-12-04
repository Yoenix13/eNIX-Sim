# eNIX Sim

**A realistic flight simulator in your browser, by YOENIX Labs.**

Fly a Cessna 172 over the real Earth: 3D terrain and satellite imagery streamed by CesiumJS.
You start lined up on runway 35R at Casablanca Mohammed V (GMMN), ready for takeoff.

Built with React, TypeScript, Vite and CesiumJS.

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

Cesium World Terrain and Bing Maps aerial imagery are in every new ion account's assets, so nothing else is needed.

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
| `C` | Camera: chase → cockpit → tower |
| `P` | Pause |
| `R` | Reset to the runway |
| `H` | Show / hide the help panel |
| Mouse (chase view) | Drag to look around, scroll to zoom, double-click to reset |

**Gamepad** (Xbox, PlayStation and most USB pads): left stick to fly, right stick for rudder,
RT / LT for throttle, A for brakes, LB / RB for flaps, Y for camera, Back to reset, Start to pause.

**Joystick** (any non-gamepad controller): stick X/Y to fly, throttle lever on axis 3, twist for
rudder, trigger for brakes, button 2 for camera, buttons 3 / 4 for flaps.

Plug the controller in and press any button so the browser detects it.

### Your first takeoff

1. Press `Page Up` until the throttle shows 100 %.
2. Keep straight with `Q` / `E`.
3. At **55 kt**, hold `↓` gently to lift the nose.
4. Let go once airborne and climb at about **75 kt**.

Landing: slow to 65 kt, flaps down with `V`, and keep the vertical speed under 500 fpm at touchdown.
Sink faster than about 1,000 fpm and you crash (press `R`).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm test` | Unit tests (physics, input, HUD formatting) |
| `npm run typecheck` | TypeScript checks |
| `npm run build` | Type check and production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run model:placeholder` | Rebuild the placeholder aircraft model |

## How it is built

```
src/
  physics/   the flight model (lift, drag, thrust, gravity, wheels); no Cesium, fully unit tested
  input/     keyboard and Gamepad API → pilot controls
  sim/       the game loop that runs everything once per frame
  aircraft/  the 3D model in the scene
  camera/    chase, cockpit and tower views
  world/     the Cesium globe, airports, terrain
  ui/        HUD, help panel and other React overlays
```

The physics sits behind a small `FlightModel` interface (`src/physics/types.ts`), so the phase 1
model can be swapped for JSBSim later without touching the rest of the app.

To use a real aircraft model, see [`public/models/README.md`](public/models/README.md).

## Roadmap

1. **World**: globe, terrain, imagery, C172 on GMMN 35R, simple physics, controls, cameras, HUD *(this release)*
2. **JSBSim flight physics**
3. **Moving control surfaces**
4. **Cockpit instruments**
5. **Working switches**
6. **Navigation and radios**
7. **SkyBrief integration**: real weather and live traffic
8. **Polish**

## Credits

Terrain and imagery © Cesium and Microsoft Bing Maps via Cesium ion. Runway data from
[OurAirports](https://ourairports.com) (public domain).

© YOENIX Labs
