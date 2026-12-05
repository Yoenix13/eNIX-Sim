import { useEffect, useRef, useState } from 'react';
import { drawMap } from '../map/drawMap';
import { trackToCsv, trackToGpx, trackToKml, type FlightTrack } from '../map/flightTrack';
import type { MapData } from '../map/mapData';
import { formatCoordinate, formatDuration, pan, zoomAt, type MapView } from '../map/mapView';
import type { MapPoint } from '../map/projection';
import type { AircraftState } from '../physics/types';
import { feet, headingDeg, knots, M_TO_FT } from './format';

const DEG = Math.PI / 180;
const NM = 1852;

/** The island's relief picture, loaded once and shared by the mini map and the full map. */
const images = new Map<string, HTMLImageElement>();
function loadImage(url: string): HTMLImageElement {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    images.set(url, img);
  }
  return img;
}

/** The river's course, fetched once (it is in the island's small data file). */
let riverCache: Promise<MapPoint[]> | null = null;
function loadRiver(islandUrl: string): Promise<MapPoint[]> {
  riverCache ??= fetch(`${islandUrl}island.json`)
    .then((r) => r.json() as Promise<{ river: [number, number, number][] }>)
    .then((d) => d.river.map(([e, n]) => ({ e, n })))
    .catch(() => []);
  return riverCache;
}

interface Props {
  data: MapData;
  islandUrl: string;
  /** Live aircraft state (the telemetry snapshot, a few times a second). */
  aircraft: AircraftState | null;
  track: FlightTrack;
  trackStarted: Date;
  /** `full`: the whole screen (M). `mini`: a small map in the corner that follows the aircraft (N). */
  mode: 'full' | 'mini';
  onClose: () => void;
  onClearTrack?: () => void;
}

/**
 * The moving map. The canvas is redrawn every animation frame (smooth panning and zooming);
 * the aircraft position comes from the telemetry snapshot. Wheel zooms around the pointer, a drag
 * pans (and stops following the aircraft); Follow brings it back.
 */
export function MapPanel({ data, islandUrl, aircraft, track, trackStarted, mode, onClose, onClearTrack }: Props) {
  const compact = mode === 'mini';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [follow, setFollow] = useState(true);
  const view = useRef<MapView>({ center: data.home, metersPerPixel: compact ? 35 : 60 });
  const aircraftRef = useRef(aircraft);
  aircraftRef.current = aircraft;
  const followRef = useRef(follow);
  followRef.current = follow;
  const [river, setRiver] = useState<MapPoint[] | null>(null);

  useEffect(() => {
    if (data.background) void loadRiver(islandUrl).then(setRiver);
  }, [data.background, islandUrl]);

  // Draw loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const background = data.background ? loadImage(data.background.url) : null;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const a = aircraftRef.current;
      if (followRef.current && a) view.current = { ...view.current, center: data.projection.toMap(a.latitude / DEG, a.longitude / DEG) };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMap(ctx, w, h, {
        data,
        view: view.current,
        aircraft: a,
        track,
        background: background?.complete && background.naturalWidth > 0 ? background : null,
        river,
        compact,
      });
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [data, track, river, compact]);

  // Wheel zoom (a native listener: React's wheel events cannot be cancelled).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const r = canvas.getBoundingClientRect();
      // Following, zoom about the aircraft (the middle); otherwise about the pointer.
      const x = followRef.current ? r.width / 2 : e.clientX - r.left;
      const y = followRef.current ? r.height / 2 : e.clientY - r.top;
      view.current = zoomAt(view.current, Math.exp(-e.deltaY * 0.0015), x, y, r.width, r.height);
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, []);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (compact) return;
    drag.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    drag.current = { x: e.clientX, y: e.clientY };
    view.current = pan(view.current, dx, dy);
    if (followRef.current) setFollow(false);
  };
  const onPointerUp = () => (drag.current = null);

  const zoomButton = (factor: number) => {
    const c = canvasRef.current;
    if (!c) return;
    view.current = zoomAt(view.current, factor, c.clientWidth / 2, c.clientHeight / 2, c.clientWidth, c.clientHeight);
  };

  const download = (text: string, ext: string, type: string) => {
    const stamp = trackStarted.toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `enix-sim-flight-${stamp}.${ext}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };
  const flightName = `eNIX Sim flight ${trackStarted.toISOString().slice(0, 16).replace('T', ' ')}`;

  if (compact) {
    return (
      <aside className="minimap glass" aria-label="Mini map">
        <canvas ref={canvasRef} className="minimap__canvas" />
        <div className="minimap__zoom">
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => zoomButton(1.6)} aria-label="Zoom in">+</button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => zoomButton(1 / 1.6)} aria-label="Zoom out">−</button>
        </div>
      </aside>
    );
  }

  const landings = track.events.filter((e) => e.kind === 'landing');
  const lastLanding = landings[landings.length - 1];
  const highest = track.highest;
  return (
    <div className="map" role="dialog" aria-label="Map">
      <canvas
        ref={canvasRef}
        className={`map__canvas${follow ? '' : ' map__canvas--free'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <aside className="map__panel glass">
        <div className="graphics__head">
          <span className="label">Map · flight track</span>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={onClose} aria-label="Close map">
            ✕
          </button>
        </div>
        {aircraft && (
          <dl className="map__facts map__facts--live">
            <Fact label="Position" value={`${formatCoordinate(aircraft.latitude / DEG, 'lat')}\n${formatCoordinate(aircraft.longitude / DEG, 'lon')}`} />
            <Fact label="Altitude" value={`${feet(aircraft.altitudeMsl)} ft`} />
            <Fact label="Ground speed" value={`${knots(aircraft.groundSpeed)} kt`} />
            <Fact label="Heading" value={`${headingDeg(aircraft.heading)}°`} />
          </dl>
        )}
        <div className="divider" />
        <dl className="map__facts">
          <Fact label="Flight time" value={formatDuration(track.duration)} />
          <Fact label="Distance" value={`${(track.distanceFlown / NM).toFixed(1)} NM`} />
          <Fact label="Highest" value={highest === null ? '—' : `${Math.round((highest * M_TO_FT) / 10) * 10} ft`} />
          <Fact
            label="Landings"
            value={landings.length === 0 ? '0' : `${landings.length} · last ${Math.round((lastLanding.touchdownRate ?? 0) * M_TO_FT * 60)} fpm`}
          />
        </dl>
        <div className="graphics__options map__buttons">
          <button type="button" className={`chip${follow ? ' chip--active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setFollow(!follow)}>
            Follow
          </button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => zoomButton(1.6)} aria-label="Zoom in">+</button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => zoomButton(1 / 1.6)} aria-label="Zoom out">−</button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={onClearTrack}>
            Clear track
          </button>
        </div>
        <div className="label map__export-label">Export track</div>
        <div className="graphics__options map__buttons">
          <button type="button" className="chip" disabled={track.points.length < 2} onMouseDown={(e) => e.preventDefault()} onClick={() => download(trackToGpx(track, flightName, trackStarted), 'gpx', 'application/gpx+xml')}>
            GPX
          </button>
          <button type="button" className="chip" disabled={track.points.length < 2} onMouseDown={(e) => e.preventDefault()} onClick={() => download(trackToKml(track, flightName), 'kml', 'application/vnd.google-earth.kml+xml')}>
            KML
          </button>
          <button type="button" className="chip" disabled={track.points.length < 2} onMouseDown={(e) => e.preventDefault()} onClick={() => download(trackToCsv(track), 'csv', 'text/csv')}>
            CSV
          </button>
        </div>
        <div className="map__legend" aria-label="Track colours">
          <span className="label">Track</span>
          <span className="map__ramp" />
          <span className="map__ramp-labels">
            <span>0</span>
            <span>5,000</span>
            <span>10,000 ft</span>
          </span>
        </div>
        <p className="map__hint">Scroll to zoom, drag to look around. M closes the map, N shows or hides the mini map.</p>
      </aside>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="map__fact">
      <dt className="label">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
