/**
 * What the ground is made of at a point of eNIX Island, for the wheels: paved where an airport's
 * runways, shoulders, taxiways and aprons are drawn, grass everywhere else (meadows, the grass
 * strip, the verges). Pure: built from the same triangles the renderer draws, so the friction
 * changes exactly at the edge of the asphalt you see.
 */
import type { GroundSurface } from '../../physics/types';
import type { AirportGeometry, SurfaceLayer } from './airportGeometry';

const PAVED_LAYERS: SurfaceLayer[] = ['shoulder', 'taxiway', 'apron', 'runway'];
/** Size of the cells the triangles are sorted into, m. */
const CELL = 50;

export class SurfaceMap {
  private readonly cells = new Map<string, number[][]>();

  constructor(airports: AirportGeometry[]) {
    for (const geometry of airports) {
      for (const layer of PAVED_LAYERS) {
        const p = geometry[layer].positions;
        for (let i = 0; i < p.length; i += 6) {
          const triangle = p.slice(i, i + 6);
          const es = [triangle[0], triangle[2], triangle[4]];
          const ns = [triangle[1], triangle[3], triangle[5]];
          for (let ce = Math.floor(Math.min(...es) / CELL); ce <= Math.floor(Math.max(...es) / CELL); ce++) {
            for (let cn = Math.floor(Math.min(...ns) / CELL); cn <= Math.floor(Math.max(...ns) / CELL); cn++) {
              const key = `${ce},${cn}`;
              const list = this.cells.get(key);
              if (list) list.push(triangle);
              else this.cells.set(key, [triangle]);
            }
          }
        }
      }
    }
  }

  /** The surface at map point (e, n). */
  surfaceAt(e: number, n: number): GroundSurface {
    const list = this.cells.get(`${Math.floor(e / CELL)},${Math.floor(n / CELL)}`);
    if (list?.some((t) => inTriangle(e, n, t))) return 'paved';
    return 'grass';
  }
}

function inTriangle(e: number, n: number, t: number[]): boolean {
  const side = (ae: number, an: number, be: number, bn: number) => (be - ae) * (n - an) - (bn - an) * (e - ae);
  const d1 = side(t[0], t[1], t[2], t[3]);
  const d2 = side(t[2], t[3], t[4], t[5]);
  const d3 = side(t[4], t[5], t[0], t[1]);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}
