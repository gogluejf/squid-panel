// RegionCanvas — freehand pink highlight overlay on a displayed image.
//
// Press and drag with finger or mouse: every swipe paints a thick pink
// band (uniform opacity 0.45) onto a canvas layered over the <img>. The
// union of all strokes IS the region — no shape guessing.
//
// Opacity uniformity: strokes are rasterized ONCE into an opaque
// offscreen mask canvas, and the visible canvas just draws that mask
// with a single globalAlpha. Overlapping strokes therefore never
// darken the fill, and there is no separate "edge" pass — center and
// contour are the same pink everywhere, no matter how many times the
// user passes over an area.
//
// Gesture rules:
//   • Parent view: quick tap (1 finger, < 300ms, < 8px) → opens
//     fullscreen. The parent never draws — it only displays strokes
//     already drawn (and offers undo).
//   • Fullscreen: 1 finger / mouse drag → draw a stroke
//   • 2-finger pinch → zoom/pan the whole image (drawing pauses)
// App's touch handlers ignore gestures starting on
// `.region-canvas` / `.region-wrap` (see App.tsx).
//
// Drawing state lives in the caller-owned RegionStore (App), NOT in
// this component. Mounting/unmounting (parent ⇄ fullscreen) never
// loses strokes; `onChange` only emits, App mutates the store.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  normalizePoint,
  type ImageRegion,
  type RegionStore,
  type Stroke,
  type StrokePoint,
} from './regionGeometry';

export interface RegionCanvasProps {
  /** The image element's src (already resolved to :9377 /file URL). */
  src: string;
  /** The image's real server path (spec `path`) — sent back with geometry. */
  path: string;
  /** Caller-owned shared state (App's regionsRef entry). */
  store: RegionStore;
  /** Called with the current region (or null when nothing drawn). */
  onChange: (region: ImageRegion | null) => void;
  /** Tap-to-expand handler — only the parent view passes one. */
  onOpenFullscreen?: () => void;
  /** Fullscreen chrome: grey circle ✕ on top, undo below it. */
  fullscreen?: boolean;
  /** Fullscreen only: close the editor. */
  onClose?: () => void;
}

const STROKE_WIDTH = 0.09; // normalized (fraction of image width) — wide brush
const PINK = '#ff2d95';
const PINK_ALPHA = 0.45;
const TAP_MAX_MS = 300;
const TAP_MAX_PX = 8;
const MIN_SCALE = 1;
const MAX_SCALE = 4;

interface ViewTransform {
  scale: number;
  tx: number; // px offset of the image's top-left in wrap space
  ty: number;
}

export function RegionCanvas({ src, path, store, onChange, onOpenFullscreen, fullscreen, onClose }: RegionCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  // View zoom/pan, local to this mount (fullscreen and parent each have
  // their own; the drawing state is shared via `store`).
  const viewRef = useRef<ViewTransform>({ scale: 1, tx: 0, ty: 0 });
  // Render-state mirror of "at least one finished stroke": the undo button
  // must appear/disappear immediately, which a ref read during render
  // never triggers (it only updated on unrelated re-renders).
  const [hasStrokes, setHasStrokes] = useState(store.strokes.length > 0);
  const drawingRef = useRef<Stroke | null>(null);
  // Per-pointer positions for pinch handling.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; mid: { x: number; y: number }; view: ViewTransform } | null>(null);
  const tapRef = useRef<{ startX: number; startY: number; startT: number } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const storeRef = useRef(store);
  storeRef.current = store;
  const pathRef = useRef(path);
  pathRef.current = path;
  const fullscreenRef = useRef(!!fullscreen);
  fullscreenRef.current = !!fullscreen;
  const openRef = useRef(onOpenFullscreen);
  openRef.current = onOpenFullscreen;

  const applyView = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const { scale, tx, ty } = viewRef.current;
    wrap.style.transform = scale === 1
      ? ''
      : `translate(${tx}px, ${ty}px) scale(${scale})`;
  }, []);

  // Rasterize every stroke (opaque) into the offscreen mask. The mask is
  // the region: union of thick bands, no alpha arithmetic.
  const rebuildMask = useCallback((w: number, h: number, dpr: number) => {
    let mask = maskRef.current;
    if (!mask) {
      mask = document.createElement('canvas');
      maskRef.current = mask;
    }
    const needW = Math.round(w * dpr), needH = Math.round(h * dpr);
    if (mask.width !== needW || mask.height !== needH) {
      mask.width = needW;
      mask.height = needH;
    }
    const ctx = mask.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PINK;
    ctx.fillStyle = PINK;
    const drawStroke = (stroke: Stroke) => {
      if (!stroke.points.length) return;
      if (stroke.points.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke.points[0].x * w, stroke.points[0].y * h,
                (stroke.width * w) / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (const p of stroke.points.slice(1)) {
        ctx.lineTo(p.x * w, p.y * h);
      }
      ctx.lineWidth = stroke.width * w;
      ctx.stroke();
    };
    for (const s of storeRef.current.strokes) drawStroke(s);
    if (drawingRef.current) drawStroke(drawingRef.current);
  }, []);

  // Visible canvas = mask drawn once at uniform alpha. Clearing and
  // redrawing from the mask each frame keeps overlap from darkening.
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = img.clientWidth, h = img.clientHeight;
    if (w === 0 || h === 0) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!storeRef.current.strokes.length && !drawingRef.current) return;
    rebuildMask(w, h, dpr);
    if (!maskRef.current) return;
    ctx.globalAlpha = PINK_ALPHA;
    ctx.drawImage(maskRef.current, 0, 0, w, h);
    ctx.globalAlpha = 1;
  }, [rebuildMask]);

  const emit = useCallback(() => {
    const st = storeRef.current;
    if (!st.natural || !st.strokes.length) {
      onChangeRef.current(null);
      return;
    }
    onChangeRef.current({
      path: pathRef.current,
      width: st.natural.width,
      height: st.natural.height,
      strokes: st.strokes,
    });
  }, []);

  // When the shared store changes (e.g. undo pressed in the other view),
  // refresh the local button state and repaint.
  const strokesCount = store.strokes.length;
  useEffect(() => { setHasStrokes(strokesCount > 0); redraw(); }, [strokesCount, redraw]);

  // Resize → repaint at the new box. Zoom stays 1:1 with the box.
  useEffect(() => {
    const onResize = () => redraw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [redraw]);

  const pointFromEvent = (e: React.PointerEvent): StrokePoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return normalizePoint(e.clientX, e.clientY, canvas.getBoundingClientRect());
  };

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      // Second finger → pinch. Cancel any in-flight stroke (a draw that
      // was started before the second finger down is discarded).
      const pts = [...pointersRef.current.values()];
      pinchRef.current = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
        view: { ...viewRef.current },
      };
      drawingRef.current = null;
      return;
    }
    const p = pointFromEvent(e);
    if (!p) return;
    tapRef.current = { startX: e.clientX, startY: e.clientY, startT: performance.now() };
    // Parent view is display-only: track the tap, but start no stroke.
    // Fullscreen starts a stroke immediately (single-point dot shows
    // while drawing; a lone tap is dropped on release).
    if (fullscreenRef.current) {
      drawingRef.current = { points: [p], width: STROKE_WIDTH };
      setHasStrokes(true);
      redraw();
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pinchRef.current && pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const start = pinchRef.current;
      const wrap = wrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE,
        start.view.scale * (dist / Math.max(1, start.dist))));
      // Keep the image point under the pinch midpoint fixed.
      const sx = (start.mid.x - rect.left) / start.view.scale;
      const sy = (start.mid.y - rect.top) / start.view.scale;
      viewRef.current = {
        scale,
        tx: mid.x - rect.left - sx * scale,
        ty: mid.y - rect.top - sy * scale,
      };
      applyView();
      return;
    }
    if (!drawingRef.current) return;
    if (tapRef.current && Math.hypot(e.clientX - tapRef.current.startX, e.clientY - tapRef.current.startY) > TAP_MAX_PX) {
      tapRef.current = null; // moved too far → it's a draw, not a tap
    }
    const p = pointFromEvent(e);
    if (!p) return;
    const last = drawingRef.current.points[drawingRef.current.points.length - 1];
    // Skip sub-pixel jitter so polylines stay lean.
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.002) return;
    drawingRef.current.points.push(p);
    redraw();
  }

  function onPointerEnd(e: React.PointerEvent) {
    try { canvasRef.current?.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size > 0) return; // still pinching
    // Parent view: any pointer-up is a tap candidate — open fullscreen
    // on a quick, barely-moved press; otherwise do nothing (no draw).
    if (!fullscreenRef.current && tapRef.current) {
      const dt = performance.now() - tapRef.current.startT;
      const moved = Math.hypot(e.clientX - tapRef.current.startX, e.clientY - tapRef.current.startY);
      tapRef.current = null;
      if (dt <= TAP_MAX_MS && moved <= TAP_MAX_PX && openRef.current) {
        openRef.current();
      }
      return;
    }
    if (!drawingRef.current) return; // pinch cancelled the stroke already
    const finished = drawingRef.current;
    drawingRef.current = null;
    // A lone tap (1 point) in fullscreen is not a region — drop it.
    if (finished.points.length >= 2) {
      const st = storeRef.current;
      st.strokes = [...st.strokes, { ...finished, id: st.nextId++ }];
      setHasStrokes(true);
      emit();
    } else {
      setHasStrokes(storeRef.current.strokes.length > 0);
    }
    redraw();
  }

  // Undo removes ONLY the last finished shape, in the shared store.
  // Empty list → emit null; the button disappears in both views.
  function undo() {
    const st = storeRef.current;
    if (!st.strokes.length) return;
    st.strokes = st.strokes.slice(0, -1);
    setHasStrokes(st.strokes.length > 0);
    redraw();
    emit();
  }

  const undoButton = hasStrokes ? (
    <button
      type="button"
      className="region-undo-btn"
      aria-label="Undo last drawn region"
      title="Undo last region"
      onClick={undo}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="region-undo-icon">
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5V17" />
      </svg>
    </button>
  ) : null;

  return (
    <div className={`region-wrap${fullscreen ? ' region-fullscreen' : ''}`} ref={wrapRef}>
      <img
        ref={imgRef}
        className="media-image"
        src={src}
        alt={`media: ${path}`}
        onLoad={e => {
          const img = e.currentTarget;
          const st = storeRef.current;
          if (!st.natural) {
            st.natural = { width: img.naturalWidth, height: img.naturalHeight };
          }
          redraw();
          emit();
        }}
      />
      <canvas
        ref={canvasRef}
        className="region-canvas"
        aria-label="Draw a highlight region on this image"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      />
      {fullscreen ? (
        <>
          {onClose && (
            <button
              type="button"
              className="region-close-btn"
              aria-label="Close image"
              title="Close"
              onClick={onClose}
            >
              ✕
            </button>
          )}
          <div className="region-undo-slot">{undoButton}</div>
        </>
      ) : undoButton}
    </div>
  );
}
