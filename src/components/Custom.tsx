// Custom — escape hatch for layouts no primitive covers. Accepts a raw SVG
// string or a small HTML snippet, sanitizes it with the shared DOM-based
// sanitizer (scripts/iframes stripped, on* handlers removed, dangerous URL
// schemes neutralized), then injects it via dangerouslySetInnerHTML.
//
// Animation support: nothing special is needed — once <animate>/<animateMotion>
// or CSS @keyframes are in the live DOM they run natively, so injected SVG
// animations and CSS animations play automatically.

import { sanitizeHtml } from './sanitize';

export interface CustomProps {
  svg?: string;
  html?: string;
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="custom">
      <p className="custom-invalid">{reason}</p>
    </section>
  );
}

export function Custom({ svg, html }: CustomProps) {
  // Both provided: prefer svg (documented decision — svg is the primary use
  // case; html is the fallback for snippets).
  const source: unknown = svg !== undefined ? svg : html;
  const kind = svg !== undefined ? 'svg' : 'html';

  if (source === undefined) {
    return <InvalidNote reason="invalid spec: no svg or html provided" />;
  }
  if (typeof source !== 'string' || source.trim() === '') {
    return (
      <InvalidNote
        reason={`invalid spec: \`${kind}\` must be a non-empty string`}
      />
    );
  }

  // Sanitize, then inject. The injected content sizes naturally inside the
  // container (max-width constrained by CSS).
  return (
    <section
      className="custom"
      dangerouslySetInnerHTML={{ __html: sanitizeHtml(source) }}
    />
  );
}