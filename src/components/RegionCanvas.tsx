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
//   • Parent view: NO gesture handling at all. The overlay canvas is
//     display-only (pointer-events:none) — taps fall through to the
//     image, pinch/scroll behave exactly like any other panel spec
//     (video, code, …). Opening fullscreen is Media's job (tap on the
//     <img>), not this component's.
//   • Fullscreen: 1 finger / mouse drag → draw a stroke, exclusively.
//     2-finger pinch is normal browser page zoom. The canvas uses
//     touch-action: pinch-zoom, so a second finger takes over from
//     the browser (pointercancel) and the in-flight stroke aborts
//     without committing. No pinch code of our own.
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
  /** The spec's unique id — keys the emitted region by frame. */
  specId: string;
  /** Caller-owned shared state (App's regionsRef entry). */
  store: RegionStore;
  /** Called with the current region (or null when nothing drawn). */
  onChange: (region: ImageRegion | null) => void;
  /** Called when the <img> loads, with its natural dimensions. */
  onDims?: (dims: { w: number; h: number }) => void;
  /** Fullscreen chrome: grey circle ✕ on top, undo below it. */
  fullscreen?: boolean;
  /** Fullscreen only: close the editor. */
  onClose?: () => void;
}

const STROKE_WIDTH = 0.09; // normalized (fraction of image width) — wide brush
const PINK = '#ff2d95';
const PINK_ALPHA = 0.45;

export function RegionCanvas({ src, path, specId, store, onChange, onDims, fullscreen, onClose }: RegionCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  // Render-state mirror of "at least one finished stroke": the undo button
  // must appear/disappear immediately, which a ref read during render
  // never triggers (it only updated on unrelated re-renders).
  const [hasStrokes, setHasStrokes] = useState(store.strokes.length > 0);
  // The strokes array last painted by this canvas instance. The store
  // mutates by replacing `store.strokes` with a fresh array on every
  // draw/undo, so array IDENTITY (not length) is the only reliable
  // "something changed" signal: undo-then-redraw keeps the count at 1→1
  // but swaps the identity, and a length-only check left the parent
  // showing the pre-undo trace after closing fullscreen.
  const paintedRef = useRef(store.strokes);
  const drawingRef = useRef<Stroke | null>(null);
  const activePointerRef = useRef<number | null>(null); // the one drawing pointer
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onDimsRef = useRef(onDims);
  onDimsRef.current = onDims;
  const storeRef = useRef(store);
  storeRef.current = store;
  const pathRef = useRef(path);
  pathRef.current = path;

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
    // Gate on strokes only — `natural` is set in the same onLoad that
    // first calls emit(), but the fullscreen <img> is a FRESH element:
    // if it loads from cache before storeRef/natural syncs, emit() used
    // to return null and the drawn region never reached App. Strokes
    // alone are enough to emit; natural dims are now wire-irrelevant.
    if (!st.strokes.length) {
      onChangeRef.current(null);
      return;
    }
    onChangeRef.current({
      specId,
      path: pathRef.current,
      width: st.natural?.width ?? 0,
      height: st.natural?.height ?? 0,
      strokes: st.strokes,
    });
  }, []);

  // Repaint whenever this instance re-renders with a REPLACED strokes
  // array — the other mounted view (parent ⇄ fullscreen) drew or undid
  // while this one was hidden. The dep is the array IDENTITY read during
  // render: `store` itself never changes (same Map entry), and a
  // length-only check misses undo→redraw (1→1) and left the parent
  // showing the pre-undo trace after closing fullscreen.
  // NOTE: the parent's canvas is `pointer-events:none` — App only
  // re-renders it on `setFullscreenId` (open/close), so this effect
  // repaints the parent on close, which is exactly when it must sync.
  useEffect(() => {
    if (store.strokes === paintedRef.current) return;
    paintedRef.current = store.strokes;
    setHasStrokes(store.strokes.length > 0);
    redraw();
  }, [store.strokes, redraw]);

  // Ctrl/Cmd+Z undoes the last stroke, same as the undo button.
  // Fullscreen only (the button lives only there); capture phase so
  // App's panel-nav keydown never also fires. Also claims Escape to
  // close, like Gallery's zoom.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        e.stopPropagation();
        undo();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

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
    // Fullscreen only — the parent canvas has pointer-events:none, so
    // this never fires there. NO setPointerCapture: capturing the
    // pointer pins every later event (including the browser's pinch
    // takeover) to the canvas and defeats pinch-zoom. With
    // touch-action: pinch-zoom the browser fires pointercancel on the
    // first pointer as soon as a second finger lands — see
    // onPointerCancel. A second finger that somehow reaches us first
    // also aborts the stroke, never draws.
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activePointerRef.current !== null) {
      // A second finger arrived: the browser cancels the active
      // pointer event (pinch zoom). Drop the stroke; the browser
      // will fire pointercancel for the first pointer.
      drawingRef.current = null;
      return;
    }
    activePointerRef.current = e.pointerId;
    e.preventDefault();
    const p = pointFromEvent(e);
    if (!p) return;
    drawingRef.current = { points: [p], width: STROKE_WIDTH };
    setHasStrokes(true);
    redraw();
  }

  function onPointerMove(e: React.PointerEvent) {
    // Only the single active pointer draws. Anything else (second
    // finger, pinch) is the browser's — ignore it.
    if (e.pointerId !== activePointerRef.current || !drawingRef.current) return;
    const p = pointFromEvent(e);
    if (!p) return;
    const last = drawingRef.current.points[drawingRef.current.points.length - 1];
    // Skip sub-pixel jitter so polylines stay lean.
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.002) return;
    drawingRef.current.points.push(p);
    redraw();
  }

  function onPointerEnd(e: React.PointerEvent) {
    if (e.pointerId !== activePointerRef.current) return;
    activePointerRef.current = null;
    if (!drawingRef.current) return; // pinch cancelled it already
    const finished = drawingRef.current;
    drawingRef.current = null;
    // A lone tap (1 point) in fullscreen is not a region — drop it.
    if (finished.points.length >= 2) {
      const st = storeRef.current;
      st.strokes = [...st.strokes, { ...finished, id: st.nextId++ }];
      paintedRef.current = st.strokes;
      setHasStrokes(true);
      emit();
    } else {
      setHasStrokes(storeRef.current.strokes.length > 0);
    }
    redraw();
  }

  function onPointerCancel(e: React.PointerEvent) {
    // Pinch / browser interruption: ABORT the in-flight stroke — do
    // NOT commit it. The first pointer's pointerup is never delivered
    // when the browser takes over for pinch, so committing here would
    // leave a stray stroke from the pinch start. Discard, clear the
    // preview, done. The next single-finger press starts fresh.
    if (e.pointerId !== activePointerRef.current) return;
    activePointerRef.current = null;
    drawingRef.current = null;
    redraw();
  }

  // Undo removes ONLY the last finished shape, in the shared store.
  // Empty list → emit null; the button disappears (fullscreen only).
  // pointerdown+pointerup, NOT click: `click` fires AFTER pointerup,
  // and when undo removes the LAST stroke the button unmounts in the
  // same commit — the click then lands on whatever is underneath and
  // the fullscreen closed (the white flash). Acting on pointerup, while
  // the button still exists, with an explicit stroke guard, means the
  // button can never disappear from under its own click.
  const undoGuardRef = useRef(false);
  function onUndoPointerDown(e: React.PointerEvent) {
    // Belt and braces: never let a button press leak anywhere else.
    e.preventDefault();
    e.stopPropagation();
  }
  function undo() {
    if (undoGuardRef.current) return;
    undoGuardRef.current = true;
    try {
      const st = storeRef.current;
      if (!st.strokes.length) return;
      st.strokes = st.strokes.slice(0, -1);
      paintedRef.current = st.strokes;
      setHasStrokes(st.strokes.length > 0);
      redraw();
      emit();
    } finally {
      // Reset after this press settles — the next press is a new gesture.
      setTimeout(() => { undoGuardRef.current = false; }, 0);
    }
  }
  function onUndoPointerUp(e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    undo();
  }

  // Undo lives ONLY in fullscreen now — the parent is display-only, and
  // a second undo button there confused which view owns the draw.
  const undoButton = fullscreen && hasStrokes ? (
    <button
      type="button"
      className="region-undo-btn"
      aria-label="Undo last drawn region"
      title="Undo last region"
      onPointerDown={onUndoPointerDown}
      onPointerUp={onUndoPointerUp}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="region-undo-icon">
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5V17" />
      </svg>
    </button>
  ) : null;

  return (
    <div className={`region-wrap${fullscreen ? ' region-fullscreen' : ''}`}>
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
          onDimsRef.current?.({ w: img.naturalWidth, h: img.naturalHeight });
          redraw();
          emit();
        }}
      />
      <canvas
        ref={canvasRef}
        className={`region-canvas${fullscreen ? ' region-canvas-fullscreen' : ''}`}
        aria-label="Draw a highlight region on this image"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerCancel}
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
      ) : null}
    </div>
  );
}
