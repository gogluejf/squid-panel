// Squid-OS Visual — WebSocket server + JSON POST endpoint.
//
// Listens on port 9377 by default (override with PORT). Any client may POST a
// JSON spec to /spec and it is
// broadcast to ALL connected WebSocket clients in real time. Clients may
// also send JSON messages over the socket, which are broadcast likewise.

import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createReadStream, statSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { extname, normalize, sep } from 'node:path';
import { homedir } from 'node:os';

const PORT = Number(process.env.PORT ?? 9377);

// ── WS origin allowlist ──────────────────────────────────────────────────────
// WebSocket has no CORS: any webpage could connect to ws://localhost:9377 and
// read/write specs. The server must police itself. Allowed origins:
//   - loopback pane UI (localhost/127.0.0.1 on any port)
//   - LAN + Tailscale addresses the pane is served from (host-based)
// Override/extend with SQUID_VISUAL_ORIGINS (comma-separated origin list).
function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>([
    'http://localhost', 'http://127.0.0.1',
  ]);
  const extra = process.env.SQUID_VISUAL_ORIGINS;
  if (extra) {
    for (const o of extra.split(',')) {
      const trimmed = o.trim();
      if (trimmed) origins.add(trimmed);
    }
  }
  // Any http origin from a private/tailnet address is acceptable (the pane
  // is only reachable there anyway): 10.x, 192.168.x, 172.16-31.x, 100.64-127.x
  const privateHost = (host: string) =>
    /^localhost$|^127\.0\.0\.1$/.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);
  return new Proxy(origins, {
    get(target, prop) {
      if (prop === 'has' && typeof target.has === 'function') {
        return (value: string) => {
          if (target.has(value)) return true;
          try {
            return privateHost(new URL(value).hostname);
          } catch {
            return false;
          }
        };
      }
      return Reflect.get(target, prop);
    },
  }) as Set<string>;
}

const ALLOWED_ORIGINS = buildAllowedOrigins();

// ── voice gateway bridge ─────────────────────────────────────────────────────
// Shell out to the squid-voice-gw CLI (PATH first, then ~/.local/bin). The
// pane never speaks HTTP to the gateway directly.
function voiceGwCli(): string {
  const path = process.env.PATH ?? '';
  for (const dir of path.split(':')) {
    if (!dir) continue;
    const candidate = `${dir}/squid-voice-gw`;
    try {
      statSync(candidate);
      return candidate;
    } catch { /* keep looking */ }
  }
  return `${homedir()}/.local/bin/squid-voice-gw`;
}

function runVoiceGw(action: string, timeoutSec: number): { stdout: string } {
  const stdout = execFileSync(voiceGwCli(), [action], {
    encoding: 'utf8',
    timeout: timeoutSec * 1000,
  });
  return { stdout };
}

let voiceBusy = false;

/** Fire-and-forget voice command in a worker; stop can block on transcription. */
function voiceCmd(action: 'start' | 'stop'): boolean {
  if (action === 'start' && voiceBusy) return false; // already capturing
  voiceBusy = true;
  const child = spawn(voiceGwCli(), [action], { stdio: 'ignore' });
  child.on('close', code => {
    console.log('[server] voice/%s exited with %s', action, code);
    voiceBusy = false;
  });
  child.on('error', err => {
    console.error('[server] voice/%s failed: %s', action, err.message);
    voiceBusy = false;
  });
  return true;
}

// Media roots: GET /file may be given an absolute path (served directly, no
// root restriction) or a bare name (resolved against the default media dir).
// Configure extra allowed roots with SQUID_VISUAL_MEDIA (comma-separated).
const MEDIA_ROOTS = [
  normalize(process.env.SQUID_VISUAL_MEDIA ?? `${homedir()}/src/squid-os-visual/media`),
];

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

// Resolve a requested path to a real file. Absolute paths are served as-is;
// bare names are resolved against the configured media roots.
function resolveMediaFile(requested: string): string | null {
  if (requested.startsWith(sep)) {
    try {
      const st = statSync(requested);
      if (st.isFile()) return requested;
      return null;
    } catch {
      return null;
    }
  }
  const target = normalize(`${MEDIA_ROOTS[0]}${sep}${requested}`);
  if (target !== MEDIA_ROOTS[0] && !target.startsWith(MEDIA_ROOTS[0] + sep)) return null;
  try {
    const st = statSync(target);
    if (!st.isFile()) return null;
    return target;
  } catch {
    return null;
  }
}

const server = createServer((req, res) => {
  // GET /file?path=... — serve a file from the media root.
  if (req.method === 'GET' && req.url?.startsWith('/file')) {
    const qs = new URL(req.url, 'http://localhost').searchParams;
    const requested = qs.get('path') ?? '';
    const file = resolveMediaFile(requested);
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('file not found in media root');
      return;
    }
    const ext = extname(file).toLowerCase();
    const mime = MIME[ext] ?? 'application/octet-stream';
    const st = statSync(file);
    const filename = file.slice(file.lastIndexOf('/') + 1);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': String(st.size),
      'Cache-Control': 'no-cache',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    createReadStream(file).pipe(res);
    return;
  }

  if (req.method === 'POST' && req.url === '/flush') {
    // Clear the history ring buffer and notify all clients to clear their
    // local spec lists. Control message, not a renderable spec.
    history.length = 0;
    broadcast(JSON.stringify({ flush: true }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, clients: clientCount() }));
    return;
  }

  // ── voice channel ─────────────────────────────────────────────────────────
  // The pane's only network peer for voice: endpoints shell out to the
  // squid-voice-gw CLI so there is no HTTP-to-HTTP coupling between the
  // daemons (same pattern as the presentations deck server).
  if (req.method === 'POST' && (req.url === '/voice/start' || req.url === '/voice/stop')) {
    const action = req.url === '/voice/start' ? 'start' : 'stop';
    const accepted = voiceCmd(action);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(accepted
      ? { ok: true, action }
      : { ok: false, action, error: 'busy' }));
    return;
  }

  if (req.method === 'GET' && req.url?.startsWith('/voice/status')) {
    try {
      const out = runVoiceGw('status', 10);
      const data = JSON.parse(out.stdout || '{}');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(e) }));
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/spec') {
    let body = '';
    let settled = false;
    req.on('data', chunk => {
      body += chunk;
      // Guard against absurd payloads (1 MiB cap).
      if (body.length > 10_485_760 && !settled) {
        settled = true;
        res.writeHead(413, { 'Content-Type': 'text/plain' });
        res.end('payload too large');
        req.destroy();
      }
    });
    req.on('end', () => {
      if (settled) return; // already responded with 413
      settled = true;
      let spec: unknown;
      try {
        spec = JSON.parse(body);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('invalid JSON');
        return;
      }
      const payload = JSON.stringify(spec);
      broadcast(payload);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, clients: clientCount() }));
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

const wss = new WebSocketServer({ noServer: true });

// Reject WS upgrades from unexpected origins (see ALLOWED_ORIGINS). Requests
// with no Origin header (CLI tools, native clients) are allowed.
server.on('upgrade', (req, socket, head) => {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    console.warn('[server] rejected WS upgrade from origin %s', origin);
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => {
    wss.emit('connection', ws, req);
  });
});

// Ring buffer of recent specs (last 100) so late-joining clients (phone,
// second pane) sync to the same state instead of diverging per-device.
const HISTORY_MAX = 100;
const history: string[] = [];

function recordAndBroadcast(payload: string): void {
  history.push(payload);
  if (history.length > HISTORY_MAX) history.shift();
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

function clientCount(): number {
  let n = 0;
  wss.clients.forEach(c => {
    if (c.readyState === WebSocket.OPEN) n++;
  });
  return n;
}

function broadcast(payload: string): void {
  recordAndBroadcast(payload);
}

wss.on('connection', ws => {
  console.log('[server] client connected (%d total)', clientCount());

  // Sync late-joiners: send the full history (oldest → newest) so every
  // client has the same buffer regardless of when it connected.
  for (const payload of history) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }

  ws.on('message', data => {
    // Clients echoing raw JSON specs over the socket are broadcast too.
    try {
      JSON.parse(data.toString());
      broadcast(data.toString());
    } catch {
      ws.send(JSON.stringify({ error: 'invalid JSON' }));
    }
  });

  ws.on('close', () => {
    console.log('[server] client disconnected (%d remaining)', clientCount());
  });
});

server.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT} (ws + POST /spec + GET /file)`);
  console.log(`[server] media root: ${MEDIA_ROOTS[0]}`);
});