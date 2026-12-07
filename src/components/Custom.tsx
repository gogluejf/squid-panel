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

  // For SVG: render via data-URI <img>. Firefox cannot derive an intrinsic
  // aspect ratio from a viewBox-only SVG, so height:auto collapses to 0 —
  // parse the viewBox and set an explicit aspect-ratio to fix rendering.
  if (kind === 'svg') {
    const cleanSvg = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const dataUri = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(cleanSvg)))}`;
    const vb = cleanSvg.match(/viewBox\s*=\s*"([^"]+)"/i)?.[1]
      ?? cleanSvg.match(/viewBox\s*=\s*'([^']+)'/i)?.[1];
    let aspectRatio: string | undefined;
    if (vb) {
      const parts = vb.trim().split(/\s+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        aspectRatio = `${parts[2]} / ${parts[3]}`;
      }
    }
    return (
      <section className="custom">
        <img
          className="custom-svg"
          src={dataUri}
          alt="custom svg"
          style={aspectRatio ? { aspectRatio } : undefined}
        />
        <a className="custom-download" href={dataUri} download="custom.svg">Download SVG</a>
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