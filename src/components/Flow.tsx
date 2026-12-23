// Flow — renders nodes and edges using dagre for layout, custom SVG for
// rendering. Dagre handles positioning (minimizes crossings, handles
// cycles, supports top-to-bottom or left-to-right). We keep our visual
// treatment: colored boxes, animated balls, dashed edges, state badges.

import { useRef } from 'react';
import dagre from 'dagre';

export type NodeState = 'pending' | 'active' | 'done' | 'error';

export interface FlowNode {
  id: string;
  label?: string;
  state?: NodeState;
  color?: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  color?: string;
  /** Optional short text drawn at the edge midpoint (e.g. "on success",
   *  "melee: HIT"). Omit for a plain arrow. Kept short — labels wrap
   *  onto at most 2 lines and are truncated past 28 chars. */
  label?: string;
}

export interface FlowProps {
  nodes: FlowNode[];
  edges?: FlowEdge[];
  direction?: 'TB' | 'LR'; // top-to-bottom (default) or left-to-right
}

const NODE_W = 180;
const NODE_H = 60;
const NODE_R = 8;

const VALID_STATES: NodeState[] = ['pending', 'active', 'done', 'error'];

const COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^[a-zA-Z][a-zA-Z0-9-]*$/;

function sanitizeColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return COLOR_RE.test(v) ? v : undefined;
}

// Darken a color by mixing with black (70% color + 30% black).
function darkenColor(color: string | undefined): string {
  if (!color || !color.startsWith('#')) return 'var(--ink-dim)'; // fallback gray
  let hex = color.slice(1);
  if (hex.length === 3 || hex.length === 4) {
    hex = hex.split('').map(c => c + c).join('');
  }
  if (hex.length < 6) return 'var(--ink-dim)';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if ([r, g, b].some(v => Number.isNaN(v))) return 'var(--ink-dim)';
  const mix = (c: number) => Math.round(c * 0.7);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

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
  const mix = (c: number, base: number) => Math.round(c * 0.22 + base * 0.78);
  return `rgb(${mix(r, 6)}, ${mix(g, 18)}, ${mix(b, 32)})`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function wrapLabel(text: string, maxChars = 28, maxLines = 2): string[] {
  const words = text.split(/\s+/).filter(w => w.length > 0);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (current.length + word.length + (current ? 1 : 0) <= maxChars) {
      current += (current ? ' ' : '') + word;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);

  // Truncate last line if still too long
  if (lines.length > 0 && lines[lines.length - 1].length > maxChars) {
    lines[lines.length - 1] = lines[lines.length - 1].slice(0, maxChars - 1) + '…';
  }

  return lines;
}

interface LayoutNode {
  id: string;
  label: string;
  lines: string[];
  state: NodeState;
  color?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayoutEdge {
  from: LayoutNode;
  to: LayoutNode;
  color?: string;
  label?: string;
  labelLines?: string[];
  /** Label anchor: a point on the edge path that lies OUTSIDE every node
   *  box (see pickLabelAnchor). Undefined when the edge is too short. */
  labelAnchor?: { x: number; y: number };
  labelAngle?: number;
  backward: boolean;
  points: { x: number; y: number }[];
  d: string;
  id: string;
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="flow">
      <p className="flow-invalid">{reason}</p>
    </section>
  );
}

/**
 * Pick a point along an edge path for its label: the first path point (from
 * the middle outward) that sits OUTSIDE every node box, padded by `pad` px.
 * Dagre routes edge points through node centers when nodes are close, so a
 * naive midpoint lands UNDER a box — edges render before nodes, so the label
 * was invisible. Returns undefined only if every path point is inside a box
 * (edge too short to label).
 */
function pickLabelAnchor(
  points: { x: number; y: number }[],
  nodes: LayoutNode[],
  pad = 6,
): { x: number; y: number; angle: number } | undefined {
  const inside = (p: { x: number; y: number }) =>
    nodes.some(n => p.x > n.x - n.w / 2 - pad && p.x < n.x + n.w / 2 + pad &&
                     p.y > n.y - n.h / 2 - pad && p.y < n.y + n.h / 2 + pad);
  const midIdx = Math.floor(points.length / 2);
  const order: number[] = [];
  for (let d = 0; d <= midIdx; d++) {
    if (midIdx - d >= 0) order.push(midIdx - d);
    if (midIdx + d < points.length && d > 0) order.push(midIdx + d);
  }
  for (const idx of order) {
    const p = points[idx];
    if (!inside(p)) {
      const next = points[Math.min(idx + 1, points.length - 1)];
      let angle = 0;
      if (next && (next.x !== p.x || next.y !== p.y)) {
        angle = Math.atan2(next.y - p.y, next.x - p.x) * 180 / Math.PI;
        if (angle > 90 || angle < -90) angle += 180;
      }
      return { x: p.x, y: p.y, angle };
    }
  }
  return undefined;
}

export function Flow({ nodes, edges, direction = 'TB' }: FlowProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  const downloadPNG = () => {
    const svg = svgRef.current;
    if (!svg) return;

    // Get computed styles from the document and inject them into the SVG
    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    const cssText = Array.from(document.styleSheets)
      .flatMap(sheet => {
        try {
          return Array.from(sheet.cssRules).map(rule => rule.cssText);
        } catch {
          return [];
        }
      })
      .join('\n');
    styleEl.textContent = cssText;
    svg.insertBefore(styleEl, svg.firstChild);

    // Serialize SVG to string
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svg);

    // Remove the injected style element
    svg.removeChild(styleEl);

    // Create canvas
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Create image from SVG
    const img = new Image();
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      // Get actual SVG dimensions from viewBox
      const viewBox = svg.getAttribute('viewBox');
      const parts = viewBox ? viewBox.split(' ').map(Number) : [0, 0, img.width, img.height];
      const svgWidth = parts[2];
      const svgHeight = parts[3];

      // Scale up for better resolution (4x)
      const scale = 4;
      canvas.width = svgWidth * scale;
      canvas.height = svgHeight * scale;

      // Fill with dark background to match panel
      ctx.fillStyle = '#0a1520';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw scaled
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, svgWidth, svgHeight);
      URL.revokeObjectURL(url);

      // Download
      canvas.toBlob((blob) => {
        if (!blob) return;
        const pngUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = 'flow-diagram.png';
        a.click();
        URL.revokeObjectURL(pngUrl);
      }, 'image/png');
    };

    img.src = url;
  };

  const downloadSVG = () => {
    const svg = svgRef.current;
    if (!svg) return;

    // Inject computed styles so the SVG is self-contained
    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    const cssText = Array.from(document.styleSheets)
      .flatMap(sheet => {
        try {
          return Array.from(sheet.cssRules).map(rule => rule.cssText);
        } catch {
          return [];
        }
      })
      .join('\n');
    styleEl.textContent = cssText;
    svg.insertBefore(styleEl, svg.firstChild);

    // Get the viewBox to compute exact content dimensions (no wasted space)
    const viewBox = svg.getAttribute('viewBox');
    const parts = viewBox ? viewBox.split(' ').map(Number) : [0, 0, 800, 600];
    const [vbX, vbY, vbW, vbH] = parts;

    // Set explicit width/height so the SVG has a proper aspect ratio
    svg.setAttribute('width', String(vbW));
    svg.setAttribute('height', String(vbH));

    // Add dark background rect matching the panel
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', String(vbX));
    bgRect.setAttribute('y', String(vbY));
    bgRect.setAttribute('width', String(vbW));
    bgRect.setAttribute('height', String(vbH));
    bgRect.setAttribute('fill', '#0a1520');
    svg.insertBefore(bgRect, svg.firstChild.nextSibling); // after style, before content

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svg);

    // Clean up
    svg.removeChild(styleEl);
    svg.removeChild(bgRect);
    svg.removeAttribute('width');
    svg.removeAttribute('height');

    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flow-diagram.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!Array.isArray(nodes)) {
    return <InvalidNote reason="invalid spec: `nodes` must be an array" />;
  }

  // Validate nodes
  const validNodes: Omit<LayoutNode, 'x' | 'y' | 'w' | 'h'>[] = [];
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
    const label = typeof raw.label === 'string' && raw.label !== '' ? raw.label : raw.id;
    validNodes.push({
      id: raw.id,
      label,
      lines: wrapLabel(label),
      state: VALID_STATES.includes(raw.state as NodeState) ? (raw.state as NodeState) : 'pending',
      color: sanitizeColor(raw.color),
    });
  });

  const safeEdges: FlowEdge[] = Array.isArray(edges) ? edges.filter(e => isObject(e)) : [];

  if (validNodes.length === 0) {
    return (
      <section className="flow">
        <p className="flow-empty">no valid nodes</p>
        {notes.map((n, i) => (
          <p key={i} className="flow-invalid">invalid spec: {n}</p>
        ))}
      </section>
    );
  }

  // Build dagre graph
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: direction,
    nodesep: 60,  // increased from 40 to prevent overlap
    ranksep: 80,  // increased from 60 for more vertical space
    marginx: 10,  // reduced margins
    marginy: 10,
  });
  g.setDefaultEdgeLabel(() => ({}));

  validNodes.forEach(n => {
    g.setNode(n.id, { width: NODE_W, height: NODE_H });
  });

  safeEdges.forEach((e, i) => {
    if (typeof e.from === 'string' && typeof e.to === 'string' && e.from !== e.to) {
      g.setEdge(e.from, e.to, { id: `edge-${i}` });
    }
  });

  dagre.layout(g);

  // Extract layout — box width/height adapt to content.
  const LINE_H = 19;
  const PAD_Y = 10;
  const PAD_X = 12;
  const CHAR_WIDTH = 8; // approximate px per character at 16px font

  const layoutNodes: LayoutNode[] = validNodes.map(n => {
    const dagreNode = g.node(n.id);
    // Find longest line to determine width
    const maxLineLen = Math.max(...n.lines.map(l => l.length));
    const textWidth = maxLineLen * CHAR_WIDTH;
    const width = Math.max(NODE_W, textWidth + PAD_X * 2);
    const height = Math.max(NODE_H, n.lines.length * LINE_H + PAD_Y * 2);
    return {
      ...n,
      x: dagreNode.x,
      y: dagreNode.y,
      w: width,
      h: height,
    };
  });

  const nodeMap = new Map(layoutNodes.map(n => [n.id, n]));
  const layoutEdges: LayoutEdge[] = [];
  let skippedEdges = 0;

  g.edges().forEach((edge, i) => {
    const from = nodeMap.get(edge.v);
    const to = nodeMap.get(edge.w);
    if (!from || !to) {
      skippedEdges++;
      return;
    }

    const edgeData = g.edge(edge);
    const points = (edgeData.points || []) as { x: number; y: number }[];
    const backward = layoutNodes.findIndex(n => n.id === from.id) >
                     layoutNodes.findIndex(n => n.id === to.id);

    // Build SVG path from dagre points
    let d = '';
    if (points.length > 0) {
      d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
      for (let j = 1; j < points.length; j++) {
        d += ` L ${points[j].x.toFixed(2)} ${points[j].y.toFixed(2)}`;
      }
    }

    const edgeSpec = safeEdges.find(e => e.from === from.id && e.to === to.id);
    const edgeColor = sanitizeColor(edgeSpec?.color) ?? from.color;
    const edgeLabel = typeof edgeSpec?.label === 'string' && edgeSpec.label.trim() !== ''
      ? edgeSpec.label
      : undefined;
    // Anchor labels on a path point OUTSIDE every node box — never the
    // raw midpoint (dagre can route through node centers).
    const anchor = edgeLabel && points.length > 0
      ? pickLabelAnchor(points, layoutNodes)
      : undefined;
    layoutEdges.push({
      from,
      to,
      color: edgeColor,
      label: edgeLabel,
      labelLines: edgeLabel ? wrapLabel(edgeLabel, 28, 2) : undefined,
      labelAnchor: anchor ? { x: anchor.x, y: anchor.y } : undefined,
      labelAngle: anchor?.angle,
      backward,
      points,
      d,
      id: `flow-edge-${i}`,
    });
  });

  // Calculate viewBox — include both nodes and edge points
  const allX: number[] = [];
  const allY: number[] = [];

  layoutNodes.forEach(n => {
    allX.push(n.x - n.w / 2, n.x + n.w / 2);
    allY.push(n.y - n.h / 2, n.y + n.h / 2);
  });

  layoutEdges.forEach(e => {
    e.points.forEach(p => {
      allX.push(p.x);
      allY.push(p.y);
    });
  });

  const minX = Math.min(...allX);
  const maxX = Math.max(...allX);
  const minY = Math.min(...allY);
  const maxY = Math.max(...allY);
  const vbW = maxX - minX + 20;
  const vbH = maxY - minY + 20;

  return (
    <section className="flow">
      <svg
        ref={svgRef}
        className="flow-svg"
        viewBox={`${minX - 10} ${minY - 10} ${vbW} ${vbH}`}
        role="img"
        aria-label={`Flow diagram: ${layoutNodes.length} nodes, ${layoutEdges.length} edges`}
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

        {/* Edges: render paths + balls FIRST, nodes next, then labels
            LAST — labels must paint above node boxes (a midpoint can sit
            under a box when nodes are close together). */}
        {layoutEdges.map((e, i) => (
          <g key={i} className="flow-edge-g">
            <path
              id={e.id}
              className={`flow-edge${e.backward ? ' flow-edge-back' : ''}`}
              d={e.d}
              stroke={darkenColor(e.color)}
              markerEnd="url(#flow-arrow)"
            />
            <circle className="flow-ball" r="2.8" fill={e.color ?? 'var(--ink-dim)'}>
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

        {/* Nodes */}
        {layoutNodes.map(n => (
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
                  dy={li === 0 ? -((n.lines.length - 1) * LINE_H) / 2 : LINE_H}
                >
                  {line}
                </tspan>
              ))}
            </text>
            {n.state === 'done' ? (
              <g className="flow-node-check" aria-label="done">
                <circle cx={n.x + n.w / 2} cy={n.y - n.h / 2} r={9} />
                <text x={n.x + n.w / 2} y={n.y - n.h / 2 - 1} textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight="700">✓</text>
              </g>
            ) : null}
            {n.state === 'error' ? (
              <g className="flow-node-error" aria-label="error">
                <circle cx={n.x + n.w / 2} cy={n.y - n.h / 2} r={9} />
                <text x={n.x + n.w / 2} y={n.y - n.h / 2 - 1} textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight="700">!</text>
              </g>
            ) : null}
          </g>
        ))}

        {/* Edge labels — painted above nodes. Anchored on a path point
            outside every node box (pickLabelAnchor); rotation follows the
            local segment. */}
        {layoutEdges.filter(e => e.labelLines && e.labelAnchor).map((e, i) => {
          const a = e.labelAnchor!;
          return (
            <text
              key={`label-${i}`}
              className="flow-edge-label"
              x={a.x}
              y={a.y - 8}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="12"
              transform={`rotate(${(e.labelAngle ?? 0).toFixed(1)} ${a.x} ${a.y - 8})`}
            >
              {e.labelLines!.map((line, li) => (
                <tspan key={li} x={a.x} dy={li === 0 ? 0 : 14}>
                  {line}
                </tspan>
              ))}
            </text>
          );
        })}
      </svg>
      {notes.map((n, i) => (
        <p key={i} className="flow-invalid">invalid spec: {n}</p>
      ))}
      {skippedEdges > 0 ? (
        <p className="flow-invalid">skipped {skippedEdges} edge{skippedEdges > 1 ? 's' : ''} with missing endpoints</p>
      ) : null}
      <div className="flow-download-row">
        <button className="flow-download" onClick={downloadPNG}>
          Download PNG
        </button>
        <button className="flow-download" onClick={downloadSVG}>
          Download SVG
        </button>
      </div>
    </section>
  );
}