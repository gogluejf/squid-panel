// Timeline — renders a vertical list of events, each with a timestamp,
// label, and state indicator (colored dot on a vertical rail).
//
// Layout choice: vertical rail via a ::before line on .timeline-rail, with
// dots pinned per row. Simple and robust; no absolute-position math.
//
// State handling: `state` must be one of 'done' | 'active' | 'pending' |
// 'error'. An absent or invalid state falls back to 'pending' (dimmed) —
// the timeline's default. 'done' is green, 'active' is the accent color
// with a pulse, 'error' is red. See styles.css.
//
// Runtime guards, same pattern as Status.tsx / Flow.tsx: `events` must be
// an array; non-object entries are skipped with a note; events missing
// both time and label are skipped; a missing time renders no timestamp,
// a missing label falls back to "(untitled event)".

export type EventState = 'done' | 'active' | 'pending' | 'error';

export interface TimelineEvent {
  time: string;
  label: string;
  state?: EventState;
}

export interface TimelineProps {
  events: TimelineEvent[];
}

const VALID_STATES: EventState[] = ['done', 'active', 'pending', 'error'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Normalize a raw entry into renderable fields, or return null to skip it.
function normalizeEvent(raw: unknown): {
  time: string | null;
  label: string;
  state: EventState;
} | null {
  if (!isObject(raw)) return null;

  const time =
    typeof raw.time === 'string' && raw.time.trim() !== '' ? raw.time : null;
  const label =
    typeof raw.label === 'string' && raw.label.trim() !== ''
      ? raw.label
      : null;

  // Skip only when there is nothing meaningful to show.
  if (time === null && label === null) return null;

  const state = VALID_STATES.includes(raw.state as EventState)
    ? (raw.state as EventState)
    : 'pending';

  return { time, label: label ?? '(untitled event)', state };
}

import { linkify } from './linkify';

export function Timeline({ events }: TimelineProps) {
  if (!Array.isArray(events)) {
    return (
      <section className="timeline">
        <p className="timeline-invalid">
          invalid spec: `events` must be an array
        </p>
      </section>
    );
  }

  const rendered: {
    key: number;
    time: string | null;
    label: string;
    state: EventState;
  }[] = [];
  const notes: string[] = [];

  events.forEach((raw, i) => {
    const event = normalizeEvent(raw);
    if (event === null) {
      notes.push(`event ${i} is not a valid object — skipped`);
      return;
    }
    rendered.push({ key: i, ...event });
  });

  return (
    <section className="timeline">
      {notes.map((note, i) => (
        <p key={`note-${i}`} className="timeline-invalid">
          invalid spec: {note}
        </p>
      ))}
      {rendered.length === 0 && notes.length === 0 && (
        <p className="timeline-invalid">no events to display</p>
      )}
      <ol className="timeline-rail">
        {rendered.map(({ key, time, label, state }) => (
          <li key={key} className="timeline-event" data-state={state}>
            <span className="timeline-dot" aria-hidden="true" />
            {time !== null && <span className="timeline-time">{time}</span>}
            <span className="timeline-label">{linkify(label)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}