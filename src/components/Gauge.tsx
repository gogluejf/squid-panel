// Gauge — renders a circular meter with an animated fill and center value.
// Hand-rolled SVG (consistent with Chart.tsx / Flow.tsx): a background
// circle plus a fill circle driven by stroke-dasharray/stroke-dashoffset.
// All specs pass through SpecRenderer, which strips `type` before spreading
// the remaining spec fields as props.
//
// Geometry: viewBox 0 0 100 100, circle r=40, so the circumference is
// 2πr ≈ 251.33. The fill circle is rotated -90° so the sweep starts at 12
// o'clock. The dash offset is circumference × (1 - percent/100); a CSS
// transition on stroke-dashoffset makes the fill sweep to the new
// percentage whenever the spec updates.
//
// Runtime guards, same pattern as Status.tsx / Chart.tsx: `value` must be a
// finite number (invalid specs render a graceful note); `max` must be a
// positive finite number or the default (100) is used. Percent is clamped
// to [0, 100], so a negative `value` shows an empty gauge and a `value`
// above `max` shows a full one (the clamped percent, not the raw number,
// is what the arc shows — the raw value stays in the center text).

export interface GaugeProps {
  /** Metric value. Interpreted relative to `max` (default 100). */
  value: number;
  /** Upper bound for the meter. Defaults to 100. Must be > 0. */
  max?: number;
  /** Optional label shown below the gauge. */
  label?: string;
}

// SVG geometry.
const VB = 100; // viewBox 0 0 VB VB
const R = 40; // circle radius
const CIRCUMFERENCE = 2 * Math.PI * R; // ≈ 251.33

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="gauge">
      <p className="gauge-invalid">{reason}</p>
    </section>
  );
}

export function Gauge({ value, max = 100, label }: GaugeProps) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return (
      <InvalidNote reason="invalid spec: `value` must be a finite number" />
    );
  }
  if (
    typeof max !== 'number' ||
    !Number.isFinite(max) ||
    max <= 0
  ) {
    // Bad `max`: fall back to the default rather than failing the panel.
    max = 100;
  }

  // Clamp into [0, 100]. Negative values render empty; values above max
  // render full (documented behavior).
  const percent = Math.min(100, Math.max(0, (value / max) * 100));

  // Offset shrinks from full circumference (empty) toward 0 (full).
  const offset = CIRCUMFERENCE * (1 - percent / 100);

  return (
    <section className="gauge">
      <div className="gauge-meter">
        <svg
          className="gauge-svg"
          viewBox={`0 0 ${VB} ${VB}`}
          role="img"
          aria-label={
            label
              ? `Gauge: ${value} of ${max} (${label})`
              : `Gauge: ${value} of ${max}`
          }
        >
          <circle
            className="gauge-track"
            cx={VB / 2}
            cy={VB / 2}
            r={R}
          />
          <circle
            className="gauge-fill"
            cx={VB / 2}
            cy={VB / 2}
            r={R}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${VB / 2} ${VB / 2})`}
          />
        </svg>
        <div className="gauge-center">
          <span className="gauge-value">{value}</span>
          <span className="gauge-percent">{Math.round(percent)}%</span>
        </div>
      </div>
      {typeof label === 'string' && label.length > 0 ? (
        <div className="gauge-label">{label}</div>
      ) : null}
    </section>
  );
}