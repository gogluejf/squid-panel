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
// Pointer events only (touch-action: none, so a swipe never scrolls the
// panel). App's touch handlers ignore gestures starting on
// `.region-canvas` / `.region-wrap` (see App.tsx).

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  normalizePoint,
  type ImageRegion,
  type Stroke,
  type StrokePoint,
} from './regionGeometry';

export interface RegionCanvasProps {
  /** The image element's src (already resolved to :9377 /file URL). */
  src: string;
  /** The image's real server path (spec `path`) — sent back with geometry. */
  path: string;
  /** Called with the current region (or null when nothing drawn). */
  onChange: (region: ImageRegion | null) => void;
}

const STROKE_WIDTH = 0.09; // normalized (fraction of image width) — wide brush
const PINK = '#ff2d95';
const PINK_ALPHA = 0.45;

export function RegionCanvas({ src, path, onChange }: RegionCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  // Render-state mirror of "at least one finished stroke": the ✕ button
  // must appear/disappear immediately, which a ref read during render
  // never triggers (it only updated on unrelated re-renders).
  const [hasStrokes, setHasStrokes] = useState(false);
  const strokesRef = useRef<Stroke[]>([]);
  // Monotonic per-canvas index: every finished stroke gets one, never
  // reused, so undo pops exactly the last drawn shape (3, then 2, then 1).
  const nextStrokeIdRef = useRef(0);
  const drawingRef = useRef<Stroke | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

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
    for (const s of strokesRef.current) drawStroke(s);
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
    if (!strokesRef.current.length && !drawingRef.current) return;
    rebuildMask(w, h, dpr);
    if (!maskRef.current) return;
    ctx.globalAlpha = PINK_ALPHA;
    ctx.drawImage(maskRef.current, 0, 0, w, h);
    ctx.globalAlpha = 1;
  }, [rebuildMask]);

  const emit = useCallback(() => {
    if (!natural || !strokesRef.current.length) {
      onChangeRef.current(null);
      return;
    }
    onChangeRef.current({
      path,
      width: natural.width,
      height: natural.height,
      strokes: strokesRef.current,
    });
  }, [natural, path]);

  // Size canvas when the image loads / resizes.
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
    const p = pointFromEvent(e);
    if (!p) return;
    canvasRef.current?.setPointerCapture(e.pointerId);
    drawingRef.current = { points: [p], width: STROKE_WIDTH };
    // Show the ↩ on the FIRST stroke, immediately on pointer-down —
    // not after release / focus loss. The user expects it while drawing.
    setHasStrokes(true);
    redraw();
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drawingRef.current) return;
    const p = pointFromEvent(e);
    if (!p) return;
    const last = drawingRef.current.points[drawingRef.current.points.length - 1];
    // Skip sub-pixel jitter so polylines stay lean.
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.002) return;
    drawingRef.current.points.push(p);
    redraw();
  }

  function onPointerEnd(e: React.PointerEvent) {
    if (!drawingRef.current) return;
    try { canvasRef.current?.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    const finished = drawingRef.current;
    drawingRef.current = null;
    // A lone tap (1 point) is not a region — drop it and hide the undo
    // button again (only if nothing else is drawn).
    if (finished.points.length >= 2) {
      strokesRef.current = [...strokesRef.current, { ...finished, id: nextStrokeIdRef.current++ }];
      setHasStrokes(true);
    } else {
      setHasStrokes(strokesRef.current.length > 0);
    }
    redraw();
    emit();
  }

  // Undo removes ONLY the last finished shape. When the list empties, the
  // region is null again and the button disappears (same end state as the
  // old ✕, reached one shape at a time).
  function undo() {
    if (!strokesRef.current.length) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setHasStrokes(strokesRef.current.length > 0);
    redraw();
    emit();
  }

  return (
    <div className="region-wrap">
      <img
        ref={imgRef}
        className="media-image"
        src={src}
        alt={`media: ${path}`}
        onLoad={e => {
          const img = e.currentTarget;
          setNatural({ width: img.naturalWidth, height: img.naturalHeight });
          redraw();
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
      {hasStrokes && (
        <button
          type="button"
          className="region-clear"
          aria-label="Undo last drawn region"
          title="Undo last region"
          onClick={undo}
        >
          {/* Bold undo arrow: short arc (~90°) sweeping up into a
              large arrowhead — the classic undo glyph, not a full circle. */}
          <svg viewBox="0 0 24 24" aria-hidden="true" className="region-undo-icon">
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5V17" />
          </svg>
        </button>
      )}
    </div>
  );
}
