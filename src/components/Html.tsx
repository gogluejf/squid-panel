// Html — renders a sanitized HTML snippet. DOM-based sanitizer strips
// script/iframe/object/embed elements, on* handlers, and javascript:/data:
// URLs before injection.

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

  return (
    <section
      className="custom"
      dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
    />
  );
}