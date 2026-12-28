// Shared helpers for the spec server — extracted so unit tests can import
// them without booting the real HTTP/WS server (which binds :9377).

// RFC 5987 Content-Disposition filename. Node's writeHead rejects raw
// non-ASCII characters in header values (ERR_INVALID_CHAR) — a single
// /file request for "Colonel Carrot’s Grand Circus Rally.png" used to
// crash the WHOLE spec server, and systemd restarts wiped its in-memory
// history ring buffer. That is why the panel looked "flushed": every
// reconnect replayed an empty history, so images vanished after the fact.
// `attachment` (default) forces a real download instead of inline display
// (browsers ignore the `download` attribute when the response is inline
// cross-origin, so the panel navigated to the image instead). Media
// elements (img/video/audio) don't send the `download` query param, so
// they keep getting inline via `display='inline'`.
export function contentDisposition(filename: string, display: 'attachment' | 'inline' = 'attachment'): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `${display}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

// Media elements fetch /file?path=... without ?download=1; the anchor
// (and only the anchor) passes it, so the server can serve inline for
// display and attachment for download.
export function downloadSrc(src: string): string {
  return src.includes('?') ? `${src}&download=1` : `${src}?download=1`;
}

// Client-side mirror of downloadSrc (server-helpers is server-only in
// spirit, but this pure string helper is shared by the panel UI).
export { downloadSrc as downloadHref };
