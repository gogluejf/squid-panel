// Html — renders HTML content inside a sandboxed iframe. Two modes:
//
// 1. Inline HTML (srcDoc): the `html` prop contains the full HTML document.
//    The iframe is origin-isolated: no access to the panel's DOM, cookies, or
//    storage. Scripts run (interactive pages work) but styles can't leak.
//
// 2. External URL (src): the `src` prop is a URL to load in the iframe.
//    Useful for serving large HTML files via a static server instead of
//    inlining megabytes of markup into the spec payload.
//
// Both modes use the same visual treatment (`.html-iframe` styling).

export interface HtmlProps {
  /** Inline HTML document (mode 1). Ignored when `src` is present. */
  html?: string;
  /** URL to load in the iframe (mode 2). Takes precedence over `html`. */
  src?: string;
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="custom">
      <p className="custom-invalid">{reason}</p>
    </section>
  );
}

export function Html({ html, src }: HtmlProps) {
  // Mode 2: external URL — load via iframe src.
  if (typeof src === 'string' && src.trim() !== '') {
    return (
      <section className="custom">
        <iframe
          className="html-iframe"
          src={src}
          sandbox="allow-scripts allow-same-origin"
          title="html content"
        />
      </section>
    );
  }

  // Mode 1: inline HTML — load via srcDoc.
  if (typeof html !== 'string' || html.trim() === '') {
    return <InvalidNote reason="invalid spec: provide `html` (inline) or `src` (URL)" />;
  }

  // srcDoc iframes have no base URL: href="#section" links resolve against
  // about:blank, so clicking one navigates the frame to about:blank#section
  // and blanks the page. Fix: give the document a resolvable base URL so
  // anchors stay in-document. No script injection — the page's own JS
  // (hamburger toggle etc.) runs untouched.
  const baseFix = '<base href="about:srcdoc">';
  const srcDoc = /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, (m) => `${m}${baseFix}`)
    : `${baseFix}${html}`;

  return (
    <section className="custom">
      <iframe
        className="html-iframe"
        srcDoc={srcDoc}
        sandbox="allow-scripts"
        title="html content"
      />
    </section>
  );
}