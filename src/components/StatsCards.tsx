// StatsCards — renders big number tiles (value + label) with an optional
// trend indicator. All specs pass through SpecRenderer, which strips `type`
// before spreading the remaining spec fields as props. Registry key: `stats`.
//
// Layout choice: responsive CSS grid with auto-fit minmax — tiles reflow
// based on panel width without media queries (see styles.css).
//
// Trend placement: the indicator (▲ up / ▼ down / ▬ flat) sits BELOW the
// value and above the label, colored by direction (green up / red down /
// neutral gray flat). Trend is optional; unknown values fall back to flat.
//
// Runtime guards, same pattern as Flow.tsx: `stats` must be an array;
// non-object entries are skipped with notes; missing/non-string labels fall
// back to a positional placeholder ("stat N"); missing values fall back to
// "—" so the tile still renders. Values may be strings or numbers and are
// rendered as-is (numbers via String()). See styles.css for card/trend styles.

export type Trend = 'up' | 'down' | 'flat';

export interface Stat {
  label: string;
  value: string | number;
  trend?: Trend;
}

export interface StatsCardsProps {
  stats: Stat[];
}

const TREND_GLYPHS: Record<Trend, string> = {
  up: '▲',
  down: '▼',
  flat: '▬',
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const VALID_TRENDS: Trend[] = ['up', 'down', 'flat'];

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="stats-cards">
      <p className="stats-invalid">{reason}</p>
    </section>
  );
}

export function StatsCards({ stats }: StatsCardsProps) {
  if (!Array.isArray(stats)) {
    return (
      <InvalidNote reason="invalid spec: `stats` must be an array" />
    );
  }

  // Validate + normalize entries; skip bad ones with notes.
  const cards: {
    key: string;
    label: string;
    value: string;
    trend: Trend | null;
  }[] = [];
  const notes: string[] = [];

  stats.forEach((raw, i) => {
    if (!isObject(raw)) {
      notes.push(`stat ${i} is not an object — skipped`);
      return;
    }

    // Missing/empty label → positional placeholder; value missing → em dash.
    const label =
      typeof raw.label === 'string' && raw.label !== ''
        ? raw.label
        : `stat ${i}`;

    let value = '';
    if (typeof raw.value === 'number' && Number.isFinite(raw.value)) {
      value = String(raw.value);
    } else if (typeof raw.value === 'string') {
      value = raw.value;
    } else {
      notes.push(
        `stat "${label}" has no string/number "value" — showing "—"`,
      );
      value = '—';
    }

    const trend = VALID_TRENDS.includes(raw.trend as Trend)
      ? (raw.trend as Trend)
      : null;

    cards.push({ key: `${label}-${i}`, label, value, trend });
  });

  if (cards.length === 0) {
    return (
      <section className="stats-cards">
        <p className="stats-empty">no valid stats</p>
        {notes.map((n, i) => (
          <p key={i} className="stats-invalid">
            invalid spec: {n}
          </p>
        ))}
      </section>
    );
  }

  return (
    <section
      className="stats-cards"
      aria-label={`Stats: ${cards.length} cards`}
    >
      <div className="stats-grid">
        {cards.map(c => (
          <div key={c.key} className="stat-card">
            <div className="stat-value">{c.value}</div>
            {c.trend ? (
              <div className="stat-trend" data-trend={c.trend}>
                <span aria-hidden="true">{TREND_GLYPHS[c.trend]}</span>
                <span className="stat-trend-text">{c.trend}</span>
              </div>
            ) : null}
            <div className="stat-label">{c.label}</div>
          </div>
        ))}
      </div>
      {notes.map((n, i) => (
        <p key={i} className="stats-invalid">
          invalid spec: {n}
        </p>
      ))}
    </section>
  );
}