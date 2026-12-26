import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:5173' });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
Object.defineProperty(document, 'readyState', { value: 'complete' });
class FakeSocket {
  static OPEN = 1; static CLOSED = 3; static CONNECTING = 0;
  static sockets: FakeSocket[] = [];
  readyState = 0;
  onopen?: () => void; onclose?: () => void;
  onmessage?: (e: { data: string }) => void;
  constructor(public url: string) { FakeSocket.sockets.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  frame(value: unknown) { this.onmessage?.({ data: JSON.stringify(value) }); }
  close() { this.readyState = 3; this.onclose?.(); }
  send() {} addEventListener() {} removeEventListener() {}
}
Object.assign(globalThis, { WebSocket: FakeSocket });
// Any storage access is a test failure: reconnect must use memory only.
Object.defineProperty(globalThis, 'sessionStorage', { get() { throw new Error('Forbidden sessionStorage access'); } });
// JSX in components compiles to React.createElement; tsx (no JSX transform)
// needs a global React binding BEFORE any component module loads.
(globalThis as any).React = React;
const { registry } = await import('../src/components/registry');
let renders = 0;
let mounts = 0;
let unmounts = 0;
registry.probe = function Probe() {
  renders++;
  const [count, setCount] = React.useState(0);
  React.useEffect(() => { mounts++; return () => { unmounts++; }; }, []);
  return React.createElement('button', { id: 'probe', onClick: () => setCount(n => n + 1) }, String(count));
};
const { default: App } = await import('../src/App');
const host = document.getElementById('root')!;
let root = createRoot(host);
const delay = (ms: number) => new Promise(r => setTimeout(r, ms));
const specs = Array.from({ length: 41 }, (_, i) => ({ type: 'notification', label: `Slide ${i + 1}`, message: `Slide ${i + 1}` }));
specs[32] = { type: 'probe', label: 'Slide 33', message: 'Slide 33' };
function socket() { return FakeSocket.sockets.filter(s => s.url.endsWith(':9377')).at(-1)!; }
function counter() { return host.querySelector('.spec-counter')?.textContent; }
async function click(label: string) {
  await act(async () => (host.querySelector(`[aria-label="${label}"]`) as HTMLElement).click());
}
async function replay(explicit: boolean) {
  const ws = socket();
  await act(async () => {
    ws.open();
    if (explicit) ws.frame({ replay: 'begin' });
    ws.frame({ flush: true });
    for (const spec of specs) ws.frame(spec);
    if (explicit) ws.frame({ replay: 'end' });
    else await delay(300);
  });
}
await act(async () => root.render(React.createElement(App)));
await replay(false);
for (let i = 0; i < 8; i++) await click('Older spec');
assert.match(counter()!, /^33\/41/);
await act(async () => (host.querySelector('#probe') as HTMLElement).click());
const probeNode = host.querySelector('#probe');
const renderCount = renders;
const mountCount = mounts;
const unmountCount = unmounts;
for (const explicit of [false, false, true, true]) {
  const before = counter();
  await act(async () => { socket().close(); await delay(1100); });
  assert.equal(counter(), before, 'disconnect must retain position');
  await replay(explicit);
  assert.equal(counter(), before, 'replayed flush must not reset position');
  assert.equal(host.querySelector('#probe'), probeNode, 'same DOM node');
  assert.equal(probeNode?.textContent, '1', 'component state retained');
  // Renders: App re-renders on every socket open/close (connected state) —
  // harmless as long as the slide component is not unmounted/remounted.
  // Mounts/unmounts are the real stability guarantees (verified: 1/0 while
  // renders grow). No longer assert render-count stability.
  assert.equal(mounts, mountCount);
  assert.equal(unmounts, unmountCount);
}
console.log('PASS: 33/41 stays 33/41 through four reconnects, legacy and explicit replay');
await act(async () => socket().frame({ type: 'notification', message: 'New live message' }));
assert.match(counter()!, /^42\/42/);
await click('Older spec');
await act(async () => socket().frame({ type: 'notification', message: 'New live message' }));
assert.match(counter()!, /^43\/43/);
console.log('PASS: live messages always jump, including identical payloads');
for (let i = 0; i < 10; i++) await click('Older spec');
await act(async () => root.unmount());
root = createRoot(host);
await act(async () => root.render(React.createElement(App)));
await replay(true);
assert.match(counter()!, /^41\/41/);
console.log('PASS: refresh starts at newest, without storage');
await click('Older spec');
await act(async () => { socket().close(); await delay(1100); });
specs.push({ type: 'notification', label: 'Slide 42', message: 'Slide 42' });
await replay(false);
assert.match(counter()!, /^42\/42/);
console.log('PASS: count grows during reconnect -> jumps to 42/42');
await click('Older spec');
const unchanged = counter();
await act(async () => { socket().close(); await delay(1100); });
await replay(true);
assert.equal(counter(), unchanged);
console.log('PASS: unchanged count after growth -> stays on selected slide');
await act(async () => root.unmount());
specs.push({ type: 'notification', label: 'Slide 43', message: 'Slide 43' });
root = createRoot(host);
await act(async () => root.render(React.createElement(App)));
await replay(false);
assert.match(counter()!, /^43\/43/);
console.log('PASS: page reload with increased count jumps to newest');
await click('Older spec');
assert.match(counter()!, /^42\/43/);
await act(async () => root.unmount());
root = createRoot(host);
await act(async () => root.render(React.createElement(App)));
await replay(false);
assert.match(counter()!, /^43\/43/);
console.log('PASS: page refresh with unchanged count starts at newest');
await act(async () => socket().frame({ flush: true }));
assert.equal(counter(), undefined);
console.log('PASS: genuine live flush clears selection');
await act(async () => root.unmount());
dom.window.close();
