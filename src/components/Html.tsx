// Html — renders an HTML document/snippet inside a sandboxed iframe so the
// content's own CSS renders intact (no style leakage either way). The
// iframe sandbox allows scripts (interactive pages work) but the frame is
// origin-isolated: no access to the pane's DOM, cookies, or storage.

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