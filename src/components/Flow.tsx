// Flow — renders nodes and edges as hand-rolled SVG (no graph libraries,
// consistent with Chart.tsx). All specs pass through SpecRenderer, which
// strips `type` before spreading the remaining spec fields as props.
//
// Layout choice: flow layout with adaptive column count. Up to COLS_MAX
// nodes per row in wide containers; in narrow (mobile) containers — or when
// any label needs 3+ lines — a single column is used so labels get the
// full width and boxes can be wide. Container width is measured with a
// ResizeObserver. The viewBox width is fixed and the height grows with the
// number of rows, so everything scales.
//
// Labels wrap onto up to MAX_LABEL_LINES lines (word-based, no mid-word
// breaks); the node box grows taller to fit its line count.
//
// Edge handling: edges reference node ids. An edge whose `from` or `to`
// does not resolve to a rendered node is skipped gracefully. Edges are drawn
// as curves between node borders with an arrowhead marker. "Backward" edges
// (target appears before source in layout order — cycles) are drawn dashed
// and bowed outward with a quadratic curve so they sweep around the boxes.
// A small ball travels each edge via animateMotion to show direction.
//
// Colors: nodes and edges accept an optional `color` (hex or named CSS
// color). A node's color tints its box (dark fill mix + colored stroke);
// edges WITHOUT an explicit color inherit the color of their source node,
// so a colored node's outgoing edges and balls match. Invalid values fall
// back to the theme default.
//
// Runtime guards, same pattern as Status.tsx / Chart.tsx: `nodes` must be
// an array; non-object entries, entries missing a string `id`, and unknown
// edges are skipped; missing labels fall back to the node id; invalid
// states fall back to 'pending'. See styles.css for state colors/animations.

import { useEffect, useRef, useState } from 'react';

export type NodeState = 'pending' | 'active' | 'done' | 'error';

export interface FlowNode {
  id: string;
  label?: string;
  state?: NodeState;
  /** Optional accent color (hex or CSS color name). Overrides the theme. */
  color?: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  /** Optional accent color (hex or CSS color name). Overrides the theme. */
  color?: string;
}

export interface FlowProps {
  nodes: FlowNode[];
  edges?: FlowEdge[];
}

// SVG coordinate space. Width is fixed; height grows with row count.
const VB_W = 400;
const ROW_H = 110;
const COLS_MAX = 4;
// Below this measured container width (CSS px), force a single column so
// boxes get the full width — this is the real mobile detection.
const NARROW_PX = 480;
const NODE_W = 92;
const LINE_H = 13; // vertical spacing between wrapped label lines
const NODE_PAD_Y = 9; // vertical padding inside the node box
const NODE_MIN_H = 32;
const NODE_R = 8;
// Gap added around a node when clipping an edge to its border.
const EDGE_PAD = 4;
// Label wrapping.
const MAX_LABEL_CHARS = 22; // chars per line before word-wrapping
const MAX_LABEL_LINES = 3; // beyond this, truncate with ellipsis

// Mix a hex color with a dark base to produce a dark "tinted" box fill.
// Non-hex colors (CSS names) fall back to the default ocean fill.
// All states use the same tint level — the visual distinction comes from
// opacity + glow (active) + border dimness, not from the fill.
function darkTint(color: string | undefined): string {
  if (!color || !color.startsWith('#')) return 'var(--ocean-mid)';
  let hex = color.slice(1);
  if (hex.length === 3 || hex.length === 4) {
    hex = hex.split('').map(c => c + c).join('');
  }
  if (hex.length < 6) return 'var(--ocean-mid)';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if ([r, g, b].some(v => Number.isNaN(v))) return 'var(--ocean-mid)';
  // 22% color + 78% deep ocean (roughly #061220).
  const mix = (c: number, base: number) =>
    Math.round(c * 0.22 + base * 0.78);
  return `rgb(${mix(r, 6)}, ${mix(g, 18)}, ${mix(b, 32)})`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const VALID_STATES: NodeState[] = ['pending', 'active', 'done', 'error'];

// Only allow color values that look like #hex or a plain CSS identifier —
// keeps injected CSS out of the inline style attribute.
const COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^[a-zA-Z][a-zA-Z0-9-]*$/;

function sanitizeColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return COLOR_RE.test(v) ? v : undefined;
}

// One node ready for layout/rendering: validated + normalized.
interface LayoutNode {
  id: string;
  label: string;
  lines: string[];
  state: NodeState;
  color?: string;
  x: number; // center
  y: number; // center
  w: number;
  h: number;
}

interface LayoutEdge {
  from: LayoutNode;
  to: LayoutNode;
  color?: string;
  backward: boolean;
  d: string; // path data
  id: string; // dom id for the animateMotion mpath reference
}

// Wrap text into at most maxLines lines of at most maxChars characters.
// Breaks on word boundaries; overlong words are hard-broken. If the text
// still doesn't fit after maxLines, the last line is truncated with '…'.
function wrapLabel(text: string, maxChars = MAX_LABEL_CHARS, maxLines = MAX_LABEL_LINES): string[] {
  const words = text.split(/\s+/).filter(w => w.length > 0);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = '';

  const pushWord = (word: string) => {
    // Hard-break words longer than a full line.
    let rest = word;
    while (rest.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
    if (!current) {
      current = rest;
    } else if (current.length + 1 + rest.length <= maxChars) {
      current += ' ' + rest;
    } else {
      lines.push(current);
      current = rest;
    }
  };

  for (const word of words) {
    pushWord(word);
    if (lines.length === maxLines) break;
  }

  // Anything left over: append to the last line, truncating if needed.
  if (current) {
    if (lines.length === maxLines) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = last.length > maxChars - 1
        ? last.slice(0, maxChars - 1) + '…'
        : (last + ' ' + current).slice(0, maxChars - 1) + '…';
    } else {
      lines.push(current);
    }
  }

  return lines;
}

// Point on `node`'s border along the ray toward `other`. Keeps edges from
// overlapping the node box and puts arrowheads right at the border.
function borderPoint(
  node: LayoutNode,
  other: { x: number; y: number },
): { x: number; y: number } {
  const dx = other.x - node.x;
  const dy = other.y - node.y;
  const hw = node.w / 2 + EDGE_PAD;
  const hh = node.h / 2 + EDGE_PAD;
  const scale =
    1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh, 1e-6);
  return { x: node.x + dx * scale, y: node.y + dy * scale };
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="flow">
      <p className="flow-invalid">{reason}</p>
    </section>
  );
}

export function Flow({ nodes, edges }: FlowProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);

  // Measure the container: below NARROW_PX, switch to a single column.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        setNarrow(entry.contentRect.width < NARROW_PX);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!Array.isArray(nodes)) {
    return (
      <InvalidNote reason="invalid spec: `nodes` must be an array" />
    );
  }

  // Validate + normalize nodes; skip bad entries with notes.
  const layoutNodes: Omit<LayoutNode, 'x' | 'y' | 'w' | 'h'>[] = [];
  const seenIds = new Set<string>();
  const notes: string[] = [];

  nodes.forEach((raw, i) => {
    if (!isObject(raw)) {
      notes.push(`node ${i} is not an object — skipped`);
      return;
    }
    if (typeof raw.id !== 'string' || raw.id === '') {
      notes.push(`node ${i} has no string "id" — skipped`);
      return;
    }
    if (seenIds.has(raw.id)) {
      notes.push(`node "${raw.id}" is a duplicate id — skipped`);
      return;
    }
    seenIds.add(raw.id);
    const label =
      typeof raw.label === 'string' && raw.label !== '' ? raw.label : raw.id;
    layoutNodes.push({
      id: raw.id,
      label,
      lines: wrapLabel(label),
      state: VALID_STATES.includes(raw.state as NodeState)
        ? (raw.state as NodeState)
        : 'pending',
      color: sanitizeColor(raw.color),
    });
  });

  // Edges: optional; default to empty. Non-array → treated as empty.
  const safeEdges: FlowEdge[] = Array.isArray(edges)
    ? edges.filter(e => isObject(e))
    : [];

  if (layoutNodes.length === 0) {
    return (
      <section className="flow">
        <p className="flow-empty">no valid nodes</p>
        {notes.map((n, i) => (
          <p key={i} className="flow-invalid">
            invalid spec: {n}
          </p>
        ))}
      </section>
    );
  }

  // Layout: flow grid. Single column when the container is narrow
  // (measured), or when any label needs 3+ lines.
  const hasTallLabels = layoutNodes.some(n => n.lines.length >= 3);
  const cols = narrow || hasTallLabels
    ? 1
    : Math.min(layoutNodes.length, COLS_MAX);
  const rows = Math.ceil(layoutNodes.length / cols);
  const cellW = VB_W / cols;

  const full: LayoutNode[] = layoutNodes.map((n, i) => {
    const w = Math.min(NODE_W, cellW - 8);
    const h = Math.max(
      NODE_MIN_H,
      n.lines.length * LINE_H + NODE_PAD_Y * 2,
    );
    return {
      ...n,
      x: (i % cols) * cellW + cellW / 2,
      y: Math.floor(i / cols) * ROW_H + ROW_H / 2,
      w,
      h,
    };
  });

  const vbH = rows * ROW_H;

  // Resolve edges; skip missing endpoints / self-edges gracefully.
  // Backward edges (cycles: target index < source index) get bowed.
  const indexById = new Map(full.map((n, i) => [n.id, i]));
  const resolvedEdges: LayoutEdge[] = [];
  let skippedEdges = 0;
  safeEdges.forEach((e, i) => {
    const from =
      typeof e.from === 'string' ? full[indexById.get(e.from) ?? -1] : undefined;
    const to = typeof e.to === 'string' ? full[indexById.get(e.to) ?? -1] : undefined;
    if (!from || !to || from === to) {
      skippedEdges += 1;
      return;
    }
    const backward =
      (indexById.get(to.id) ?? 0) < (indexById.get(from.id) ?? 0);
    const p1 = borderPoint(from, to);
    const p2 = borderPoint(to, from);

    let d: string;
    if (backward) {
      // Bow the return edge outward (to the left of the layout) with a
      // quadratic curve so it sweeps around the boxes.
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      // Perpendicular offset, scaled with distance, capped.
      const off = Math.min(60, 18 + len * 0.25);
      const cx = mx + (-dy / len) * off;
      const cy = my + (dx / len) * off;
      d = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    } else {
      d = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }

    resolvedEdges.push({
      from,
      to,
      // Explicit edge color wins; otherwise inherit the source node's color.
      color: sanitizeColor(e.color) ?? from.color,
      backward,
      d,
      id: `flow-edge-path-${i}`,
    });
  });

  return (
    <section className="flow" ref={containerRef as React.RefObject<HTMLElement>}>
      <svg
        className="flow-svg"
        viewBox={`0 0 ${VB_W} ${vbH}`}
        role="img"
        aria-label={`Flow diagram: ${full.length} nodes, ${resolvedEdges.length} edges`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <marker
            id="flow-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
          </marker>
        </defs>

        {/* Edges first so nodes render on top. */}
        {resolvedEdges.map((e, i) => (
          <g key={i} className="flow-edge-g">
            <path
              id={e.id}
              className={`flow-edge${e.backward ? ' flow-edge-back' : ''}`}
              d={e.d}
              stroke={e.color}
              markerEnd="url(#flow-arrow)"
            />
            {/* Ball travelling the edge shows flow direction. */}
            <circle className="flow-ball" r="2.8" fill={e.color ?? 'currentColor'}>
              <animateMotion
                dur={`${1.6 + (i % 3) * 0.3}s`}
                repeatCount="indefinite"
                rotate="auto"
              >
                <mpath href={`#${e.id}`} />
              </animateMotion>
            </circle>
          </g>
        ))}

        {full.map(n => (
          <g key={n.id} className="flow-node" data-state={n.state}>
            <rect
              className="flow-node-box"
              x={n.x - n.w / 2}
              y={n.y - n.h / 2}
              width={n.w}
              height={n.h}
              rx={NODE_R}
              stroke={n.color}
              fill={darkTint(n.color)}
            />
            <text
              className="flow-node-label"
              x={n.x}
              y={n.y}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {n.lines.map((line, li) => (
                <tspan
                  key={li}
                  x={n.x}
                  // Center the whole block vertically: shift the first line
                  // up by half the total text height; subsequent lines step
                  // down by LINE_H.
                  dy={
                    li === 0
                      ? -((n.lines.length - 1) * LINE_H) / 2
                      : LINE_H
                  }
                >
                  {line}
                </tspan>
              ))}
            </text>
            {n.state === 'done' ? (
              <g className="flow-node-check" aria-label="done">
                <circle cx={n.x + n.w / 2} cy={n.y - n.h / 2} r={9} />
                <text
                  x={n.x + n.w / 2}
                  y={n.y - n.h / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  ✓
                </text>
              </g>
            ) : null}
            {n.state === 'error' ? (
              <g className="flow-node-error" aria-label="error">
                <circle cx={n.x + n.w / 2} cy={n.y - n.h / 2} r={9} />
                <text
                  x={n.x + n.w / 2}
                  y={n.y - n.h / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  !
                </text>
              </g>
            ) : null}
          </g>
        ))}
      </svg>
      {notes.map((n, i) => (
        <p key={i} className="flow-invalid">
          invalid spec: {n}
        </p>
      ))}
      {skippedEdges > 0 ? (
        <p className="flow-invalid">
          skipped {skippedEdges} edge{skippedEdges > 1 ? 's' : ''} with
          missing or self-referencing endpoints
        </p>
      ) : null}
    </section>
  );
}