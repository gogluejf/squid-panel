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

  // For SVG: render inline via data-URI <img> styled like other components.
  // (Inline <svg> via dangerouslySetInnerHTML hits namespace issues; the
  // data-URI img renders identically and is inherently safe.)
  if (kind === 'svg') {
    const cleanSvg = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dataUri = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(cleanSvg)))}`;
    return (
      <section className="custom">
        <img className="custom-svg" src={dataUri} alt="custom svg" />
      </section>
    );
  }

  const output = sanitizeHtml(source);
  return (
    <section
      className="custom"
      dangerouslySetInnerHTML={{ __html: output }}
    />
  );
}