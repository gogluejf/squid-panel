import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { patchReconnect } from './vite-reconnect';
const client = readFileSync('node_modules/vite/dist/client/client.mjs', 'utf8');
const patched = patchReconnect(client);
assert.notEqual(patched, client);
const close = patched.slice(patched.indexOf('setupWebSocket'), patched.indexOf('function cleanUrl'));
assert.ok(close.includes('socket = setupWebSocket('), 'recorder socket');
assert.ok(!close.includes('location.reload()'), 'no reload on recovery');
assert.ok(client.includes('location.reload()'), 'source differs from target');
// Full-reload message path untouched.
assert.ok(patched.includes('const pageReload = debounceReload(50);'));
assert.ok(patched.includes('pageReload()'), 'update-driven reloads intact');
// Wrong version fails loudly instead of silently doing nothing.
assert.throws(() => patchReconnect('const x = 1;'), /unsupported Vite client/);
console.log('PASS: HMR reconnect patches recovery branch only; full-reload paths intact');
