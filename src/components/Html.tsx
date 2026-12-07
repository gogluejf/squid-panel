// Html — renders a sanitized HTML snippet inside a sandboxed iframe so the
// content's CSS can't leak into (or be broken by) the pane's styles.
// DOM-based sanitizer strips script/iframe/object/embed elements, on*
// handlers, and javascript:/data: URLs before injection.

import { sanitizeHtml } from './sanitize';

export interface HtmlProps {
  html: string;
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="custom">
      <p className="custom-invalid">{reason}</p>
    </section>
  );
}

export function Html({ html }: HtmlProps) {
  if (typeof html !== 'string' || html.trim() === '') {
    return <InvalidNote reason="invalid spec: `html` must be a non-empty string" />;
  }

  const clean = sanitizeHtml(html);
  const srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { font-family: 'Segoe UI', system-ui, sans-serif; background: #1a1018; color: #f4e8e0; padding: 1rem; margin: 0; line-height: 1.6; }
    h1, h2, h3 { color: #f0c040; }
    a { color: #f08912; }
    code, pre { background: #2a1f28; border-radius: 4px; padding: 2px 6px; }
    pre { padding: 0.75rem; overflow-x: auto; }
    table { border-collapse: collapse; } td, th { border: 1px solid #3e2f38; padding: 4px 8px; }
  </style></head><body>${clean}</body></html>`;

  return (
    <section className="custom">
      <iframe
        className="html-iframe"
        srcDoc={srcDoc}
        sandbox="allow-same-origin"
        title="html content"
      />
    </section>
  );
}