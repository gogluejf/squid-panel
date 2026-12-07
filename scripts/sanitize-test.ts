// Ad-hoc test: verify the DOM-based sanitizer neutralizes the review's
// bypass vectors. Run with: npx tsx scripts/sanitize-test.ts
import { JSDOM } from 'jsdom';

// Inject DOMParser/XMLSerializer globals so sanitize.ts (browser code) runs
// unchanged in Node via jsdom's implementations.
const { window } = new JSDOM('');
(globalThis as Record<string, unknown>).DOMParser = window.DOMParser;
(globalThis as Record<string, unknown>).XMLSerializer = window.XMLSerializer;

const { sanitizeHtml } = await import('../src/components/sanitize');

function check(name: string, input: string, expect: (out: string) => boolean): void {
  const out = sanitizeHtml(input);
  const ok = expect(out);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) console.log(`      in : ${input}\n      out: ${out}`);
  if (!ok) process.exitCode = 1;
}

check(
  'slash-separated onerror is stripped',
  '<img/src=x/onerror=alert(1)>',
  (out) => !/onerror/i.test(out),
);
check(
  'entity-encoded javascript: URL is stripped',
  '<a href="&#106;avascript:alert(1)">x</a>',
  (out) => !/href/i.test(out),
);
check(
  'script element removed',
  '<p>hi</p><script>alert(1)</script>',
  (out) => !/script/i.test(out) && out.includes('hi'),
);
check(
  'iframe/object/embed removed',
  '<iframe src="http://x"></iframe><object data="x"></object><embed src="x">',
  (out) => !/iframe|object|embed/i.test(out),
);
check(
  'onclick attribute removed',
  '<button onclick="alert(1)">go</button>',
  (out) => !/onclick/i.test(out),
);
check(
  'data: URL stripped from src',
  '<img src="data:text/html,<script>alert(1)</script>">',
  (out) => !/data:/i.test(out),
);
check(
  'http/https/relative/mailto URLs kept',
  '<a href="https://example.com">a</a><a href="/rel">b</a><a href="mailto:x@y.z">c</a><img src="http://x/y.png">',
  (out) =>
    out.includes('https://example.com') &&
    out.includes('/rel') &&
    out.includes('mailto:') &&
    out.includes('http://x/y.png'),
);
check(
  'benign markdown-ish content survives',
  '<h1>Title</h1><p>Use <code>npm install</code> then run the app.</p>',
  (out) => out.includes('<h1>Title</h1>') && out.includes('npm install'),
);
check(
  'SVG passes through (Status.tsx use case)',
  '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M0 0h16v16H0z" fill="red"/></svg>',
  (out) => out.includes('<svg') && out.includes('<path'),
);