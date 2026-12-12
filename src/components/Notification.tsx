// Notification — a message rendered as a normal centered component in the
// visual zone (like the rest). It stays visible until replaced by a newer
// spec — no auto-dismiss, no TTL. The user flips history with ◀ ▶, so a
// notification that vanishes on its own would be lost.
//
// - Guards: missing or non-string (empty) `message` renders a graceful note.
//   Unknown `type` values fall back to `info`.
// - `ttl` is accepted but ignored (kept for backward compatibility with old
//   specs); the notification never auto-dismisses.

import { linkify } from './linkify';

export interface NotificationProps {
  message: string;
  label?: string;
  ttl?: number; // ignored — notifications stay until replaced
  type?: 'info' | 'success' | 'error';
}

const VALID_TYPES: ReadonlyArray<string> = ['info', 'success', 'error'];

export function Notification({ message, label, type = 'info' }: NotificationProps) {
  const validMessage = typeof message === 'string' && message.trim().length > 0;
  const effectiveType = VALID_TYPES.includes(type) ? type : 'info';

  if (!validMessage) {
    return (
      <section className="notification notification-invalid">
        <p className="notification-note">
          invalid spec: `message` must be a non-empty string
        </p>
      </section>
    );
  }

  return (
    <section className="notification" aria-live="polite" data-type={effectiveType}>
      {typeof label === 'string' && label.trim() !== '' && (
        <h3 className="notification-label">{label}</h3>
      )}
      <p className="notification-message">{linkify(message)}</p>
    </section>
  );
}