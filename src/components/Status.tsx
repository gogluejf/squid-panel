// Status — renders rows of icon + label with optional state color.
// Icon choice: `icon` is a string. Emoji and short text ("git") render as
// plain text. SVG markup (string starting with `<svg`) is sanitized — script
// tags and inline on* handlers/event attributes are stripped — then injected
// via dangerouslySetInnerHTML. See styles.css for state colors.

export interface StatusRow {
  icon: string;
  label: string;
  state?: 'ok' | 'warn' | 'error';
}

export interface StatusProps {
  rows: StatusRow[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function looksLikeSvg(icon: string): boolean {
  return icon.trimStart().toLowerCase().startsWith('<svg');
}

// Small, best-effort sanitizer: remove script elements, all on* event
// handler attributes (quoted or bare), and javascript: URLs.
function sanitizeSvg(markup: string): string {
  return markup
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/\son\w+\s*=\s*[^\s>]+/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function renderIcon(icon: string) {
  if (typeof icon === 'string' && looksLikeSvg(icon)) {
    // Decorative: the adjacent label carries the meaning for AT.
    return (
      <span
        className="status-icon"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: sanitizeSvg(icon) }}
      />
    );
  }
  // Plain text / emoji: keep it readable by assistive tech (no aria-hidden).
  return <span className="status-icon">{icon}</span>;
}

export function Status({ rows }: StatusProps) {
  if (!Array.isArray(rows)) {
    return (
      <section className="status">
        <p className="status-invalid">invalid spec: `rows` must be an array</p>
      </section>
    );
  }

  return (
    <section className="status">
      {rows.map((row, i) => {
        if (!isObject(row)) {
          return (
            <p key={i} className="status-invalid">
              invalid spec: row {i} is not an object — skipped
            </p>
          );
        }
        return (
          <div key={i} className="status-row" data-state={row.state as StatusRow['state']}>
            {renderIcon(typeof row.icon === 'string' ? row.icon : '')}
            <span className="status-label">
              {typeof row.label === 'string' ? row.label : ''}
            </span>
          </div>
        );
      })}
    </section>
  );
}