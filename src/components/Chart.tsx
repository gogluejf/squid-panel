// Chart — renders sparkline or bar charts from numeric arrays using
// hand-rolled SVG (no chart libraries). All specs pass through
// SpecRenderer, which strips `type` before spreading the remaining spec
// fields as props. Chart therefore names its chart-kind prop `chartType`
// (e.g. {"type":"chart","chartType":"bar",...}).

export type ChartKind = 'sparkline' | 'bar';

/** One chart point: a label plus its numeric value. This is the industry
 *  convention (ApexCharts / Chart.js / Highcharts) and is self-describing —
 *  no parallel `labels` array to keep aligned with `data` by index. */
export interface ChartPoint {
  label?: string;
  value: number;
}

export interface ChartProps {
  data: ChartPoint[];
  chartType?: ChartKind;
}

// SVG coordinate space. Values are normalized into this box.
const VB_W = 200;
const VB_H = 100;
// Vertical padding so the line never touches the viewBox edges.
const PAD = 8;

// Runtime guards, same pattern as Status.tsx: invalid specs render a
// graceful note instead of crashing the panel.
function isPointArray(data: unknown): data is ChartPoint[] {
  return (
    Array.isArray(data) &&
    data.every(
      p =>
        typeof p === 'object' &&
        p !== null &&
        typeof (p as ChartPoint).value === 'number' &&
        Number.isFinite((p as ChartPoint).value) &&
        ((p as ChartPoint).label === undefined ||
          typeof (p as ChartPoint).label === 'string'),
    )
  );
}

// Normalize values into [PAD, VB_H - PAD] (y grows downward, so the min
// maps to the bottom edge and the max to the top). Handles flat data and
// single-element arrays via the span === 0 guard (mid-line / mid-bar).
function normalize(values: number[], min: number, max: number): number[] {
  const span = max - min;
  if (span === 0) {
    return values.map(() => VB_H / 2);
  }
  return values.map(v => {
    const t = (v - min) / span;
    return VB_H - PAD - t * (VB_H - 2 * PAD);
  });
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="chart">
      <p className="chart-invalid">{reason}</p>
    </section>
  );
}

export function Chart({ data, chartType = 'sparkline' }: ChartProps) {
  if (!isPointArray(data)) {
    return (
      <InvalidNote reason="invalid spec: `data` must be an array of {label?, value} objects with a finite number `value`" />
    );
  }
  if (data.length === 0) {
    return (
      <section className="chart">
        <p className="chart-empty">no data</p>
      </section>
    );
  }
  if (chartType !== 'sparkline' && chartType !== 'bar') {
    return (
      <InvalidNote
        reason={`invalid spec: \`chartType\` must be "sparkline" or "bar", got ${JSON.stringify(chartType)}`}
      />
    );
  }

  const values = data.map(p => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);

  return (
    <section className="chart">
      {chartType === 'sparkline' ? (
        <Sparkline data={data} min={min} max={max} />
      ) : (
        <Bars data={data} min={min} max={max} />
      )}
    </section>
  );
}

interface SeriesProps {
  data: ChartPoint[];
  min: number;
  max: number;
}

function Sparkline({ data, min, max }: SeriesProps) {
  const values = data.map(p => p.value);
  const ys = normalize(values, min, max);
  const stepX = data.length > 1 ? VB_W / (data.length - 1) : 0;
  const points = ys
    .map((y, i) => `${(i * stepX).toFixed(2)},${y.toFixed(2)}`)
    .join(' ');
  // Single point: draw a small circle instead of a degenerate polyline.
  const single = data.length === 1;

  return (
    <figure className="chart-figure">
      <svg
        className="chart-svg"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        role="img"
        aria-label={`Sparkline chart: ${values.join(', ')}${data.some(p => p.label) ? ` (${data.map(p => p.label ?? '').join(', ')})` : ''}`}
        preserveAspectRatio="none"
      >
        {single ? (
          <circle
            className="chart-dot"
            cx={VB_W / 2}
            cy={ys[0].toFixed(2)}
            r={3}
          />
        ) : (
          <polyline
            className="chart-line"
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {data.some(p => p.label) ? (
        <figcaption className="chart-labels">
          {data.map((p, i) => (
            <span key={i} className="chart-label">
              {p.label ?? ''}
            </span>
          ))}
        </figcaption>
      ) : null}
    </figure>
  );
}

function Bars({ data, min, max }: SeriesProps) {
  const gap = data.length > 1 ? Math.min(4, VB_W / data.length / 4) : 0;
  const barW = (VB_W - gap * (data.length - 1)) / data.length;
  const zeroY = normalize([0], min, max)[0]; // where y=0 sits (may be outside range)
  const span = max - min;

  return (
    <figure className="chart-figure">
      <svg
        className="chart-svg"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        role="img"
        aria-label={`Bar chart: ${data.map(p => p.value).join(', ')}${data.some(p => p.label) ? ` (${data.map(p => p.label ?? '').join(', ')})` : ''}`}
        preserveAspectRatio="none"
      >
        {data.map((point, i) => {
          const v = point.value;
          // Scale to the [min, max] range so flat/negative data stays
          // visible. A bar spans from its value to the baseline:
          //   - all-positive data: baseline is the bottom edge (min).
          //   - mixed-sign data: baseline is where y=0 (if in range).
          //   - flat data (span === 0): a fixed stub at the mid-line.
          const y = normalize([v], min, max)[0];
          const baseline =
            span === 0
              ? y + 6 // stub height for flat data
              : span >= 0 && min >= 0
                ? VB_H - PAD // all-positive: grow from the bottom
                : min < 0 && max > 0 && zeroY >= PAD && zeroY <= VB_H - PAD
                  ? zeroY // mixed: grow from the zero line
                  : y; // everything negative: grow upward from the value
          const top = Math.min(y, baseline);
          const height = Math.max(Math.abs(baseline - y), 2); // never invisible
          const x = i * (barW + gap);
          // Value label above each bar: compact (14.5k not 14540) so wide
          // bars stay readable. Skipped when bars are too narrow.
          const showValue = barW >= 18;
          const valueText = showValue
            ? (Math.abs(v) >= 1000
                ? `${(v / 1000).toFixed(1)}k`
                : `${Math.round(v * 10) / 10}`)
            : null;
          return (
            <g key={i}>
              <rect
                className="chart-bar"
                x={x.toFixed(2)}
                y={top.toFixed(2)}
                width={Math.max(barW, 0.5).toFixed(2)}
                height={height.toFixed(2)}
                rx={1.5}
                fill="currentColor"
              >
                {point.label != null ? <title>{point.label}</title> : null}
              </rect>
              {valueText != null ? (
                <text
                  className="chart-value"
                  x={(x + barW / 2).toFixed(2)}
                  y={Math.max(top - 2, 7).toFixed(2)}
                  textAnchor="middle"
                  fill="currentColor"
                  fontSize={7}
                  style={{ paintOrder: 'stroke', stroke: 'var(--bg, #1a1018)', strokeWidth: 2 }}
                >
                  {valueText}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {data.some(p => p.label) ? (
        <figcaption className="chart-labels chart-labels-bars">
          {data.map((p, i) => (
            <span key={i} className="chart-label">
              {p.label ?? ''}
            </span>
          ))}
        </figcaption>
      ) : null}
    </figure>
  );
}