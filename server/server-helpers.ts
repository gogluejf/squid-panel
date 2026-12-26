// Shared helpers for the spec server — extracted so unit tests can import
// them without booting the real HTTP/WS server (which binds :9377).

// RFC 5987 Content-Disposition filename. Node's writeHead rejects raw
// non-ASCII characters in header values (ERR_INVALID_CHAR) — a single
// /file request for "Colonel Carrot’s Grand Circus Rally.png" used to
// crash the WHOLE spec server, and systemd restarts wiped its in-memory
// history ring buffer. That is why the panel looked "flushed": every
// reconnect replayed an empty history, so images vanished after the fact.
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
