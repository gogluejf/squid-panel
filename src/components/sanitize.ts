// Shared best-effort HTML sanitizer for any string we inject via
// dangerouslySetInnerHTML (markdown output, Status SVG icons, ...).
//
// Strategy: parse with DOMParser instead of regex. The HTML parser
// normalizes attribute syntax (e.g. `<img/src=x/onerror=...>` — slashes are
// valid attribute separators) and decodes character references (so
// `&#106;avascript:` becomes `javascript:`), which closes the two known
// regex-sanitizer bypasses. We then walk the DOM: drop dangerous elements,
// strip ALL on* event attributes, and remove javascript:/data: URLs from
// href/src attributes. Serialization re-normalizes the result.
//
// This is NOT a hardened sandbox (it is best-effort and allows e.g. http(s)
// links, which can carry trackers), but it neutralizes script execution via
// the common vectors. Note: because URLs are matched after entity decoding,
// the literal string "javascript:" can still be matched inside prose/code
// samples that a sanitizer sees as attribute values — inherent to any
// sanitizer; the DOM approach keeps false positives to attribute values
// only (no more blind global text replacement).

const DANGEROUS_ELEMENTS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
]);

// URL schemes we refuse in href/src. Everything else (http:, https:,
// mailto:, relative URLs, fragment links) is allowed.
const BLOCKED_URL_SCHEME = /^(?:javascript|data|vbscript):/i;
// Defense-in-depth: some parsers (e.g. linkedom, older engines) treat the
// "/" in `<img/src=x/onerror=alert(1)>` as part of the attribute value,
// yielding src="x/onerror=alert(1)". Real browsers split the attributes, so
// the on* strip above removes the handler; this extra check neutralizes the
// variant where the handler ends up glued into a URL value instead.
const EVENT_URL_FRAGMENT = /on\w+\s*=/i;

function isBlockedUrl(value: string): boolean {
  // Strip control characters/whitespace the browser ignores inside URLs.
  const compact = value.replace(/[\u0000-\u0020]+/g, '');
  return BLOCKED_URL_SCHEME.test(compact) || EVENT_URL_FRAGMENT.test(compact);
}

function sanitizeNode(root: ParentNode): void {
  // Iterate over a static snapshot: we mutate while walking.
  const elements = Array.from(root.querySelectorAll('*'));
  for (const el of elements) {
    if (DANGEROUS_ELEMENTS.has(el.tagName.toLowerCase())) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'href' || name === 'src' || name === 'xlink:href') {
        // attr.value is the parser-decoded value (entities resolved).
        if (isBlockedUrl(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }
}

export function sanitizeHtml(markup: string): string {
  const doc = new DOMParser().parseFromString(markup, 'text/html');
  sanitizeNode(doc);
  return new XMLSerializer().serializeToString(doc.body);
}