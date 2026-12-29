// Media — single primitive for images, audio, and video. The `path` field
// is used as-is for the element's `src`: relative paths resolve against the
// panel origin (e.g. "/assets/foo.png" → dev-server-served file), while
// absolute file:// URLs will NOT load in a browser (security restriction).
// If assets live outside the panel origin, serve them (e.g. via the spec
// server) and reference them with a path-relative URL.
//
// File type is auto-detected from the extension (case-insensitive), after
// stripping any query string or fragment from the path.

import { useState } from 'react';
import { RegionCanvas } from './RegionCanvas';
import type { ImageRegion, RegionStore } from './regionGeometry';

export interface MediaProps {
  path: string;
  /** The spec's unique id — passed through to RegionCanvas. */
  specId?: string;
  /** Shared drawing state (App's regionsRef entry) — survives
   *  parent ⇄ fullscreen remounts. */
  store?: RegionStore;
  /** Region store callback, passed by App so drawn highlights on this
   *  image are available to the voice/composer send paths. */
  onRegionChange?: (region: ImageRegion | null) => void;
  /** Tap on the image (parent view) → open fullscreen. */
  onOpenFullscreen?: () => void;
  /** Fullscreen editor rendering. */
  fullscreen?: boolean;
  onClose?: () => void;
}

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const AUDIO_EXTS = ['mp3', 'wav', 'ogg'];
const VIDEO_EXTS = ['mp4', 'webm'];
// PDF renders in the browser's built-in viewer — a plain file type like
// the others, NOT a spec type (html stays separate: trusted sanitized
// markup, not a file). No fullscreen editor, no RegionCanvas.
const DOCUMENT_EXTS = ['pdf'];
const ARCHIVE_EXTS = ['zip'];
// Catch-all: anything with an extension not previewed above (xcf, blend,
// psd, tar, exe, …) renders as a generic file tile + Download. The tile
// never previews the bytes — it is an <a download> only, so unknown types
// cannot execute or render. Extensionless paths stay InvalidNote.

// Extract the extension from a path, ignoring query strings and fragments.
// Returns the lowercased extension, or null if there is none.
// Also handles /file?path=NAME.ext URLs: the real extension lives in the
// `path` query parameter, so extract it from there when present.
function getExtension(path: string): string | null {
  // If this is a /file?path=... URL, use the path parameter's extension.
  const qs = path.split('?')[1];
  if (qs) {
    const params = new URLSearchParams(qs);
    const inner = params.get('path');
    if (inner) {
      const base = inner.slice(inner.lastIndexOf('/') + 1);
      const dot = base.lastIndexOf('.');
      if (dot > 0 && dot < base.length - 1) return base.slice(dot + 1).toLowerCase();
    }
  }
  // Strip fragment first, then query (fragment can only follow query).
  const cleaned = path.split('#')[0].split('?')[0];
  const base = cleaned.slice(cleaned.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return null; // no ext, hidden file, or trailing dot
  return base.slice(dot + 1).toLowerCase();
}

// Download anchor only: ?download=1 makes the spec server answer
// Content-Disposition: attachment (media elements fetch without it and
// stay inline). Browsers ignore `download` on inline cross-origin
// responses and would navigate away instead.
function downloadHref(src: string): string {
  return src.includes('?') ? `${src}&download=1` : `${src}?download=1`;
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="media">
      <p className="media-invalid">{reason}</p>
    </section>
  );
}

export function Media({ path, specId, store, onRegionChange, onOpenFullscreen, fullscreen, onClose }: MediaProps) {
  // Natural dimensions, read off the loaded element (img/video) — never
  // guessed from the display box. null until the element fires load.
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  if (typeof path !== 'string' || path.trim() === '') {
    return <InvalidNote reason="invalid spec: `path` must be a non-empty string" />;
  }

  // /file?path=... URLs are served by the spec server (:9377) through the
  // same-origin Vite proxy (/spec → :9377) — no cross-origin fetch.
  // A bare absolute filesystem path (/home/.../x.mp3) is handled the same way:
  // the spec server serves absolute paths from disk, so route it through
  // /spec/file?path=... instead of letting the browser treat it as a
  // relative URL against the panel origin (which 404s / demuxer-errors).
  let src = path;
  if (path.startsWith('/file')) {
    src = `/spec${path}`;
  } else if (path.startsWith('/') && !path.startsWith('//')) {
    src = `/spec/file?path=${encodeURIComponent(path)}`;
  }

  const ext = getExtension(path);
  // Display name: full path (strip query for /file?path=... URLs).
  let name = path;
  if (path.includes('?')) {
    const params = new URLSearchParams(path.split('?')[1]);
    const inner = params.get('path');
    if (inner) name = inner;
  }

  if (ext !== null && IMAGE_EXTS.includes(ext)) {
    // Fullscreen: bare image only — no frame, name, info, or download link.
    // The parent view keeps the framed .media card.
    if (fullscreen) {
      return (
        <RegionCanvas
          src={src}
          path={path}
          specId={specId ?? ''}
          store={store}
          onChange={region => onRegionChange?.(region)}
          onDims={d => setDims(d)}
          fullscreen={fullscreen}
          onClose={onClose}
        />
      );
    }
    return (
      <section className="media">
        <div onClick={onOpenFullscreen}>
          <RegionCanvas
            src={src}
            path={path}
            specId={specId ?? ''}
            store={store}
            onChange={region => onRegionChange?.(region)}
            onDims={d => setDims(d)}
            fullscreen={fullscreen}
            onClose={onClose}
          />
        </div>
        <p className="media-name">{name}</p>
        {dims && <p className="media-info">{dims.w} × {dims.h}</p>}
        <a className="media-download" href={downloadHref(src)} download={name}>Download</a>
      </section>
    );
  }
  if (ext !== null && ARCHIVE_EXTS.includes(ext)) {
    return (
      <section className="media">
        <div className="media-archive-tile" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="120" height="120" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <path d="M20 6h-4L14 3H4v18h16V6z" strokeLinejoin="round" />
            <path d="M14 3v4h4" strokeLinejoin="round" />
            <path d="M12 11v6M9 14.5l3-3.5 3 3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <p className="media-name">{name}</p>
        <a className="media-download" href={downloadHref(src)} download={name}>Download</a>
      </section>
    );
  }
  if (ext !== null && DOCUMENT_EXTS.includes(ext)) {
    return (
      <section className="media">
        <iframe className="media-document" title={name} src={src} />
        <p className="media-name">{name}</p>
        <a className="media-download" href={downloadHref(src)} download={name}>Download</a>
      </section>
    );
  }
  if (ext !== null && AUDIO_EXTS.includes(ext)) {
    return (
      <section className="media">
        <audio className="media-audio" controls src={src}>
          Audio not supported: {path}
        </audio>
        <p className="media-name">{name}</p>
        <a className="media-download" href={downloadHref(src)} download={name}>Download</a>
      </section>
    );
  }
  if (ext !== null && VIDEO_EXTS.includes(ext)) {
    return (
      <section className="media">
        <video
          className="media-video"
          controls
          src={src}
          onLoadedMetadata={e => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setDims({ w: v.videoWidth, h: v.videoHeight });
            }
          }}
        >
          Video not supported: {path}
        </video>
        <p className="media-name">{name}</p>
        {dims && <p className="media-info">{dims.w} × {dims.h}</p>}
        <a className="media-download" href={downloadHref(src)} download={name}>Download</a>
      </section>
    );
  }

  // Catch-all: any extension not previewed above is a plain downloadable
  // file — icon + name + Download, never a preview of the bytes.
  if (ext !== null) {
    return (
      <section className="media">
        <div className="media-generic-tile" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="120" height="120" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" strokeLinejoin="round" />
            <path d="M14 3v6h6" strokeLinejoin="round" />
            <path d="M9 13h6M9 17h4" strokeLinecap="round" />
          </svg>
        </div>
        <p className="media-name">{name}</p>
        <a className="media-download" href={downloadHref(src)} download={name}>Download</a>
      </section>
    );
  }

  return (
    <InvalidNote reason={`unsupported media: no file extension in path "${path}"`} />
  );
}