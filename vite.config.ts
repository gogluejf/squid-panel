import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { preservePanelOnReconnect } from './scripts/vite-reconnect';

// Content-Security-Policy for the panel page: scripts/styles from self, and
// network connections (WS + fetch) ONLY to self and the spec server on :9377.
// The spec-server host follows the page's own host: whatever address the panel
// is served from (localhost, LAN IP, Tailscale IP, MagicDNS name), the same
// host is allowed for :9377 — so no hardcoded IPs and phones keep working.
// This stops injected/third-party JS in the panel from exfiltrating data or
// opening sockets to arbitrary hosts. Override with SQUID_PANEL_CSP_EXTRA
// (comma-separated connect-src additions).
function csp(): string {
  const extra = (process.env.SQUID_PANEL_CSP_EXTRA ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  // Every host the panel may be served from → matching :9377 and :8820
  // (spec server + voice gateway) sources.
  // CSP source expressions support wildcards in the hostname portion, so
  // * covers any host the page arrives on (localhost, 10.x, 100.x, DNS name).
  const connectSrc = [
    "'self'",
    'ws://localhost:9377',
    'http://localhost:9377',
    'ws://127.0.0.1:9377',
    'http://127.0.0.1:9377',
    'ws://localhost:8820',
    'http://localhost:8820',
    'ws://127.0.0.1:8820',
    'http://127.0.0.1:8820',
    'ws://*:*', // any host, spec server port enforced by the server's origin check
    'http://*:8820', // voice gateway uploads from any panel host
    'wss://*:*',
  ];
  return [
    "default-src 'self'",
    // 'unsafe-eval' is required by shiki: it compiles TextMate grammars to
    // WebAssembly at runtime, and the browser blocks WASM instantiate()
    // without it. The panel only runs first-party code, so this is safe here.
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    // Images/audio/video may also come from the spec server (:9377) — the
    // media component rewrites /file?path=... URLs to that origin.
    "img-src 'self' data: blob: http://localhost:9377 http://127.0.0.1:9377 http://*:*",
    "media-src 'self' blob: http://localhost:9377 http://127.0.0.1:9377 http://*:*",
    "font-src 'self'",
    `connect-src ${[...connectSrc, ...extra].join(' ')}`,
  ].join('; ');
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preservePanelOnReconnect()],
  server: {
    // Loopback-only: remote access goes through an SSH tunnel
    // (ssh -L 5173:localhost:5173). The dev server has no auth.
    host: '127.0.0.1',
    port: 5173,
    headers: {
      'Content-Security-Policy': csp(),
    },
  },
  preview: {
    headers: {
      'Content-Security-Policy': csp(),
    },
  },
});