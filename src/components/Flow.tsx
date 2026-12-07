// Flow — renders nodes and edges as hand-rolled SVG (no graph libraries,
// consistent with Chart.tsx). All specs pass through SpecRenderer, which
// strips `type` before spreading the remaining spec fields as props.
//
// Layout choice: deterministic grid flow — up to 4 nodes per row, wrapping
// to more rows as needed (≤4 nodes = single horizontal row). Node boxes are
// centered in equal-sized cells; the viewBox width is fixed at 400 and the
// height grows with the number of rows (100 per row), so everything scales.
//
// Edge handling: edges reference node ids. An edge whose `from` or `to`
// does not resolve to a rendered node is skipped gracefully (no dangling
// line to nowhere); self-referencing edges are skipped too. Edges are drawn
// as lines between node borders with an arrowhead marker, and animate
// "drawing themselves" via stroke-dasharray/dashoffset (pathLength=1 trick).
//
// Runtime guards, same pattern as Status.tsx / Chart.tsx: `nodes` must be
// an array; non-object entries, entries missing a string `id`, and unknown
// edges are skipped; missing labels fall back to the node id; invalid
// states fall back to 'pending'. See styles.css for state colors/animations.

export type NodeState = 'pending' | 'active' | 'done' | 'error';

export interface FlowNode {
  id: string;
  label?: string;
  state?: NodeState;
}

export interface FlowEdge {
  from: string;
  to: string;
}

export interface FlowProps {
  nodes: FlowNode[];
  edges?: FlowEdge[];
}

// SVG coordinate space. Width is fixed; height grows with row count.
const VB_W = 400;
const ROW_H = 100;
const COLS_MAX = 4;
const NODE_W = 84;
const NODE_H = 36;
const NODE_R = 8;
// Gap added around a node when clipping an edge to its border.
const EDGE_PAD = 3;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const VALID_STATES: NodeState[] = ['pending', 'active', 'done', 'error'];

// One node ready for layout/rendering: validated + normalized.
interface LayoutNode {
  id: string;
  label: string;
  state: NodeState;
  x: number; // center
  y: number; // center
}

function truncate(text: string, max = 14): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

// Point on `node`'s border along the ray toward `other`. Keeps edges from
// overlapping the node box and puts arrowheads right at the border.
function borderPoint(
  node: { x: number; y: number },
  other: { x: number; y: number },
): { x: number; y: number } {
  const dx = other.x - node.x;
  const dy = other.y - node.y;
  const hw = NODE_W / 2 + EDGE_PAD;
  const hh = NODE_H / 2 + EDGE_PAD;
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
  if (!Array.isArray(nodes)) {
    return (
      <InvalidNote reason="invalid spec: `nodes` must be an array" />
    );
  }

  // Validate + normalize nodes; skip bad entries with notes.
  const layoutNodes: LayoutNode[] = [];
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
    layoutNodes.push({
      id: raw.id,
      label:
        typeof raw.label === 'string' && raw.label !== ''
          ? raw.label
          : raw.id,
      state: VALID_STATES.includes(raw.state as NodeState)
        ? (raw.state as NodeState)
        : 'pending',
      x: 0,
      y: 0,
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

  // Layout: grid flow, up to COLS_MAX per row, centered in cells.
  const cols = Math.min(layoutNodes.length, COLS_MAX);
  const rows = Math.ceil(layoutNodes.length / cols);
  const cellW = VB_W / cols;
  layoutNodes.forEach((n, i) => {
    n.x = (i % cols) * cellW + cellW / 2;
    n.y = Math.floor(i / cols) * ROW_H + ROW_H / 2;
  });

  const byId = new Map(layoutNodes.map(n => [n.id, n]));
  const vbH = rows * ROW_H;

  // Resolve edges; skip missing endpoints / self-edges gracefully.
  const resolvedEdges: { from: LayoutNode; to: LayoutNode }[] = [];
  let skippedEdges = 0;
  for (const e of safeEdges) {
    const from =
      typeof e.from === 'string' ? byId.get(e.from) : undefined;
    const to = typeof e.to === 'string' ? byId.get(e.to) : undefined;
    if (!from || !to || from === to) {
      skippedEdges += 1;
      continue;
    }
    resolvedEdges.push({ from, to });
  }

  return (
    <section className="flow">
      <svg
        className="flow-svg"
        viewBox={`0 0 ${VB_W} ${vbH}`}
        role="img"
        aria-label={`Flow diagram: ${layoutNodes.length} nodes, ${resolvedEdges.length} edges`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <marker
            id="flow-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
          </marker>
        </defs>

        {/* Edges first so nodes render on top. pathLength=1 lets the CSS
            animate stroke-dashoffset from 1 → 0 regardless of real length. */}
        {resolvedEdges.map((e, i) => {
          const p1 = borderPoint(e.from, e.to);
          const p2 = borderPoint(e.to, e.from);
          return (
            <path
              key={i}
              className="flow-edge"
              d={`M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`}
              pathLength={1}
              markerEnd="url(#flow-arrow)"
            />
          );
        })}

        {layoutNodes.map(n => (
          <g key={n.id} className="flow-node" data-state={n.state}>
            <rect
              className="flow-node-box"
              x={n.x - NODE_W / 2}
              y={n.y - NODE_H / 2}
              width={NODE_W}
              height={NODE_H}
              rx={NODE_R}
            />
            <text
              className="flow-node-label"
              x={n.x}
              y={n.y}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {truncate(n.label)}
            </text>
            {n.state === 'done' ? (
              <g className="flow-node-check" aria-label="done">
                <circle cx={n.x + NODE_W / 2} cy={n.y - NODE_H / 2} r={9} />
                <text
                  x={n.x + NODE_W / 2}
                  y={n.y - NODE_H / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  ✓
                </text>
              </g>
            ) : null}
            {n.state === 'error' ? (
              <g className="flow-node-error" aria-label="error">
                <circle cx={n.x + NODE_W / 2} cy={n.y - NODE_H / 2} r={9} />
                <text
                  x={n.x + NODE_W / 2}
                  y={n.y - NODE_H / 2}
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