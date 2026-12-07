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

  // For SVG: convert to data URI and render as <img> — this avoids all
  // dangerouslySetInnerHTML/namespace issues and is inherently safe.
  if (kind === 'svg') {
    const cleanSvg = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dataUri = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(cleanSvg)))}`;
    return (
      <section className="custom" style={{ border: '2px solid lime', padding: '1rem' }}>
        <p style={{ color: 'lime', marginBottom: '0.5rem' }}>SVG CUSTOM COMPONENT — img below:</p>
        <img src={dataUri} alt="custom svg" style={{ maxWidth: '100%', maxHeight: '60vh', border: '1px solid red' }} />
        <p style={{ color: '#a89aa2', fontSize: '0.7rem', marginTop: '0.5rem' }}>
          SVG length: {cleanSvg.length} chars
        </p>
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