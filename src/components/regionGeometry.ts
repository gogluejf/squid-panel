// Region geometry — the contract between the panel UI and the server.
//
// A highlighted region is a set of freehand strokes. Every stroke is a
// polyline in NORMALIZED coordinates (0..1, origin top-left of the image).
// The "region" is the union of the filled strokes (each stroke painted as
// a thick polyline — see RegionCanvas): the painted mask, not a guessed
// shape. The outline is computed from the mask on demand (marching
// squares), so the geometry always reflects exactly what was painted —
// weird shapes, multiple people, any finger/mouse swipe.
//
// Normalized coords are the only coordinates that survive the trip: the
// panel renders the image smaller than the real file, so absolute display
// pixels would not match. Converting to real pixels is a pure scale:
//
//   px = round(nx * width),  py = round(ny * height)
//
// `toPixels` is the only place that knows about real dimensions; it is
// kept pure and unit-testable, and the server does the same scale.

export interface StrokePoint {
  /** 0..1 across the image width, origin top-left. */
  x: number;
  /** 0..1 down the image height, origin top-left. */
  y: number;
}

export interface Stroke {
  /** Stable per-canvas index, monotonic in drawing order (0, 1, 2, …).
   *  Assigned when the stroke finishes; never reused, so undo removes
   *  exactly the last drawn shape. */
  id: number;
  /** Polyline of normalized points, in drawing order. */
  points: StrokePoint[];
  /** Painted width in normalized units (relative to image width). */
  width: number;
}

export interface RegionOutline {
  /** Outer boundary polygon, in REAL image pixels. */
  points: Array<{ x: number; y: number }>;
  /** Image dimensions the outline was computed for. */
  width: number;
  height: number;
}

export interface ImageRegion {
  /** The image's real path on the server (the spec `path` as pushed). */
  path: string;
  /** Natural size of the real image, as reported by the <img> load. */
  width: number;
  height: number;
  /** The freehand strokes (normalized), in drawing order. */
  strokes: Stroke[];
  /** The spec's unique id (server-assigned UUID). Key for the client
   *  collection: regions stay keyed by frame until sent. Only the
   *  CURRENT frame's region is delivered — other frames' regions are
   *  never sent. */
  specId: string;
}

/** Shared drawing state for one image, held OUTSIDE the mounted tree
 *  (App's regionsRef). Both the parent panel view and the fullscreen
 *  editor render the same strokes, so closing/reopening fullscreen
 *  preserves the region, and the parent shows it too. */
export interface RegionStore {
  /** Finished strokes, in drawing order. */
  strokes: Stroke[];
  /** Monotonic next stroke id (never reused). */
  nextId: number;
  /** Last-known natural size; null until the <img> first loads. */
  natural: { width: number; height: number } | null;
}

export function emptyRegionStore(): RegionStore {
  return { strokes: [], nextId: 0, natural: null };
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/** Normalize a display-space point into image space (0..1), clamped. */
export function normalizePoint(
  clientX: number, clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): StrokePoint {
  const w = rect.width > 0 ? rect.width : 1;
  const h = rect.height > 0 ? rect.height : 1;
  return {
    x: clamp01((clientX - rect.left) / w),
    y: clamp01((clientY - rect.top) / h),
  };
}

/**
 * Convert a normalized outline to real-image pixels.
 * `width`/`height` are the image's natural dimensions.
 */
export function toPixels(
  points: StrokePoint[], width: number, height: number,
): Array<{ x: number; y: number }> {
  return points.map(p => ({
    x: Math.round(clamp01(p.x) * width),
    y: Math.round(clamp01(p.y) * height),
  }));
}

/**
 * Douglas–Peucker simplification of an outline polygon. Keeps the shape
 * recognizable while cutting the vertex count drastically, so the payload
 * stays small for thousands of painted pixels.
 */
export function simplifyPolygon(
  pts: StrokePoint[], epsilon: number,
): StrokePoint[] {
  if (pts.length < 3) return [...pts];
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const a = pts[first], b = pts[last];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let maxDist = -1;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const p = pts[i];
      // Perpendicular distance to segment ab.
      const dist = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
      if (dist > maxDist) { maxDist = dist; index = i; }
    }
    if (index > 0 && maxDist > epsilon) {
      keep[index] = true;
      stack.push([first, index], [index, last]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Marching squares over a painted mask.
 *
 * `mask` is a 2D boolean grid (rows × cols) in display-space resolution,
 * built from the strokes by rasterizing each polyline into a thick band.
 * The output is the outermost contour as normalized points (relative to
 * the mask grid), which `toPixels` then scales to real dimensions.
 *
 * Cell-edge tracing: walks every cell, emits segments on cell edges
 * between painted/unpainted neighbors, then chains segments into closed
 * loops. Disjoint strokes each produce their own loop; the largest loop
 * (outermost contour) is returned. A hole would produce an inner loop,
 * which the largest-loop rule naturally drops.
 */
export function traceOutline(
  mask: boolean[][],
): StrokePoint[] {
  const rows = mask.length;
  const cols = rows ? mask[0].length : 0;
  if (!rows || !cols) return [];

  // Segment endpoints on grid edges: horizontal edge (r,c) is between
  // row r and row r+1 at column c; vertical edge (r,c) is between
  // column c and c+1 at row r. Keys: `h:r,c` / `v:r,c`.
  const segments: Array<[string, string]> = [];
  const keyOf = (kind: 'h' | 'v', r: number, c: number) => `${kind}:${r},${c}`;
  const ptOf = (_kind: 'h' | 'v', r: number, c: number): StrokePoint => ({
    x: c / cols,
    y: r / rows,
  });

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const filled = mask[r][c];
      // Bottom edge of cell (r,c): filled above, unfilled below.
      if (r + 1 < rows && mask[r + 1][c] !== filled) {
        segments.push([keyOf('h', r + 1, c), keyOf('h', r + 1, c + 1)]);
      }
      // Right edge of cell (r,c): filled left, unfilled right.
      if (c + 1 < cols && mask[r][c + 1] !== filled) {
        segments.push([keyOf('v', r, c + 1), keyOf('v', r + 1, c + 1)]);
      }
    }
  }

  if (!segments.length) return [];

  // Chain segments into loops. Each segment endpoint is shared by at
  // most two segments in a valid grid; walk from an unused segment.
  const used = new Array<boolean>(segments.length).fill(false);
  const loops: StrokePoint[][] = [];
  for (let s = 0; s < segments.length; s++) {
    if (used[s]) continue;
    const loop: StrokePoint[] = [];
    let cur = segments[s];
    used[s] = true;
    const startKey = cur[0];
    loop.push(ptOf(...parseKey(cur[0])), ptOf(...parseKey(cur[1])));
    let lastKey = cur[1];
    while (lastKey !== startKey) {
      let next = -1;
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        if (segments[j][0] === lastKey || segments[j][1] === lastKey) {
          next = j;
          break;
        }
      }
      if (next < 0) break; // open loop — should not happen on a grid
      used[next] = true;
      const seg = segments[next];
      const other = seg[0] === lastKey ? seg[1] : seg[0];
      loop.push(ptOf(...parseKey(other)));
      lastKey = other;
    }
    if (loop.length >= 3) loops.push(loop);
  }

  if (!loops.length) return [];
  // Largest loop = outermost contour.
  return loops.reduce((best, loop) => (loop.length > best.length ? loop : best));
}

function parseKey(key: string): ['h' | 'v', number, number] {
  const [kind, rc] = key.split(':');
  const [r, c] = rc.split(',').map(Number);
  return [kind as 'h' | 'v', r, c];
}

/**
 * Rasterize strokes into a boolean mask (rows × cols).
 *
 * Each stroke is painted as a thick band around its polyline: for every
 * sample along the line, a disc of radius `width/2` (normalized) is set.
 * Strokes are sampled finely enough that sharp corners stay sharp.
 * The mask is the exact union of the painted bands — the "region".
 */
export function rasterizeStrokes(
  strokes: Stroke[], cols: number, rows: number,
): boolean[][] {
  const mask: boolean[][] = Array.from({ length: rows }, () =>
    new Array<boolean>(cols).fill(false));
  if (cols <= 0 || rows <= 0) return mask;

  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    // Radius in grid units, in each axis separately: a normalized width
    // is relative to image width, so convert via cols/rows so the
    // painted band stays the same visual width on any aspect ratio.
    const rx = Math.max(1, (stroke.width / 2) * cols);
    const ry = Math.max(1, (stroke.width / 2) * rows);
    for (let i = 0; i < stroke.points.length - 1; i++) {
      const a = stroke.points[i], b = stroke.points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist * cols * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const cx = (a.x + (b.x - a.x) * t) * cols;
        const cy = (a.y + (b.y - a.y) * t) * rows;
        const minX = Math.max(0, Math.floor(cx - rx));
        const maxX = Math.min(cols - 1, Math.ceil(cx + rx));
        const minY = Math.max(0, Math.floor(cy - ry));
        const maxY = Math.min(rows - 1, Math.ceil(cy + ry));
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) {
              mask[y][x] = true;
            }
          }
        }
      }
    }
  }
  return mask;
}

/**
 * Full pipeline: strokes → mask → outline (normalized) → simplified →
 * real pixels. This is what gets sent with the message.
 *
 * NOTE: traceOutline returns only the LARGEST loop. Disjoint second
 * strokes on the same image are merged into one mask and then dropped
 * from the outline — the wire payload still carries every stroke, so
 * the server can rebuild the true shape from `strokes`. See
 * strokeOutlines for per-stroke outlines.
 */
export function strokesToOutline(
  strokes: Stroke[], width: number, height: number,
  resolution = 240,
): RegionOutline | null {
  if (!strokes.length || width <= 0 || height <= 0) return null;
  const cols = resolution;
  const rows = Math.max(1, Math.round(resolution * height / width));
  const mask = rasterizeStrokes(strokes, cols, rows);
  const outline = traceOutline(mask);
  if (outline.length < 3) return null;
  const simplified = simplifyPolygon(outline, 0.004);
  if (simplified.length < 3) return null;
  return { points: toPixels(simplified, width, height), width, height };
}

/**
 * One outline per stroke, each traced from its own mask. Disjoint
 * strokes keep their own polygons (the union strokesToOutline loses).
 * Strokes that produce no valid outline are omitted. Used at send
 * time so a second, separate draw on the same image is delivered.
 */
export function strokeOutlines(
  strokes: Stroke[], width: number, height: number,
  resolution = 240,
): RegionOutline[] {
  const out: RegionOutline[] = [];
  for (const stroke of strokes) {
    const o = strokesToOutline([stroke], width, height, resolution);
    if (o) out.push(o);
  }
  return out;
}

/** Round a normalized coordinate to 4 decimals — sub-pixel accuracy even
 *  at 6000px (≤0.3px error) while cutting the wire payload ~4×. */
function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/** Serialize an ImageRegion for the wire: {path, strokes} only.
 *  Strokes are the source of truth — normalized polylines + brush width.
 *  No outlines (the skill rasterizes/traces them), no width/height (the
 *  skill reads the file at `path`), no specId (frame key, model noise).
 *  Coordinates rounded to 4 decimals; stable key order, no extras. */
export function serializeRegion(region: ImageRegion): Record<string, unknown> {
  return {
    path: region.path,
    strokes: region.strokes.map(s => ({
      id: s.id,
      width: round4(s.width),
      points: s.points.map(p => ({ x: round4(p.x), y: round4(p.y) })),
    })),
  };
}
