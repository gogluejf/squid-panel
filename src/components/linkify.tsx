// linkify — render plain text with http(s) URLs as real clickable links.
// Used by Notification, Status, and Timeline so a pushed URL becomes tappable
// (the panel lives on the phone far more than the terminal).
//
// Implementation choice: match URLs with a regex, escape the surrounding text,
// and emit <a target="_blank" rel="noopener noreferrer"> for each match. No
// HTML sanitization is needed — the non-URL parts are inserted as React text
// children, and only the matched URL string lands in href (http/https only).

const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/g;

// Trailing punctuation that is almost never part of the URL ("see docs.",
// "link (here)"). Strip it from the match; keep one closing bracket if the
// URL itself has unbalanced openers like wikipedia paths.
function trimTail(url: string): { url: string; tail: string } {
  let tail = '';
  while (/[.,;:!?]$/.test(url)) {
    tail = url[url.length - 1] + tail;
    url = url.slice(0, -1);
  }
  // If there are more ")" than "(", some closing parens were trimmed wrong —
  // give them back. Simple heuristic, good enough for chat-style text.
  while (url.includes(')') && countChar(url, ')') > countChar(url, '(')) {
    url = url.slice(0, -1);
    tail = ')' + tail;
  }
  return { url, tail };
}

function countChar(s: string, c: string): number {
  return s.split('').filter((ch) => ch === c).length;
}

export function linkify(text: string): React.ReactNode[] {
  if (typeof text !== 'string' || !text) return [];
  const out: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(URL_RE)) {
    const idx = match.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    const { url, tail } = trimTail(match[0]);
    out.push(
      <a
        key={key++}
        className="inline-link"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {url}
      </a>,
    );
    if (tail) out.push(tail);
    last = idx + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}