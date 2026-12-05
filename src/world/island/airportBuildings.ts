/**
 * The buildings of an airport as simple solids (boxes, vertical prisms, arched roofs), from its
 * JSON layout: the terminal with its concourse, main hall and jet bridges, the control tower,
 * hangars, the fuel station and its tanks, and the clubhouse of a small airfield. The renderer turns each into a mesh by material.
 *
 * Also the shadows they cast on the flat airport ground for a given sun, as polygons (each solid's
 * corners projected along the sun's rays, wrapped in their convex hull): the sun's real-time
 * shadow map only covers a few meters around the aircraft. Pure and tested.
 */
import { gridToMap, type AirportFile } from './airportLayout';

export type BuildingMaterial =
  | 'glass'
  | 'cladding'
  | 'concrete'
  | 'roof'
  | 'white'
  | 'metal'
  | 'hangarWall'
  | 'hangarDoor'
  | 'towerGlass'
  | 'sign';

export interface BuildingPart {
  shape: 'box' | 'prism' | 'arch';
  material: BuildingMaterial;
  /** Map meters: the middle of the part's footprint. */
  e: number;
  n: number;
  /** Bottom of the part above the ground, m. */
  base: number;
  /** Along the grid's x (box, arch), or the bottom diameter (prism), m. */
  width: number;
  /** Along the grid's y (box, arch: the arch's length), m. */
  depth: number;
  /** Height (arch: its rise), m. */
  height: number;
  /** Prism: number of sides and top diameter. */
  sides?: number;
  topWidth?: number;
}

export interface AirportBuildings {
  parts: BuildingPart[];
  /** The grid heading, radians: boxes and arches are turned to the grid. */
  gridHeading: number;
  /** The terminal's name board: its face's middle (map), bottom, size, and the way it faces. */
  nameBoards: { e: number; n: number; base: number; width: number; height: number; facing: [number, number]; text: string }[];
}

const CONCOURSE_DEPTH = 22;
const CONCOURSE_HEIGHT = 10;

export function buildAirportBuildings(file: AirportFile): AirportBuildings {
  const parts: BuildingPart[] = [];
  const nameBoards: AirportBuildings['nameBoards'] = [];
  const h = (file.grid.headingDeg * Math.PI) / 180;
  // The grid's -y, in map terms: the way building fronts face.
  const front: [number, number] = [Math.cos(h), -Math.sin(h)];

  /** A part placed by its footprint's middle in grid meters. */
  const put = (part: Omit<BuildingPart, 'e' | 'n'>, x: number, y: number) => {
    const m = gridToMap(file, [x, y]);
    parts.push({ ...part, e: m.e, n: m.n });
  };
  const box = (material: BuildingMaterial, x: number, y: number, width: number, depth: number, base: number, height: number) =>
    put({ shape: 'box', material, base, width, depth, height }, x, y);
  const prism = (material: BuildingMaterial, x: number, y: number, diameter: number, base: number, height: number, sides: number, topDiameter = diameter) =>
    put({ shape: 'prism', material, base, width: diameter, depth: diameter, height, sides, topWidth: topDiameter }, x, y);

  for (const b of file.buildings) {
    const back = b.y + b.depth;
    if (b.kind === 'terminal') {
      // A long, low glass concourse along the apron and a taller main hall behind its middle.
      box('concrete', b.x, b.y + CONCOURSE_DEPTH / 2, b.width, CONCOURSE_DEPTH, 0, 0.8);
      box('glass', b.x, b.y + CONCOURSE_DEPTH / 2, b.width - 1, CONCOURSE_DEPTH - 1, 0.8, CONCOURSE_HEIGHT - 0.8);
      box('roof', b.x, b.y + CONCOURSE_DEPTH / 2, b.width + 3, CONCOURSE_DEPTH + 3, CONCOURSE_HEIGHT, 0.9);
      const hallWidth = b.width * 0.45;
      const hallDepth = b.depth - CONCOURSE_DEPTH;
      const hallY = b.y + CONCOURSE_DEPTH + hallDepth / 2;
      box('glass', b.x, hallY, hallWidth, hallDepth, 0, b.height - 1.4);
      // A deep white roof floating over the hall, overhanging 5 m all round.
      box('white', b.x, hallY - 1.5, hallWidth + 10, hallDepth + 10, b.height - 1.4, 1.4);
      // Plant on the roofs.
      for (const dx of [-0.3, 0.3]) box('metal', b.x + dx * hallWidth, hallY + 6, 14, 8, b.height, 2.2);
      for (const dx of [-0.42, 0.42]) box('metal', b.x + dx * b.width, b.y + CONCOURSE_DEPTH / 2, 8, 6, CONCOURSE_HEIGHT + 0.9, 1.6);
      // The name over the hall's airside glass, above the concourse roof.
      const board = gridToMap(file, [b.x, b.y + CONCOURSE_DEPTH - 0.15]);
      nameBoards.push({
        e: board.e,
        n: board.n,
        base: CONCOURSE_HEIGHT + 1.6,
        width: Math.min(hallWidth * 0.8, 90),
        height: 3.2,
        facing: front,
        text: file.name,
      });
      // A jet bridge for each large stand in front of the terminal, parked by the aircraft's
      // forward left door (the main wheels stop at the stand; the door is about 16 m ahead).
      for (const stand of file.stands) {
        const node = file.nodes[stand.node];
        if (stand.size !== 'large' || !node) continue;
        if (Math.abs(node.x - b.x) > b.width / 2 || b.y - node.y > 70 || b.y < node.y) continue;
        const x = node.x - 4;
        const doorY = node.y + 16;
        const rotundaY = b.y - 3;
        prism('cladding', x, rotundaY, 4.5, 0, 5.2, 12);
        box('metal', x, (rotundaY + doorY) / 2, 3, rotundaY - doorY, 3.3, 3);
        box('metal', x, doorY + 3, 1.6, 0.8, 0, 3.3); // the wheeled leg
        box('metal', x, doorY + 3, 2.6, 1.4, 0, 0.7);
      }
    } else if (b.kind === 'hangar') {
      // Ribbed metal walls, a barrel-vault roof, and the big sliding doors on the apron side.
      const wall = b.height * 0.6;
      box('hangarWall', b.x, b.y + b.depth / 2, b.width, b.depth, 0, wall);
      put({ shape: 'arch', material: 'roof', base: wall, width: b.width + 0.6, depth: b.depth + 0.6, height: b.height - wall }, b.x, b.y + b.depth / 2);
      box('hangarDoor', b.x, b.y - 0.1, b.width - 4, 0.4, 0, wall - 0.6);
      box('concrete', b.x, back - 6, 6, 4, 0, 3); // offices at the back
    } else if (b.kind === 'fuel') {
      // A canopy on four columns over a pump island.
      box('white', b.x, b.y + b.depth / 2, b.width, b.depth, b.height - 0.9, 0.9);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) box('metal', b.x + sx * (b.width / 2 - 1.2), b.y + b.depth / 2 + sy * (b.depth / 2 - 1.2), 0.35, 0.35, 0, b.height - 0.9);
      box('concrete', b.x, b.y + b.depth / 2, b.width * 0.55, 1.3, 0, 0.25);
      for (const sx of [-1, 1]) box('metal', b.x + sx * b.width * 0.15, b.y + b.depth / 2, 0.9, 0.6, 0.25, 1.6);
    } else if (b.kind === 'clubhouse') {
      // A small flying club: white walls, a glass front facing the field, a flat roof overhanging
      // the terrace in front.
      box('white', b.x, b.y + b.depth / 2, b.width, b.depth, 0, b.height - 0.5);
      box('glass', b.x, b.y - 0.05, b.width * 0.7, 0.3, 0.9, b.height - 2.2);
      box('roof', b.x, b.y + b.depth / 2 - 1, b.width + 1.6, b.depth + 3.2, b.height - 0.5, 0.45);
    } else if (b.kind === 'tanks') {
      // Two fuel tanks in a low bund wall.
      box('concrete', b.x, b.y + b.depth / 2, b.width, b.depth, 0, 0.9);
      for (const sx of [-1, 1]) prism('white', b.x + sx * b.width * 0.25, b.y + b.depth / 2, b.depth * 0.7, 0.9, b.height - 0.9, 20);
    }
  }

  // ---- The control tower: offices at the foot, a shaft, the glass cab and its roof ----
  const t = file.tower;
  if (t.kind === 'viewpoint') return { parts, gridHeading: h, nameBoards };
  const eye = t.heightM;
  const cabFloor = eye - 1.6;
  box('cladding', t.x, t.y + 9, 20, 12, 0, 5);
  prism('concrete', t.x, t.y, 6.5, 0, cabFloor - 0.6, 16, 5.5);
  prism('white', t.x, t.y, 9.5, cabFloor - 1.4, 1.4, 8, 10.5);
  // Glass leaning outwards (so the controllers see no reflections), 3.8 m tall.
  prism('towerGlass', t.x, t.y, 9, cabFloor, 3.8, 8, 10.4);
  prism('white', t.x, t.y, 11.6, cabFloor + 3.8, 0.6, 8, 11.6);
  prism('metal', t.x, t.y, 0.3, cabFloor + 4.4, 5, 6);
  return { parts, gridHeading: h, nameBoards };
}

/**
 * The shadow every part casts on flat ground for a sun in direction `toSun` (scene axes: x east,
 * y up, z south; unit, y > 0): its corners carried down the sun's rays to the ground, wrapped
 * in a convex hull. Map meters (east, north).
 */
export function buildingShadows(buildings: AirportBuildings, toSun: { x: number; y: number; z: number }): [number, number][][] {
  // Ground shift per meter of height, in map axes (north = -z).
  const shift: [number, number] = [-toSun.x / toSun.y, toSun.z / toSun.y];
  const h = buildings.gridHeading;
  const ax: [number, number] = [Math.sin(h), Math.cos(h)];
  const ay: [number, number] = [-Math.cos(h), Math.sin(h)];
  return buildings.parts.map((part) => {
    const halfW = part.shape === 'prism' ? Math.max(part.width, part.topWidth ?? part.width) / 2 : part.width / 2;
    const halfD = part.shape === 'prism' ? halfW : part.depth / 2;
    const points: [number, number][] = [];
    for (const z of [part.base, part.base + part.height]) {
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        points.push([
          part.e + ax[0] * sx * halfW + ay[0] * sy * halfD + shift[0] * z,
          part.n + ax[1] * sx * halfW + ay[1] * sy * halfD + shift[1] * z,
        ]);
      }
    }
    return convexHull(points);
  });
}

/** Convex hull, anticlockwise (Andrew's monotone chain). */
export function convexHull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
