// Regression: a /file request whose filename contains non-ASCII characters
// (e.g. "Colonel Carrot’s Grand Circus Rally.png") used to throw
// ERR_INVALID_CHAR inside writeHead and crash the whole spec server.
// systemd then restarted it with an EMPTY history ring buffer, so every
// panel reconnect replayed nothing — images/specs vanished after the fact
// ("the image doesn't stick", "looks like a flush happened").
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const { contentDisposition } = await import('../server/server-helpers');

// Header must be pure ASCII (Node rejects raw non-ASCII in header values).
const cases: string[] = [
  'Colonel Carrot’s Grand Circus Rally.png', // U+2019 right single quote
  'naïve café résumé.png',
  '日本語ファイル.png',
  'a"b\\c.png',
];
for (const name of cases) {
  const header = contentDisposition(name);
  assert.ok(/^[ -~]+$/.test(header), `header must be ASCII-only for ${name}: ${header}`);
  assert.match(header, /^attachment; filename="[^"]*"; filename\*=UTF-8''/, name);
  // Explicit inline opt-in (media elements) keeps the old behaviour.
  assert.match(contentDisposition(name, 'inline'), /^inline; filename="[^"]*"; filename\*=UTF-8''/, name);
}
// RFC 5987: the extended form must carry the exact original name.
const h = contentDisposition('Colonel Carrot’s Grand Circus Rally.png');
assert.equal(
  decodeURIComponent(h.split("filename*=UTF-8''")[1]),
  'Colonel Carrot’s Grand Circus Rally.png',
);

// The actual failure mode: writeHead with the built header must not throw.
const srv = createServer((req, res) => {
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Disposition': contentDisposition('Colonel Carrot’s Grand Circus Rally.png'),
  });
  res.end('ok');
});
await new Promise<void>(resolve => srv.listen(0, resolve));
const port = (srv.address() as AddressInfo).port;
const body = await fetch(`http://127.0.0.1:${port}/`).then(r => r.text());
assert.equal(body, 'ok');
srv.close();
console.log('PASS: non-ASCII filenames no longer crash writeHead (no more phantom flushes)');
