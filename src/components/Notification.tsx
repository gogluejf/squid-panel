// Notification — toast-style message that fades in, waits `ttl` seconds,
// then fades out and removes itself.
//
// Design decisions (documented per task 2.9):
// - Positioning: fixed overlay in the top-right corner. The component lives
//   inside the visual zone in the React tree, but CSS takes it out of flow so
//   it never pushes other content around — a toast floats above the pane.
// - ttl <= 0: treated as "pinned" — the toast never auto-dismisses. A zero or
//   negative ttl reads as "stay until replaced", which is safer than
//   instantly disappearing or flashing for a negative duration.
// - Non-finite / non-numeric ttl: falls back to the default (5s) rather than
//   rendering a broken toast.
// - Re-render behavior: only the latest spec is rendered by App, so each new
//   notification spec replaces the old one — exactly one toast at a time.
//   A changed `message` also restarts the lifecycle (fade-in replays, timer
//   resets) via the effect below plus a `key` on the toast element.
// - Fade out: on expiry the toast switches to a fade-out animation; it is
//   unmounted on `animationend` (with a local `gone` flag), so the exit
//   animation always completes.
// - Guards: missing or non-string (empty) `message` renders a graceful note.
//   Unknown `type` values fall back to `info`.

import { useEffect, useState } from 'react';

export interface NotificationProps {
  message: string;
  label?: string;
  ttl?: number; // seconds, default 5
  type?: 'info' | 'success' | 'error';
}

const VALID_TYPES: ReadonlyArray<string> = ['info', 'success', 'error'];
const DEFAULT_TTL = 5;

export function Notification({ message, label, ttl = DEFAULT_TTL, type = 'info' }: NotificationProps) {
  const validMessage = typeof message === 'string' && message.trim().length > 0;
  const effectiveTtl = typeof ttl === 'number' && Number.isFinite(ttl) ? ttl : DEFAULT_TTL;
  const effectiveType = VALID_TYPES.includes(type) ? type : 'info';

  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    // A new message (or replacement spec) restarts the whole lifecycle.
    setLeaving(false);
    setGone(false);
    if (!validMessage) return;
    if (effectiveTtl <= 0) return; // pinned: no auto-dismiss
    const timer = window.setTimeout(() => setLeaving(true), effectiveTtl * 1000);
    return () => window.clearTimeout(timer); // no leak on unmount / message change
  }, [message, effectiveTtl, validMessage]);

  if (!validMessage) {
    return (
      <section className="notification notification-invalid">
        <p className="notification-note">
          invalid spec: `message` must be a non-empty string
        </p>
      </section>
    );
  }

  if (gone) return null;

  return (
    <section className="notification" aria-live="polite" data-type={effectiveType}
      data-leaving={leaving ? 'true' : 'false'}
      onAnimationEnd={() => { if (leaving) setGone(true); }}>
      {typeof label === 'string' && label.trim() !== '' && (
        <h3 className="notification-label">{label}</h3>
      )}
      <p className="notification-message">{message}</p>
    </section>
  );
}