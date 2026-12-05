/**
 * Taxiway signs of an airport: one at every runway-holding position (made automatically) plus
 * the ones its JSON file lists. Pure and tested; the renderer paints the faces.
 *
 * At a holding position (ICAO Annex 14, 5.4.2), on the left of the taxiway facing the aircraft:
 * a location sign with the taxiway's name, then the mandatory sign with the runway's
 * designations, each on the side of its threshold ("27-09": runway 27's threshold is to the
 * left). Near a runway end the mandatory sign shows that end only.
 */
import type { AirportFile, SignKind } from './airportLayout';
import { add, airportGraph, cross, dot, leftOf, mul, sub, unit, type P } from './airportGraph';

export interface SignPanel {
  kind: SignKind;
  text: string;
}

export interface AirportSign {
  /** Map meters: the middle of the sign, on the ground. */
  e: number;
  n: number;
  /** Unit direction the readable face looks towards (towards the pilot reading it). */
  facing: P;
  /** Panels, left to right as read. */
  panels: SignPanel[];
}

/** How far the sign stands from the taxiway's edge, m (ICAO code C: 11–21 m from the centerline). */
const SIGN_SETBACK = 8;
/** A holding position within this distance of a runway end shows just that end's designation. */
const END_DISTANCE = 150;

export function buildAirportSigns(file: AirportFile): AirportSign[] {
  const graph = airportGraph(file);
  const signs: AirportSign[] = [];
  for (const hold of graph.holds) {
    const { runway, toward, p } = hold;
    const left = leftOf(toward);
    const along = dot(sub(p, runway.t0), runway.d);
    let text: string;
    if (along < END_DISTANCE) text = runway.ends[0];
    else if (along > runway.length - END_DISTANCE) text = runway.ends[1];
    else {
      // The end whose threshold is to the pilot's left comes first.
      const t0Left = dot(sub(runway.t0, p), left) > 0;
      text = t0Left ? `${runway.ends[0]}-${runway.ends[1]}` : `${runway.ends[1]}-${runway.ends[0]}`;
    }
    const at = add(p, mul(left, hold.width / 2 + SIGN_SETBACK));
    signs.push({
      e: at[0],
      n: at[1],
      facing: mul(toward, -1),
      panels: [
        { kind: 'location', text: hold.taxiway },
        { kind: 'mandatory', text },
      ],
    });
  }
  for (const sign of file.signs) {
    const node = graph.nodeAt(sign.node);
    const from = graph.nodeAt(sign.from);
    const d = unit(sub(node, from));
    const width = Math.max(...(graph.edgesAt.get(sign.node) ?? []).map((e) => e.width), 0);
    const at = add(sub(node, mul(d, 30)), mul(leftOf(d), width / 2 + SIGN_SETBACK));
    signs.push({ e: at[0], n: at[1], facing: mul(d, -1), panels: sign.panels.map(([kind, text]) => ({ kind, text })) });
  }
  return signs;
}

/** True when point q is on the left of a pilot at p heading along d. */
export function isOnLeft(p: P, d: P, q: P): boolean {
  return cross(d, sub(q, p)) > 0;
}
