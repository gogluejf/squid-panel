// Media — single primitive for images, audio, and video. The `path` field
// is used as-is for the element's `src`: relative paths resolve against the
// pane origin (e.g. "/assets/foo.png" → dev-server-served file), while
// absolute file:// URLs will NOT load in a browser (security restriction).
// If assets live outside the pane origin, serve them (e.g. via the spec
// server) and reference them with a path-relative URL.
//
// File type is auto-detected from the extension (case-insensitive), after
// stripping any query string or fragment from the path.

export interface MediaProps {
  path: string;
}

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const AUDIO_EXTS = ['mp3', 'wav', 'ogg'];
const VIDEO_EXTS = ['mp4', 'webm'];

// Extract the extension from a path, ignoring query strings and fragments.
// Returns the lowercased extension, or null if there is none.
function getExtension(path: string): string | null {
  // Strip fragment first, then query (fragment can only follow query).
  const cleaned = path.split('#')[0].split('?')[0];
  const base = cleaned.slice(cleaned.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return null; // no ext, hidden file, or trailing dot
  return base.slice(dot + 1).toLowerCase();
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="media">
      <p className="media-invalid">{reason}</p>
    </section>
  );
}

export function Media({ path }: MediaProps) {
  if (typeof path !== 'string' || path.trim() === '') {
    return <InvalidNote reason="invalid spec: `path` must be a non-empty string" />;
  }

  const ext = getExtension(path);

  if (ext !== null && IMAGE_EXTS.includes(ext)) {
    return (
      <section className="media">
        <img className="media-image" src={path} alt={`media: ${path}`} />
      </section>
    );
  }
  if (ext !== null && AUDIO_EXTS.includes(ext)) {
    return (
      <section className="media">
        <audio className="media-audio" controls src={path}>
          Audio not supported: {path}
        </audio>
      </section>
    );
  }
  if (ext !== null && VIDEO_EXTS.includes(ext)) {
    return (
      <section className="media">
        <video className="media-video" controls src={path}>
          Video not supported: {path}
        </video>
      </section>
    );
  }

  return (
    <InvalidNote
      reason={
        ext === null
          ? `unsupported media: no file extension in path "${path}"`
          : `unsupported media type: ".${ext}" — supported: images (${IMAGE_EXTS.join(', ')}), audio (${AUDIO_EXTS.join(', ')}), video (${VIDEO_EXTS.join(', ')})`
      }
    />
  );
}