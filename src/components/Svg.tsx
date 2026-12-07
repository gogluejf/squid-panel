// Svg — renders raw SVG markup as a responsive image with a download button.
// SVG is converted to a data-URI <img> to avoid namespace issues with
// dangerouslySetInnerHTML. Script tags are stripped; viewBox is parsed to
// set an explicit aspect-ratio so the image renders correctly in all browsers.

export interface SvgProps {
  svg: string;
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="custom">
      <p className="custom-invalid">{reason}</p>
    </section>
  );
}

export function Svg({ svg }: SvgProps) {
  if (typeof svg !== 'string' || svg.trim() === '') {
    return <InvalidNote reason="invalid spec: `svg` must be a non-empty string" />;
  }

  const cleanSvg = svg.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const dataUri = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(cleanSvg)))}`;

  // Parse viewBox to set aspect-ratio (Firefox can't derive it from viewBox-only SVG).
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