// Squid-OS Visual — WebSocket server + JSON POST endpoint.
//
// Listens on port 9377 by default (override with PORT). Any client may POST a
// JSON spec to /spec and it is
// broadcast to ALL connected WebSocket clients in real time. Clients may
// also send JSON messages over the socket, which are broadcast likewise.

import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT ?? 9377);

const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/spec') {
    let body = '';
    let settled = false;
    req.on('data', chunk => {
      body += chunk;
      // Guard against absurd payloads (1 MiB cap).
      if (body.length > 1_048_576 && !settled) {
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

const wss = new WebSocketServer({ server });

function clientCount(): number {
  let n = 0;
  wss.clients.forEach(c => {
    if (c.readyState === WebSocket.OPEN) n++;
  });
  return n;
}

function broadcast(payload: string): void {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

wss.on('connection', ws => {
  console.log('[server] client connected (%d total)', clientCount());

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
  console.log(`[server] listening on http://localhost:${PORT} (ws + POST /spec)`);
});