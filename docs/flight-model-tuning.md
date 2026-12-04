# Flight model tuning: the c172p against the Cessna 172P handbook

eNIX Sim flies JSBSim's official `c172p`. Out of the box it is a good model, but it does not
match the real aircraft's published numbers: it is too slick and its propeller absorbs too
little power. This page records what was changed, why, and how it was checked, so the numbers
can be re-checked whenever JSBSim or the model changes.

## Reference

Cessna 172P Pilot's Operating Handbook, maximum weight 2,400 lb, sea level, standard day
(15 °C), no wind. Lycoming O-320-D2J, 160 hp, fixed-pitch 75-inch McCauley propeller.

## What changed

All changes are made by `scripts/build-jsbsim.sh` (step 3b) on copies of the JSBSim data that
go into `public/jsbsim/jsbsim.data`. The JSBSim checkout itself is never edited.

| File | Change | Why |
| --- | --- | --- |
| `aircraft/c172p/c172p.xml` | zero-lift drag `CDo` 0.027 → **0.052** | Level speed at full throttle was 138 kt; the handbook says 123 kt. The model has one drag number for everything it does not model on its own (struts, fixed gear and fairings, cooling air through the cowling, antennas, steps, rivets), so it ends up above a textbook clean-wing value. |
| `engine/prop_75in2f.xml` | `cp_factor` **1.16** | The propeller absorbed too little power: 2,540 RPM static at full throttle, over the handbook's 2,300–2,420. |
| `engine/prop_75in2f.xml` | `ct_factor` **1.20** | With more drag, thrust has to rise to keep the takeoff roll and the climb on the handbook. |

`cp_factor` and `ct_factor` are JSBSim's documented scale factors for a propeller's power and
thrust tables.

## Results

Measured by `src/physics/jsbsim/poh.test.ts`, which flies the aircraft through the same
`FlightModel` interface the sim uses, with a small autopilot as the pilot.

| At 2,400 lb, sea level | Handbook | Stock c172p | eNIX Sim |
| --- | --- | --- | --- |
| Static RPM, full throttle | 2,300–2,420 | 2,538 | **2,370** |
| Takeoff ground roll, flaps 10° | 890 ft | 953 ft | **951 ft** (+7 %) |
| Best rate of climb, 76 KIAS, 1,000 ft | ≈ 690 fpm | 873 fpm | **704 fpm** (+2 %) |
| Maximum level speed, full throttle | 123 kt | 138 kt | **120 kt** (−2 %) |
| Stall, power off, flaps up | 51 KCAS | — | **54 KCAS** (+6 %) |
| Stall, power off, flaps 30° | 46 KCAS | — | **48.5 KCAS** (+5 %) |

Known difference: at full throttle in level flight the fixed-pitch propeller turns about
2,830 RPM, over the 2,700 RPM red line. The real engine does the same if you leave the throttle
in. Use the RPM readout under the throttle tile.

## Rigging: why the aircraft no longer pulls left in cruise

Engine torque, P-factor and the spiralling slipstream all yaw and roll a single-engine propeller
aircraft to the left. Cessna does not give the 172 aileron or rudder trim in the cockpit. A
mechanic bends small fixed tabs on an aileron and the rudder so that the aircraft flies straight
hands-off in cruise.

`JSBSimFlightModel` does the same with two constants, applied through JSBSim's roll and yaw trim
inputs. They were found by trimming JSBSim at 105 kt, about 2,640 RPM, with a solo pilot:

- aileron tab: **0.039** of aileron travel;
- rudder tab: **−0.003** of rudder travel (JSBSim's sign: positive = nose left).

How the aircraft behaves with this rigging:

- **Cruise, hands-off:** the wings stay within about half a degree for a minute.
- **Full-power climb:** the aircraft still rolls and yaws left, like the real one. Hold right
  rudder. The rigging is set for cruise, not for full power at low speed.
- **Idle glide:** a slight, slow drift.
- **More people on board:** a solo pilot sits 14 inches left of the centre line, which the tab
  also corrects. With a passenger in the right seat the aircraft drifts slowly to the right
  instead. Real 172s do this too.

## Elevator trim

The 172's only cockpit trim is the elevator trim wheel. In the sim, `ControlInputs.pitchTrim`
runs from −1 (full nose down) to +1 (full nose up). `JSBSimFlightModel` turns it into JSBSim's
`fcs/pitch-trim-cmd-norm` at ±0.4 of elevator travel. That covers hands-off flight from 60 kt
with flaps 30° (−0.08) to 105 kt clean (+0.21) with margin. 0 is the takeoff mark.

Keys: `Home` nose down, `End` nose up (or numpad 7 / 1), held. Gamepad: D-pad up / down.
`R` puts the wheel back on the takeoff mark.

## Re-checking after a change

```bash
npm run jsbsim:build
```

```bash
npm test
```

If `poh.test.ts` fails after a JSBSim upgrade, measure again before changing the tolerances.
