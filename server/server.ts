// squid-panel — WebSocket server + JSON POST endpoint.
//
// Listens on port 9377 by default (override with PORT). Any client may POST a
// JSON spec to /spec and it is
// broadcast to ALL connected WebSocket clients in real time. Clients may
// also send JSON messages over the socket, which are broadcast likewise.

import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createReadStream, statSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { extname, normalize, sep } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { contentDisposition } from './server-helpers';

const PORT = Number(process.env.PORT ?? 9377);

// ── WS origin allowlist ──────────────────────────────────────────────────────
// WebSocket has no CORS: any webpage could connect to ws://localhost:9377 and
// read/write specs. The server must police itself. Allowed origins:
//   - loopback panel UI (localhost/127.0.0.1 on any port)
//   - LAN + Tailscale addresses the panel is served from (host-based)
// Override/extend with SQUID_PANEL_ORIGINS (comma-separated origin list).
function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>([
    'http://localhost', 'http://127.0.0.1',
  ]);
  const extra = process.env.SQUID_PANEL_ORIGINS;
  if (extra) {
    for (const o of extra.split(',')) {
      const trimmed = o.trim();
      if (trimmed) origins.add(trimmed);
    }
  }
  // Any http origin from a private/tailnet address is acceptable (the panel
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

// Media roots: GET /file may be given an absolute path (served directly, no
// root restriction) or a bare name (resolved against the default media dir).
// Configure extra allowed roots with SQUID_PANEL_MEDIA (comma-separated).
const MEDIA_ROOTS = [
  normalize(process.env.SQUID_PANEL_MEDIA ?? `${homedir()}/src/squid-panel/media`),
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
    // Only the Download anchor passes ?download=1. Media elements fetch the
    // same URL without it, so they get inline; the anchor gets attachment
    // (browsers ignore `download` on inline cross-origin responses and
    // navigate away instead — the panel was being replaced by the image).
    const wantDownload = qs.get('download') === '1';
    const disposition = wantDownload ? 'attachment' : 'inline';
    // Range support: media elements (audio/video) need byte-range requests to
    // build a seekable timeline. Without Accept-Ranges + 206 Partial Content,
    // Chromium reports seekable=0 and the scrubber snaps back on every drag.
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        let start = m[1] ? parseInt(m[1], 10) : 0;
        let end = m[2] ? parseInt(m[2], 10) : st.size - 1;
        if (isNaN(start)) start = 0;
        if (isNaN(end) || end >= st.size) end = st.size - 1;
        if (start > end || start >= st.size) {
          res.writeHead(416, {
            'Content-Range': `bytes */${st.size}`,
            'Access-Control-Allow-Origin': '*',
          });
          res.end();
          return;
        }
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-cache',
          'Access-Control-Allow-Origin': '*',
          'Content-Disposition': contentDisposition(filename, disposition),
        });
        createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': String(st.size),
      'Cache-Control': 'no-cache',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      // Media elements need inline to fetch/play; the Download anchor
      // passes ?download=1 and gets attachment instead.
      'Content-Disposition': contentDisposition(filename, disposition),
    });
    createReadStream(file).pipe(res);
    return;
  }

  if (req.method === 'POST' && req.url === '/flush') {
    // Clear the history ring buffer and notify all clients to clear their
    // local spec lists. Control message, not a renderable spec.
    history.length = 0;
    sendToClients(JSON.stringify({ flush: true }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, clients: clientCount() }));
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
      // Every spec gets a stable UUID so clients can track answers and
      // deduplicate (questions especially: one id = one answer).
      if (typeof spec === 'object' && spec !== null && !Array.isArray(spec)) {
        (spec as Record<string, unknown>).id ??= randomUUID();
      }
      const payload = JSON.stringify(spec);
      broadcast(payload);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, clients: clientCount() }));
    });
    return;
  }

  // Uploads go directly to the voice gateway (:8820 /uploads) —
  // the browser posts there; this server has no file endpoints.

  if (req.url === '/answer') {
    // CORS: the panel is served from :5173 (Vite) and posts here on :9377.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('method not allowed');
      return;
    }
    // Panel → server: a question answer. Body: { id, answer } where `answer`
    // is the chosen choice's value (or "cancelled"). The server looks up the
    // question spec by id (history + in-flight questions), builds a labelled
    // message, and delivers it to the live Squid-OS TUI via `squid-os input
    // send --source panel`. The answer is then broadcast back so every panel
    // sees the question as resolved.
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(body);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('invalid JSON');
        return;
      }
      const id = typeof obj.id === 'string' ? obj.id : '';
      const answer = typeof obj.answer === 'string' ? obj.answer : '';
      if (!id || !answer) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('id and answer are required');
        return;
      }
      deliverAnswer(id, answer).then(result => {
        res.writeHead(result.ok ? 200 : 502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      }).catch(err => {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(String(err));
      });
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
// second panel) sync to the same state instead of diverging per-device.
const HISTORY_MAX = 100;
const history: string[] = [];

// ── Question answering ──────────────────────────────────────────────────────
// Questions are specs with type "question". The server remembers the last
// question per id so an /answer can be labelled with its full context
// ("Question: … / Answer: …") even when the user replies much later, after
// newer specs have pushed it out of view. Persisted to disk so answers still
// work across server restarts.
const QUESTIONS_FILE = `${homedir()}/.config/squid-panel/questions.json`;
const questionsById = new Map<string, { question: string; choices: Array<{ label: string; value: string }> }>();
const ANSWERED_MAX = 200;

// Answers are persisted separately: the server is the source of truth for
// "was this question answered?", so any panel (phone, second browser, reload)
// sees the resolved state — history replay injects it, and dedup survives
// server restarts.
const ANSWERS_FILE = `${homedir()}/.config/squid-panel/answers.json`;
const answersById = new Map<string, { answer: string; cancelled: boolean }>();

function loadAnswers(): void {
  try {
    if (!existsSync(ANSWERS_FILE)) return;
    const data = JSON.parse(readFileSync(ANSWERS_FILE, 'utf8'));
    if (data && typeof data === 'object') {
      for (const [id, a] of Object.entries(data)) {
        if (a && typeof a === 'object') {
          const rec = a as { answer?: unknown; cancelled?: unknown };
          if (typeof rec.answer === 'string') {
            answersById.set(id, { answer: rec.answer, cancelled: rec.cancelled === true });
          }
        }
      }
    }
  } catch { /* corrupt file — start fresh */ }
}

function saveAnswers(): void {
  try {
    const obj: Record<string, unknown> = {};
    for (const [id, a] of answersById) obj[id] = a;
    writeFileSync(ANSWERS_FILE, JSON.stringify(obj));
  } catch { /* best effort */ }
}

function loadQuestions(): void {
  try {
    if (!existsSync(QUESTIONS_FILE)) return;
    const data = JSON.parse(readFileSync(QUESTIONS_FILE, 'utf8'));
    if (data && typeof data === 'object') {
      for (const [id, q] of Object.entries(data)) {
        if (q && typeof q === 'object') {
          questionsById.set(id, q as { question: string; choices: Array<{ label: string; value: string }> });
        }
      }
    }
  } catch { /* corrupt file — start fresh */ }
}

function saveQuestions(): void {
  try {
    const obj: Record<string, unknown> = {};
    for (const [id, q] of questionsById) obj[id] = q;
    writeFileSync(QUESTIONS_FILE, JSON.stringify(obj));
  } catch { /* best effort */ }
}

loadQuestions();
loadAnswers();

// ── Server-side answers: the authoritative resolved state ───────────────────
// The history ring buffer stores raw payloads; questions alone are not enough
// because a reload replays the unresolved question. After answering, the
// server rewrites the matching question entry in history with `answered` and
// `cancelled` merged in, so every replay (and every panel) sees the resolved
// state. The `question_answered` marker itself is broadcast live only — it
// never enters history, otherwise a reload would render it as an unknown-spec
// card next to the (now resolved) question.
function applyAnswerToHistory(id: string, answerLabel: string, isCancel: boolean): void {
  let touched = false;
  for (let i = history.length - 1; i >= 0; i--) {
    let spec: Record<string, unknown>;
    try { spec = JSON.parse(history[i]); } catch { continue; }
    if (spec && spec.type === 'question' && spec.id === id) {
      history[i] = JSON.stringify({
        ...spec,
        answered: answerLabel,
        cancelled: isCancel,
      });
      touched = true;
      // Only the newest matching entry needs the merge.
      break;
    }
  }
  if (!touched) {
    console.warn('[server] answered question id %s not found in history', id);
  }
}

function rememberQuestion(spec: Record<string, unknown>): void {
  const id = spec.id;
  if (typeof id !== 'string') return;
  if (spec.type !== 'question') return;
  const question = typeof spec.question === 'string' ? spec.question : '';
  const rawChoices = Array.isArray(spec.choices) ? spec.choices : [];
  const choices = rawChoices
    .map((c: unknown) => {
      if (typeof c === 'string') return { label: c, value: c };
      if (c && typeof c === 'object') {
        const o = c as Record<string, unknown>;
        const label = typeof o.label === 'string' ? o.label : '';
        const value = typeof o.value === 'string' ? o.value : label;
        return { label, value };
      }
      return null;
    })
    .filter((c): c is { label: string; value: string } => c !== null && c.label !== '');
  questionsById.set(id, { question, choices });
  // Bound memory: drop the oldest when over the cap.
  if (questionsById.size > ANSWERED_MAX) {
    const oldest = questionsById.keys().next().value;
    if (oldest !== undefined) questionsById.delete(oldest);
  }
  saveQuestions();
}

function deliverAnswer(id: string, answer: string): Promise<{ ok: boolean; detail?: string; error?: string }> {
  const q = questionsById.get(id);
  if (!q) {
    return Promise.resolve({ ok: false, error: `unknown question id: ${id}` });
  }
  if (answersById.has(id)) {
    return Promise.resolve({ ok: false, error: 'question already answered' });
  }
  // Resolve the chosen label for a friendlier message.
  const choice = q.choices.find(c => c.value === answer || c.label === answer);
  const answerLabel = choice ? choice.label : answer;
  const isCancel = answer === 'cancelled' || answer === 'cancel';

  // Build the delivered message: full context so a late answer still reads
  // clearly in the transcript. ONE line only — `squid-os input send` reads a
  // single line from stdin, so newlines would truncate the answer.
  const message = isCancel
    ? `Question cancelled — "${q.question}"`
    : `Question: ${q.question} — Answer: ${answerLabel}`;

  // Persist the resolved state FIRST: even if delivery below fails, the panel
  // must not keep offering an answer the server already has.
  answersById.set(id, { answer: answerLabel, cancelled: isCancel });
  if (answersById.size > ANSWERED_MAX) {
    // Drop oldest answers (Map preserves insertion order).
    const it = answersById.keys().next();
    if (!it.done) answersById.delete(it.value);
  }
  saveAnswers();

  // Rewrite the question entry in history so reloads and late-joining panels
  // replay the question already resolved — no stale buttons, no extra card.
  applyAnswerToHistory(id, answerLabel, isCancel);

  // Broadcast a resolved marker so every LIVE panel flips the question to
  // answered without a reload. Live-only: never pushed into history.
  sendToClients(JSON.stringify({
    type: 'question_answered',
    id,
    answer: answerLabel,
    cancelled: isCancel,
  }));

  // Deliver to the live Squid-OS TUI. Source "panel" so the TUI shows 👆.
  // The message text goes via stdin (the CLI reads it from there), not as an
  // argument — otherwise newlines/multiline break argument parsing.
  return new Promise(resolve => {
    const child = execFile('squid-os', ['input', 'send', '--source', 'panel', '--when', 'after-turn'],
      { timeout: 15000 }, (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, error: `squid-os input failed: ${stderr || err.message}` });
          return;
        }
        resolve({ ok: true, detail: stdout.trim() || 'delivered' });
      });
    if (child.stdin) {
      child.stdin.write(message);
      child.stdin.end();
    }
  });
}

function recordAndBroadcast(payload: string): void {
  // Remember question specs so /answer can label them later.
  try {
    const spec = JSON.parse(payload);
    if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
      rememberQuestion(spec as Record<string, unknown>);
    }
  } catch { /* non-JSON payloads pass through */ }
  history.push(payload);
  if (history.length > HISTORY_MAX) history.shift();
  sendToClients(payload);
}

function sendToClients(payload: string): void {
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
  ws.send(JSON.stringify({ replay: 'begin' }));
  for (const payload of history) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    // Backfill `answered` for questions already answered on a previous
    // server run (answers.json outlives the in-memory history buffer), so
    // replay sends the resolved question, not a stale unresolved one.
    let out = payload;
    try {
      const spec = JSON.parse(payload);
      if (spec && spec.type === 'question' && typeof spec.id === 'string' && !spec.answered) {
        const known = answersById.get(spec.id);
        if (known) {
          out = JSON.stringify({ ...spec, answered: known.answer, cancelled: known.cancelled });
        }
      }
    } catch { /* non-JSON payloads pass through */ }
    ws.send(out);
  }

  ws.send(JSON.stringify({ replay: 'end' }));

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

// Loopback-only: remote access goes through an SSH tunnel
// (ssh -L 9377:localhost:9377). No auth on these endpoints.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`[server] listening on http://localhost:${PORT} (ws + POST /spec + GET /file)`);
  console.log(`[server] media root: ${MEDIA_ROOTS[0]}`);
});