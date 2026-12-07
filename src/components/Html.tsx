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

  // srcDoc iframes have no base URL, so clicking an href="#section" link
  // attempts a navigation the sandbox blocks — blanking the page. Inject a
  // capture-phase handler that turns in-page anchor clicks into smooth
  // scrolls. The page's own hamburger handler must keep working, so we
  // never stopPropagation — only preventDefault on anchor clicks.
  const anchorFix = `<script>document.addEventListener('click',function(e){var t=e.target;var a=t&&t.closest?t.closest('a[href^="#"]'):null;if(!a)return;e.preventDefault();var id=decodeURIComponent(a.getAttribute('href').slice(1));var el=document.getElementById(id);if(el)el.scrollIntoView({behavior:'smooth',block:'start'});},true);<\/script>`;
  const srcDoc = html.includes('</body>')
    ? html.replace('</body>', `${anchorFix}</body>`)
    : `${html}${anchorFix}`;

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