import type { AircraftState } from '../physics/types';
import type { FlightTrack } from './flightTrack';
import type { MapData } from './mapData';
import { altitudeColor, scaleBar, toScreen, type MapView } from './mapView';
import type { MapPoint } from './projection';

/**
 * Draws the moving map on a 2D canvas: background (eNIX Island's relief, or a grid), river,
 * airports, the flight track coloured by altitude, takeoff and landing marks, the aircraft with
 * a one-minute track line, a north arrow and a scale bar. No React here: the map component calls
 * this every animation frame while the map is on screen.
 */

const DEG = Math.PI / 180;
const SANS = "500 12px Inter, ui-sans-serif, system-ui, sans-serif";
const MONO = "11px 'JetBrains Mono', ui-monospace, monospace";

export interface MapScene {
  data: MapData;
  view: MapView;
  aircraft: AircraftState | null;
  track: FlightTrack;
  background: HTMLImageElement | null;
  river: MapPoint[] | null;
  /** The mini map: fewer labels, no scale bar text clutter. */
  compact: boolean;
}

export function drawMap(ctx: CanvasRenderingContext2D, width: number, height: number, s: MapScene): void {
  const { view, data } = s;
  const at = (p: MapPoint) => toScreen(view, p, width, height);
  const mpp = view.metersPerPixel;

  // Sea / chart background.
  ctx.fillStyle = s.background ? '#1e4674' : '#0b1626';
  ctx.fillRect(0, 0, width, height);
  if (s.background && data.background) {
    const half = data.background.extent / 2;
    const tl = at({ e: -half, n: half });
    const size = data.background.extent / mpp;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(s.background, tl.x, tl.y, size, size);
  } else {
    drawGrid(ctx, width, height, view);
  }

  // River.
  if (s.river && s.river.length > 1) {
    ctx.strokeStyle = 'rgb(84, 150, 192)';
    ctx.lineWidth = Math.max(1.5, 44 / mpp);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    s.river.forEach((p, i) => {
      const q = at(p);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.stroke();
  }

  drawAirports(ctx, s, at);
  drawTrack(ctx, s, at);
  if (s.aircraft) drawAircraft(ctx, s.aircraft, s, at);
  drawNorthArrow(ctx, width, s.compact);
  if (!s.compact) drawScaleBar(ctx, height, mpp);
}

function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, view: MapView): void {
  const spacing = view.metersPerPixel > 60 ? 10_000 : view.metersPerPixel > 12 ? 2_000 : 500;
  ctx.strokeStyle = 'rgba(150, 190, 255, 0.08)';
  ctx.lineWidth = 1;
  const left = view.center.e - (width / 2) * view.metersPerPixel;
  const top = view.center.n + (height / 2) * view.metersPerPixel;
  ctx.beginPath();
  for (let e = Math.ceil(left / spacing) * spacing; e < left + width * view.metersPerPixel; e += spacing) {
    const x = width / 2 + (e - view.center.e) / view.metersPerPixel;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let n = Math.floor(top / spacing) * spacing; n > top - height * view.metersPerPixel; n -= spacing) {
    const y = height / 2 - (n - view.center.n) / view.metersPerPixel;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
}

function drawAirports(ctx: CanvasRenderingContext2D, s: MapScene, at: (p: MapPoint) => { x: number; y: number }): void {
  const mpp = s.view.metersPerPixel;
  for (const airport of s.data.airports) {
    const c = at(airport.center);
    // Zoomed out: a chart's airport symbol (a ring with the runway inside). Zoomed in: the runways.
    if (mpp > 40) {
      ctx.fillStyle = 'rgba(10, 16, 28, 0.85)';
      ctx.strokeStyle = '#d6e4ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const rw of airport.runways) {
      const a = at(rw.a);
      const b = at(rw.b);
      const w = Math.max(mpp > 40 ? 2.5 : 4, rw.widthM / mpp);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = 'rgba(10, 14, 20, 0.9)';
      ctx.lineWidth = w + 2;
      line(ctx, a, b);
      ctx.strokeStyle = mpp > 40 ? '#d6e4ff' : '#3a4250';
      ctx.lineWidth = w;
      line(ctx, a, b);
      if (mpp <= 40) {
        // Centerline and the designations at each end.
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 6]);
        line(ctx, a, b);
        ctx.setLineDash([]);
        if (mpp < 12) {
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          ctx.font = MONO;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          halo(ctx, rw.identA, a.x - Math.cos(ang) * 16, a.y - Math.sin(ang) * 16, '#ffffff');
          halo(ctx, rw.identB, b.x + Math.cos(ang) * 16, b.y + Math.sin(ang) * 16, '#ffffff');
        }
      }
    }
    // Label: ICAO code, and the name and elevation when there is room.
    if (s.compact && mpp > 40) continue;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = "700 12px 'JetBrains Mono', ui-monospace, monospace";
    const lx = c.x + (mpp > 40 ? 12 : 16);
    halo(ctx, airport.icao, lx, c.y - (s.compact ? 0 : 7), '#ffb547');
    if (!s.compact) {
      ctx.font = SANS;
      halo(ctx, `${airport.name} · ${airport.elevationFt.toLocaleString('en-US')} ft`, lx, c.y + 8, '#e6eefb');
    }
  }
}

function drawTrack(ctx: CanvasRenderingContext2D, s: MapScene, at: (p: MapPoint) => { x: number; y: number }): void {
  const pts = s.track.points;
  if (pts.length === 0) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = s.compact ? 2.5 : 3;
  const proj = s.data.projection;
  let prev = at(proj.toMap(pts[0].latitude, pts[0].longitude));
  for (let i = 1; i <= pts.length; i++) {
    // The last segment runs to the aircraft itself, so the line never lags behind it.
    const live = i === pts.length;
    if (live && !s.aircraft) break;
    const p = live ? null : pts[i];
    const q = live
      ? at(proj.toMap(s.aircraft!.latitude / DEG, s.aircraft!.longitude / DEG))
      : at(proj.toMap(p!.latitude, p!.longitude));
    const ref = live ? pts[pts.length - 1] : p!;
    ctx.strokeStyle = altitudeColor(ref.altitude, ref.phase !== 'air');
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
    prev = q;
  }
  // Takeoffs (▲ green) and landings (▼ amber).
  for (const e of s.track.events) {
    const q = at(proj.toMap(e.latitude, e.longitude));
    ctx.fillStyle = e.kind === 'takeoff' ? '#36e3c4' : '#ffb547';
    ctx.strokeStyle = 'rgba(5, 8, 15, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const d = e.kind === 'takeoff' ? -1 : 1;
    ctx.moveTo(q.x, q.y + 6 * d);
    ctx.lineTo(q.x - 6, q.y - 5 * d);
    ctx.lineTo(q.x + 6, q.y - 5 * d);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawAircraft(ctx: CanvasRenderingContext2D, a: AircraftState, s: MapScene, at: (p: MapPoint) => { x: number; y: number }): void {
  const here = s.data.projection.toMap(a.latitude / DEG, a.longitude / DEG);
  const q = at(here);
  // Where the aircraft will be in one minute at this ground speed and heading.
  if (a.groundSpeed > 2) {
    const ahead = at({ e: here.e + Math.sin(a.heading) * a.groundSpeed * 60, n: here.n + Math.cos(a.heading) * a.groundSpeed * 60 });
    ctx.strokeStyle = 'rgba(54, 227, 196, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    line(ctx, q, ahead);
    ctx.setLineDash([]);
  }
  ctx.save();
  ctx.translate(q.x, q.y);
  ctx.rotate(a.heading);
  const k = s.compact ? 0.85 : 1.1;
  ctx.scale(k, k);
  // A high-wing single, seen from above, nose up the screen.
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(1.6, -7);
  ctx.lineTo(1.6, -4);
  ctx.lineTo(11, -3);
  ctx.lineTo(11, -0.5);
  ctx.lineTo(1.4, 0.5);
  ctx.lineTo(1, 6);
  ctx.lineTo(4.5, 7);
  ctx.lineTo(4.5, 9);
  ctx.lineTo(0, 8.5);
  ctx.lineTo(-4.5, 9);
  ctx.lineTo(-4.5, 7);
  ctx.lineTo(-1, 6);
  ctx.lineTo(-1.4, 0.5);
  ctx.lineTo(-11, -0.5);
  ctx.lineTo(-11, -3);
  ctx.lineTo(-1.6, -4);
  ctx.lineTo(-1.6, -7);
  ctx.closePath();
  ctx.fillStyle = '#36e3c4';
  ctx.strokeStyle = 'rgba(5, 8, 15, 0.95)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

function drawNorthArrow(ctx: CanvasRenderingContext2D, width: number, compact: boolean): void {
  const x = width - (compact ? 18 : 34);
  const y = compact ? 20 : 34;
  ctx.fillStyle = 'rgba(10, 16, 28, 0.75)';
  ctx.beginPath();
  ctx.arc(x, y, compact ? 11 : 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e6eefb';
  ctx.beginPath();
  ctx.moveTo(x, y - (compact ? 8 : 11));
  ctx.lineTo(x + 4, y + 2);
  ctx.lineTo(x - 4, y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.font = compact ? "700 8px Inter, sans-serif" : "700 10px Inter, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', x, y + (compact ? 6 : 8));
}

function drawScaleBar(ctx: CanvasRenderingContext2D, height: number, mpp: number): void {
  const bar = scaleBar(mpp, 160);
  const x = 24;
  const y = height - 28;
  ctx.strokeStyle = 'rgba(5, 8, 15, 0.9)';
  ctx.lineWidth = 5;
  line(ctx, { x, y }, { x: x + bar.pixels, y });
  ctx.strokeStyle = '#e6eefb';
  ctx.lineWidth = 2;
  line(ctx, { x, y }, { x: x + bar.pixels, y });
  line(ctx, { x, y: y - 5 }, { x, y: y + 5 });
  line(ctx, { x: x + bar.pixels, y: y - 5 }, { x: x + bar.pixels, y: y + 5 });
  ctx.font = MONO;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  halo(ctx, bar.label, x, y - 8, '#e6eefb');
}

function line(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Text with a dark outline, readable on any background. */
function halo(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  ctx.strokeStyle = 'rgba(5, 8, 15, 0.85)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
