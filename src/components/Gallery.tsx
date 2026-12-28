// Gallery — a responsive grid of media thumbnails (images, video, audio).
// Clicking a thumbnail opens a fullscreen zoom (plain player, no region
// drawing, no undo). The zoom view carries the only download button,
// styled exactly like Media's `.media-download`. The grid itself is
// clean: thumbnails + basenames only. Audio cells show a play tile.
// Registry key: `gallery`.
//
// Spec shape:
//   {"type":"gallery","label":"…","items":[{"path":"…/x.png"} | {"path":"…","label":"…"}]}
// Items accept a string shorthand too: {"type":"gallery","items":["…/a.png"]}
// `path` is used as-is for the element's `src`, same rule as Media:
// /file?path=… and bare absolute paths are rewritten to the spec server
// origin (:9377). File type is auto-detected from the extension.

import { useState } from 'react';

export interface GalleryItem {
  path: string;
  label?: string;
}

export interface GalleryProps {
  items: unknown;
}

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const AUDIO_EXTS = ['mp3', 'wav', 'ogg'];
const VIDEO_EXTS = ['mp4', 'webm'];

type Kind = 'image' | 'audio' | 'video' | 'unknown';

function getExtension(path: string): string | null {
  const qs = path.split('?')[1];
  if (qs) {
    const inner = new URLSearchParams(qs).get('path');
    if (inner) {
      const base = inner.slice(inner.lastIndexOf('/') + 1);
      const dot = base.lastIndexOf('.');
      if (dot > 0 && dot < base.length - 1) return base.slice(dot + 1).toLowerCase();
    }
  }
  const cleaned = path.split('#')[0].split('?')[0];
  const base = cleaned.slice(cleaned.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return null;
  return base.slice(dot + 1).toLowerCase();
}

function kindOf(path: string): Kind {
  const ext = getExtension(path);
  if (ext && IMAGE_EXTS.includes(ext)) return 'image';
  if (ext && AUDIO_EXTS.includes(ext)) return 'audio';
  if (ext && VIDEO_EXTS.includes(ext)) return 'video';
  return 'unknown';
}

// /file?path=… and bare absolute paths are served by the spec server
// (:9377), not the Vite origin — same rewrite as Media.
function toSrc(path: string): string {
  if (path.startsWith('/file')) {
    return `${window.location.protocol}//${window.location.hostname}:9377${path}`;
  }
  if (path.startsWith('/') && !path.startsWith('//')) {
    return `${window.location.protocol}//${window.location.hostname}:9377/file?path=${encodeURIComponent(path)}`;
  }
  return path;
}

function baseName(path: string): string {
  let p = path;
  if (path.includes('?')) {
    const inner = new URLSearchParams(path.split('?')[1]).get('path');
    if (inner) p = inner;
  }
  return p.slice(p.lastIndexOf('/') + 1);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function normalizeItems(raw: unknown): { items: GalleryItem[]; notes: string[] } {
  const items: GalleryItem[] = [];
  const notes: string[] = [];
  if (!Array.isArray(raw)) return { items, notes };
  raw.forEach((entry, i) => {
    if (typeof entry === 'string' && entry.trim() !== '') {
      items.push({ path: entry });
      return;
    }
    if (isObject(entry) && typeof entry.path === 'string' && entry.path.trim() !== '') {
      items.push({
        path: entry.path,
        label: typeof entry.label === 'string' && entry.label !== '' ? entry.label : undefined,
      });
      return;
    }
    notes.push(`item ${i} skipped (needs a non-empty "path")`);
  });
  return { items, notes };
}

function InvalidNote({ reason }: { reason: string }) {
  return (
    <section className="gallery">
      <p className="gallery-invalid">{reason}</p>
    </section>
  );
}

function ZoomView({ item, onClose }: { item: GalleryItem; onClose: () => void }) {
  const kind = kindOf(item.path);
  const src = toSrc(item.path);
  const name = item.label ?? baseName(item.path);
  // The grid shows the basename only; the zoom view shows the FULL
  // path (as passed in the spec) so the file can be identified.
  const fullPath = item.path;
  // Backdrop click close: any click that lands on the blurred
  // backdrop itself (empty space around the media) closes — presses
  // on the media, ✕ or download are children and never reach it.
  const onBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <div
      className="gallery-zoom-overlay"
      onClick={onBackdropClick}
    >
      <div className="gallery-zoom">
        {kind === 'image' && <img className="gallery-zoom-media" src={src} alt={name} />}
        {kind === 'video' && <video className="gallery-zoom-media" src={src} controls autoPlay />}
        {kind === 'audio' && (
          <audio className="gallery-zoom-audio" src={src} controls autoPlay />
        )}
        {kind === 'unknown' && <p className="gallery-invalid">unsupported media: "{item.path}"</p>}
        <button
          type="button"
          className="region-close-btn"
          aria-label="Close zoom"
          title="Close"
          onClick={onClose}
        >
          ✕
        </button>
        <p className="gallery-zoom-name">{fullPath}</p>
        <a className="media-download" href={src} download={name}>Download</a>
      </div>
    </div>
  );
}

export function Gallery({ items: rawItems }: GalleryProps) {
  const [zoom, setZoom] = useState<GalleryItem | null>(null);
  if (!Array.isArray(rawItems)) {
    return <InvalidNote reason="invalid spec: `items` must be an array" />;
  }
  const { items, notes } = normalizeItems(rawItems);
  if (items.length === 0) {
    return <InvalidNote reason="invalid spec: no valid items" />;
  }

  return (
    <section className="gallery">
      {notes.map((note, i) => (
        <p key={i} className="gallery-note">{note}</p>
      ))}
      <div className="gallery-grid">
        {items.map((item, i) => {
          const kind = kindOf(item.path);
          const name = item.label ?? baseName(item.path);
          return (
            <button
              key={`${item.path}#${i}`}
              type="button"
              className="gallery-cell"
              onClick={() => setZoom(item)}
              title={name}
            >
              {kind === 'image' && (
                <img className="gallery-thumb" src={toSrc(item.path)} alt={name} loading="lazy" />
              )}
              {kind === 'video' && (
                <video className="gallery-thumb" src={toSrc(item.path)} preload="metadata" muted playsInline />
              )}
              {kind === 'audio' && <span className="gallery-audio-tile" aria-hidden="true">▶</span>}
              {kind === 'unknown' && <span className="gallery-audio-tile" aria-hidden="true">?</span>}
              <span className="gallery-cell-label">{name}</span>
            </button>
          );
        })}
      </div>
      {zoom && <ZoomView item={zoom} onClose={() => setZoom(null)} />}
    </section>
  );
}
