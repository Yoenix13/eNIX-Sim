# Aircraft models

`c172.glb` is a Cessna 172 built from code by `scripts/build-c172-model.mjs`
(`npm run model:c172`; `npm run model:placeholder` does the same). No third-party model is used.

Real dimensions: span 11.0 m, length 8.3 m, height 2.7 m, wheelbase 1.65 m, main-gear track
2.54 m, 1.9 m two-blade propeller, NACA 2412 wing with 1.73° dihedral, NACA 0009 tail.
White with the SkyBrief cyan and navy cheat line. About 470 KB.

## Contract (for this model or a replacement)

Replace `c172.glb` with your own glTF binary (`.glb`) under the same name, or change
`AIRCRAFT_MODEL_URL` in `src/config.ts`. For it to sit and move correctly:

- **Units:** meters.
- **Axes:** glTF standard: +Y up, nose pointing to **+Z** (so +X is the left wing).
- **Origin:** on the ground under the main wheels (so "height = ground" puts the wheels on the runway).
- **Moving parts:** nodes with these names, each placed on its hinge line and turned by the sim
  about its **local X axis**. A positive angle must mean:

  | Node | Positive angle |
  | --- | --- |
  | `aileron_left`, `aileron_right` | trailing edge down |
  | `flap_left`, `flap_right` | trailing edge down |
  | `elevator` | trailing edge down (one node for both halves) |
  | `rudder` | trailing edge to the right |
  | `nose_gear` | nose wheel steered right (about the strut) |
  | `wheel_nose` (child of `nose_gear`), `wheel_left`, `wheel_right` | rolling forward |
  | `propeller` (with the spinner) | clockwise seen from the cockpit |

  Missing nodes simply do not move. `src/aircraft/modelContract.test.ts` checks the names, the
  axes and the wheel positions; wheel radii are in `src/aircraft/surfaces.ts`.

Check the license of any model you download before committing it.
