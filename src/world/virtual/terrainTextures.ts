import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { seededRandom } from '../island/generateIsland';

/**
 * Ground textures painted on canvases at start-up: no image files to ship, and every one tiles
 * seamlessly because each mark is drawn again on the opposite edges.
 */

type Painter = (ctx: CanvasRenderingContext2D, size: number, random: () => number, dab: Dab) => void;
type Dab = (x: number, y: number, r: number, color: string) => void;

function paint(scene: Scene, name: string, size: number, seed: number, painter: Painter): DynamicTexture {
  const texture = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const random = seededRandom(seed);
  const dab: Dab = (x, y, r, color) => {
    ctx.fillStyle = color;
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
  };
  painter(ctx, size, random, dab);
  texture.update(true);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8; // sharp at the low angles a pilot sees the ground from
  return texture;
}

/** Grass: blades of slightly different greens, with darker and drier patches. */
export function grassTexture(scene: Scene): DynamicTexture {
  return paint(scene, 'grassTexture', 256, 12345, (ctx, size, random, dab) => {
    ctx.fillStyle = '#4c6b34';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 40; i++) dab(random() * size, random() * size, 10 + random() * 22, `rgba(${random() < 0.5 ? '96,118,52' : '52,80,38'},0.25)`);
    for (let i = 0; i < 2600; i++) {
      const g = 70 + Math.floor(random() * 60);
      dab(random() * size, random() * size, 0.6 + random() * 1.1, `rgba(${Math.floor(g * 0.6)},${g + 20},${Math.floor(g * 0.4)},0.55)`);
    }
  });
}

/** Rock: grey-brown stone with cracks and lighter facets. */
export function rockTexture(scene: Scene): DynamicTexture {
  return paint(scene, 'rockTexture', 256, 777, (ctx, size, random, dab) => {
    ctx.fillStyle = '#6d665c';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const v = 80 + Math.floor(random() * 70);
      dab(random() * size, random() * size, 6 + random() * 20, `rgba(${v + 8},${v},${v - 10},0.35)`);
    }
    for (let i = 0; i < 1600; i++) {
      const v = 60 + Math.floor(random() * 90);
      dab(random() * size, random() * size, 0.5 + random() * 1.4, `rgba(${v},${v - 4},${v - 10},0.6)`);
    }
    ctx.strokeStyle = 'rgba(40,36,32,0.55)';
    for (let i = 0; i < 26; i++) {
      ctx.lineWidth = 0.6 + random();
      let x = random() * size;
      let y = random() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (random() - 0.5) * 40;
        y += (random() - 0.5) * 40;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
}

/** Sand: pale fine grain with ripples of slightly darker wet sand. */
export function sandTexture(scene: Scene): DynamicTexture {
  return paint(scene, 'sandTexture', 256, 4242, (ctx, size, random, dab) => {
    ctx.fillStyle = '#cdb98f';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 30; i++) dab(random() * size, random() * size, 12 + random() * 30, 'rgba(176,156,118,0.22)');
    for (let i = 0; i < 3000; i++) {
      const v = 170 + Math.floor(random() * 60);
      dab(random() * size, random() * size, 0.5 + random() * 0.8, `rgba(${v},${v - 14},${v - 44},0.5)`);
    }
  });
}

/** Large soft blotches (grey), sampled at kilometer scale to break up the tiling. */
export function macroTexture(scene: Scene): DynamicTexture {
  return paint(scene, 'macroTexture', 256, 99, (ctx, size, random, dab) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 140; i++) {
      const v = Math.floor(random() * 255);
      dab(random() * size, random() * size, 8 + random() * 40, `rgba(${v},${v},${v},0.18)`);
    }
  });
}

/**
 * A normal map of small wind waves, tileable: the sum of a few sine waves whose frequencies are
 * whole numbers of cycles per tile, so the edges match.
 */
export function waveNormalTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const texture = new DynamicTexture('waveNormals', { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const random = seededRandom(31);
  const waves = Array.from({ length: 14 }, () => {
    const kx = Math.round((random() - 0.5) * 16);
    const ky = Math.round((random() - 0.3) * 12) || 1;
    return { kx, ky, amp: 1 / Math.hypot(kx, ky), phase: random() * Math.PI * 2 };
  });
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const a = ((w.kx * x + w.ky * y) / size) * Math.PI * 2 + w.phase;
        const c = Math.cos(a) * w.amp;
        dx += c * w.kx;
        dy += c * w.ky;
      }
      const nx = -dx * 0.09;
      const ny = -dy * 0.09;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      image.data[i] = Math.round((nx / len * 0.5 + 0.5) * 255);
      image.data[i + 1] = Math.round((ny / len * 0.5 + 0.5) * 255);
      image.data[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  texture.update(false);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  return texture;
}

/** Asphalt: dark binder with light and dark aggregate grains (tiled every few meters). */
export function asphaltTexture(scene: Scene): DynamicTexture {
  return paint(scene, 'asphaltTexture', 256, 2718, (ctx, size, random, dab) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 26; i++) {
      const v = 110 + Math.floor(random() * 40);
      dab(random() * size, random() * size, 14 + random() * 30, `rgba(${v},${v},${v},0.25)`);
    }
    for (let i = 0; i < 5200; i++) {
      const v = random() < 0.5 ? 40 + Math.floor(random() * 50) : 150 + Math.floor(random() * 90);
      dab(random() * size, random() * size, 0.4 + random() * 0.9, `rgba(${v},${v},${v - 4},0.55)`);
    }
  });
}

/**
 * Concrete apron: 5 m slabs (the texture spans 4 × 4 of them, 20 m) with sealed joints, each
 * slab a slightly different shade, fine grain and a few stains.
 */
export function concreteTexture(scene: Scene): DynamicTexture {
  return paint(scene, 'concreteTexture', 512, 1618, (ctx, size, random, dab) => {
    const slab = size / 4;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const v = 196 + Math.floor((random() - 0.5) * 12);
        ctx.fillStyle = `rgb(${v},${v - 2},${v - 8})`;
        ctx.fillRect(i * slab, j * slab, slab, slab);
      }
    for (let i = 0; i < 9000; i++) {
      const v = 150 + Math.floor(random() * 100);
      dab(random() * size, random() * size, 0.4 + random() * 0.7, `rgba(${v},${v},${v - 6},0.35)`);
    }
    for (let i = 0; i < 10; i++) dab(random() * size, random() * size, 8 + random() * 30, 'rgba(70,64,56,0.035)');
    ctx.fillStyle = 'rgba(60,58,54,0.5)';
    for (let k = 0; k < 4; k++) {
      ctx.fillRect(k * slab, 0, 1.5, size);
      ctx.fillRect(0, k * slab, size, 1.5);
    }
  });
}

/**
 * Tyre rubber on a runway's touchdown zone: dark streaks along the runway (v), gathered in the
 * two bands the main wheels touch (u across, 0–1), with a transparent background.
 */
export function rubberTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const texture = new DynamicTexture('rubberTexture', { width: size, height: size }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const random = seededRandom(5150);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    // Two bands either side of the centerline, fading towards the edges.
    const band = random() < 0.5 ? 0.3 : 0.7;
    const x = (band + (random() + random() + random() - 1.5) * 0.17) * size;
    const edge = Math.min(x, size - x) / (size * 0.5);
    const alpha = 0.05 + 0.12 * random() * Math.min(1, edge * 2.5);
    const y = random() * size;
    const length = 20 + random() * 120;
    ctx.fillStyle = `rgba(14,14,14,${alpha.toFixed(3)})`;
    // Drawn twice across the top and bottom edges so the texture tiles along the runway.
    for (const dy of [-size, 0]) ctx.fillRect(x, y + dy, 0.6 + random() * 2.2, length);
  }
  texture.update(true);
  texture.hasAlpha = true;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}
