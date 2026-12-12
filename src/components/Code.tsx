// Code — displays code or markdown.
// format='code' (default): syntax highlighting via shiki (lazy-loaded,
// single dark theme). Unknown/absent language → plain <pre class="code-plain">
// (no shiki call). During re-highlight the previous HTML is kept until the
// new one resolves (no flash).
// format='markdown': HTML via marked, then sanitized (script elements, on*
// handlers, javascript:/data: URLs — see sanitize.ts) before
// dangerouslySetInnerHTML.
// Empty/invalid content renders a graceful note. See styles.css.

import { useEffect, useMemo, useState } from 'react';
import type { BundledLanguage, Highlighter } from 'shiki';
import { marked } from 'marked';
import { sanitizeHtml } from './sanitize';

export interface CodeProps {
  content: string;
  language?: string;
  format?: 'code' | 'markdown';
}

const THEME = 'vitesse-dark';

// Singleton highlighter: shiki is heavy, so it is imported lazily (dynamic
// import keeps it out of the initial chunk) and created once. Themes are
// created up-front; grammars load on demand per language.
let highlighterPromise: Promise<Highlighter> | null = null;

function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = import('shiki').then(({ createHighlighter }) =>
      createHighlighter({ langs: [], themes: [THEME] }),
    );
  }
  return highlighterPromise;
}

function renderMarkdown(content: string): string {
  // marked does NOT sanitize — strip injection vectors before injecting.
  const raw = marked.parse(content, { async: false }) as string;
  return sanitizeHtml(raw);
}

function MarkdownBody({ content }: { content: string }) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  return (
    <section className="code">
      <div
        className="markdown-body"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </section>
  );
}

function CodeBody({ content, language }: { content: string; language?: string }) {
  // Highlighted HTML once shiki is ready; null means "render plain <pre>".
  // On content/language change we KEEP the previous highlight until the new
  // one resolves (no flash back to plain <pre> mid-re-highlight).
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (language) {
        try {
          const highlighter = await getHighlighter();
          await highlighter.loadLanguage(language as BundledLanguage);
          if (cancelled) return;
          const out = highlighter.codeToHtml(content, { lang: language, theme: THEME });
          setHtml(out);
        } catch (err) {
          // No grammar for this language (or highlighting failed) — plain <pre>.
          console.warn('panel: shiki highlight failed', language, err);
          if (!cancelled) setHtml(null);
        }
      } else {
        // No language requested: plain <pre>, no shiki call. Clear any
        // highlight left over from a previous language — synchronously so
        // there is never a frame showing stale highlighted code.
        setHtml(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [content, language]);

  if (html !== null) {
    return (
      <section className="code">
        <div
          className="code-highlight"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </section>
    );
  }

  return (
    <section className="code">
      <pre className="code-plain">
        <code>{content}</code>
      </pre>
    </section>
  );
}

export function Code({ content, language, format }: CodeProps) {
  if (typeof content !== 'string') {
    return (
      <section className="code">
        <p className="code-invalid">invalid spec: `content` must be a string</p>
      </section>
    );
  }

  if (content.trim() === '') {
    return (
      <section className="code">
        <p className="code-empty">empty content</p>
      </section>
    );
  }

  if (format === 'markdown') {
    return <MarkdownBody content={content} />;
  }

  return (
    <CodeBody
      content={content}
      language={typeof language === 'string' ? language : undefined}
    />
  );
}