// TextComposer — the typed-message box, opened by the keyboard FAB.
//
// Full-width bar above the nav, stacked BELOW the upload strip: the
// upload strip renders after it in DOM order and has the higher z-index,
// so when both are open the drop zone + chips sit on top and the composer
// stays visible underneath (100% of the panel width like the upload bar).
//
// Send waits for in-flight uploads (same 5 s bounded poll as the voice
// path), then POSTs { text, attachments: [...ids] } to the gateway's
// /message — the same delivery tail as voice: gateway resolves ONLY the
// listed upload ids and appends `; Attachments: @file:…` for them. Only a
// confirmed delivery closes both the composer and the upload strip, and
// only then are the ids consumed (a failed send keeps the draft, the strip
// and the ids). A manual close (✕) discards the draft WITHOUT touching the
// upload strip.

import { useEffect, useRef, useState } from 'react';
import { serializeRegion, type ImageRegion } from './regionGeometry';

const MESSAGE_URL = `${window.location.protocol}//${window.location.hostname}:8820/message`;

interface TextComposerProps {
  /** True when the upload strip is currently open (to know whether a
   *  successful send should close it too). */
  attachOpen: boolean;
  /** Open the upload strip (so pasted files get a home). */
  onOpenAttach: () => void;
  /** Route pasted clipboard files to the upload strip. */
  onPasteFiles: (files: File[]) => void;
  /** Close the upload strip (UploadStrip unmounts; its chips are gone). */
  onCloseAttach: () => void;
  /** Shared with App: ids of in-flight uploads. Send waits on this. */
  pendingRef: React.RefObject<Set<string>>;
  /** Shared with App: server ids of completed uploads for this message. */
  uploadedIdsRef: React.RefObject<Set<string>>;
  /** Regions drawn on the current image, by spec id — App passes the
   *  region for the spec currently on screen (or null). */
  currentRegion?: ImageRegion | null;
  /** Clear the current spec's region after a confirmed send. */
  onRegionConsumed?: () => void;
  onClose: () => void;
}

export function TextComposer({
  attachOpen, onOpenAttach, onPasteFiles, onCloseAttach, pendingRef, uploadedIdsRef,
  currentRegion, onRegionConsumed, onClose,
}: TextComposerProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const closingRef = useRef(false);
  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    onClose();
  };

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  function waitForUploads(done: () => void) {
    const deadline = Date.now() + 5000;
    const tick = () => {
      if (pendingRef.current?.size === 0 || Date.now() > deadline) {
        done();
        return;
      }
      setTimeout(tick, 150);
    };
    tick();
  }

  function send() {
    if (sending || closingRef.current) return;
    const draft = text.trim();
    if (!draft) {
      textareaRef.current?.focus();
      return;
    }
    setSending(true);
    setError(null);
    // Wait for in-flight uploads FIRST, then snapshot the ids (an upload
    // finishing during the wait must still be included). A retry after a
    // failure re-snapshots fresh. attachOpen is captured in the closure
    // here, before any async gap, so a send that races a strip toggle
    // still closes whatever was open when the user pressed send.
    const wasAttachOpen = attachOpen;
    // Current frame ONLY — other frames' regions are never delivered.
    // Strokes only: the skill rasterizes/traces outlines itself.
    const region = currentRegion ?? null;
    waitForUploads(() => {
      const attachments = [...(uploadedIdsRef.current ?? [])];
      fetch(MESSAGE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: draft,
          attachments,
          ...(region ? { region: serializeRegion(region) } : {}),
        }),
      })
        .then(async res => {
          let body: { ok?: boolean; error?: string } = {};
          try { body = await res.json(); } catch { /* keep default */ }
          if (!res.ok || body.ok === false) {
            throw new Error(body.error || `HTTP ${res.status}`);
          }
        })
        .then(() => {
          // Confirmed delivery only: consume the ids (the gateway moved
          // them to consumed/) and close BOTH boxes.
          uploadedIdsRef.current?.clear();
          onRegionConsumed?.();
          if (wasAttachOpen) onCloseAttach();
          close();
        })
        .catch(err => {
          // Failed: keep the draft, the strip and the ids so the user can
          // retry or discard deliberately. No auto-close.
          setSending(false);
          setError(err instanceof Error ? err.message : String(err));
        });
    });
  }

  return (
    <div className="text-composer" role="dialog" aria-label="Type a message">
      <textarea
        ref={textareaRef}
        className="text-composer-input"
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          // Enter = line feed only. A plain textarea does this natively;
          // do NOT hijack Enter into a send.
          if (e.key === 'Enter') return;
          if (e.key === 'Escape') close();
        }}
        onPaste={e => {
          // Paste an image/file (Android Chromium clipboard) → upload bar.
          // Text-only pastes fall through to the textarea untouched.
          const files = Array.from(e.clipboardData?.files ?? [])
            .filter(f => f.size > 0);
          if (files.length) {
            e.preventDefault();
            onOpenAttach();
            // The strip mounts async (setAttachOpen) — registerPaste
            // fires on its first render. Defer one tick so the handler
            // is registered before we hand it the files.
            setTimeout(() => onPasteFiles(files), 0);
          }
        }}
        placeholder="Type a message…"
        rows={3}
        aria-label="Message"
      />
      {error && <p className="text-composer-error" role="alert">{error}</p>}
      <div className="text-composer-actions">
        <button
          type="button"
          className="text-composer-close"
          aria-label="Close message box"
          title="Close"
          onClick={close}
        >
          ✕
        </button>
        <button
          type="button"
          className="text-composer-send"
          aria-label="Send message"
          title="Send"
          disabled={sending || !text.trim()}
          onClick={send}
        >
          {sending ? (
            <span className="text-composer-sending" aria-hidden="true">…</span>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}
