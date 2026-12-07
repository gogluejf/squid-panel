// Html — renders an HTML document/snippet inside a sandboxed iframe so the
// content's own CSS renders intact (no style leakage either way). The
// iframe sandbox has NO allow-scripts, so embedded JS cannot execute —
// full-document HTML is safe to pass through unsanitized into srcDoc.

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
    <section className="custom">
      <iframe
        className="html-iframe"
        srcDoc={html}
        sandbox="allow-scripts"
        title="html content"
      />
    </section>
  );
}