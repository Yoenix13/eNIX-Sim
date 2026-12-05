import { describe, expect, it } from 'vitest';
import { broadleafMesh, coniferMesh, type TreeMesh } from './treeModels';

const all: [string, TreeMesh][] = [
  ['conifer near', coniferMesh('near')],
  ['conifer far', coniferMesh('far')],
  ['broadleaf near', broadleafMesh('near')],
  ['broadleaf far', broadleafMesh('far')],
];

describe('tree shapes', () => {
  it.each(all)('%s: one meter tall, standing on the origin, compact', (_, m) => {
    let minY = Infinity;
    let maxY = -Infinity;
    let maxR = 0;
    for (let i = 0; i < m.positions.length; i += 3) {
      minY = Math.min(minY, m.positions[i + 1]);
      maxY = Math.max(maxY, m.positions[i + 1]);
      maxR = Math.max(maxR, Math.hypot(m.positions[i], m.positions[i + 2]));
    }
    expect(maxY).toBeCloseTo(1, 1);
    expect(minY).toBeGreaterThan(-0.05);
    expect(minY).toBeLessThan(0.2);
    expect(maxR).toBeLessThan(0.5);
    expect(m.colors.length / 4).toBe(m.positions.length / 3);
    expect(m.normals.length).toBe(m.positions.length);
  });

  it.each(all)('%s: faces are clockwise seen from outside (Babylon.js front faces)', (_, m) => {
    const p = m.positions;
    const nr = m.normals;
    const ix = m.indices;
    for (let k = 0; k < ix.length; k += 3) {
      const [a, b, c] = [ix[k] * 3, ix[k + 1] * 3, ix[k + 2] * 3];
      const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
      const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const out = [0, 1, 2].map((d) => nr[a + d] + nr[b + d] + nr[c + d]);
      expect(cross[0] * out[0] + cross[1] * out[1] + cross[2] * out[2]).toBeLessThan(0);
    }
  });

  it('stay cheap enough for thousands of copies', () => {
    const tris = (m: TreeMesh) => m.indices.length / 3;
    expect(tris(coniferMesh('near'))).toBeLessThanOrEqual(110);
    expect(tris(broadleafMesh('near'))).toBeLessThanOrEqual(240);
    expect(tris(coniferMesh('far'))).toBeLessThanOrEqual(12);
    expect(tris(broadleafMesh('far'))).toBeLessThanOrEqual(30);
  });
});
