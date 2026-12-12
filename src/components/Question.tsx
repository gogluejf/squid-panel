// Question — an interactive question rendered as a normal centered component.
//
// The spec carries a question and a list of choices. Each choice has an icon
// (emoji) and a label. The user taps one (or "Cancel") and the panel POSTs
// { id, answer } to the spec server's /answer endpoint, which labels the
// answer with the full question context and delivers it to the live Squid-OS
// TUI via `squid-os input send --source panel`.
//
// The server broadcasts a `question_answered` marker so every panel flips the
// question to its resolved state (buttons disabled, answer shown).

import { useState } from 'react';

export interface QuestionChoice {
  /** Emoji or short icon shown on the button. */
  icon?: string;
  /** Text shown on the button (and sent as the answer when no value given). */
  label: string;
  /** Optional distinct value sent as the answer (defaults to label). */
  value?: string;
}

export interface QuestionProps {
  /** Stable id assigned by the server. */
  id?: string;
  /** The question text. */
  question: string;
  /** List of choices. */
  choices: Array<QuestionChoice | string>;
  /** Optional label shown in the nav counter. */
  label?: string;
  /** Set by the server's question_answered marker (cross-panel sync). */
  answered?: string;
  cancelled?: boolean;
}

interface NormalizedChoice {
  icon: string;
  label: string;
  value: string;
}

function normalizeChoices(raw: unknown): NormalizedChoice[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c: unknown): NormalizedChoice | null => {
      if (typeof c === 'string') {
        return { icon: '•', label: c, value: c };
      }
      if (c && typeof c === 'object') {
        const o = c as Record<string, unknown>;
        const label = typeof o.label === 'string' ? o.label : '';
        if (!label) return null;
        return {
          icon: typeof o.icon === 'string' && o.icon ? o.icon : '•',
          label,
          value: typeof o.value === 'string' && o.value ? o.value : label,
        };
      }
      return null;
    })
    .filter((c): c is NormalizedChoice => c !== null);
}

export function Question({ id, question, choices, label, answered: answeredProp, cancelled: cancelledProp }: QuestionProps) {
  const [localAnswered, setLocalAnswered] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalized = normalizeChoices(choices);

  // Cross-panel sync wins over local state (the server marker is authoritative).
  const answered = localAnswered ?? (answeredProp ?? null);
  const isCancelled = answered !== null && (answered === 'cancelled' || answered === 'cancel' || cancelledProp === true);

  const validQuestion = typeof question === 'string' && question.trim().length > 0;
  if (!validQuestion || normalized.length === 0) {
    return (
      <section className="question question-invalid">
        <p className="question-note">
          invalid spec: `question` (string) and `choices` (non-empty array) are required
        </p>
      </section>
    );
  }

  async function submit(answer: string) {
    if (!id || pending || answered !== null) return;
    setPending(true);
    setError(null);
    try {
      // /answer lives on the spec server (:9377), not the Vite dev server
      // (:5173) that hosts this panel — same rewrite as the Media component.
      const specOrigin = `${window.location.protocol}//${window.location.hostname}:9377`;
      const url = `${specOrigin}/answer`;
      console.log('panel: question answer POST', url, { id, answer });
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, answer }),
      });
      console.log('panel: question answer response', resp.status);
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setPending(false);
        setError(data.error || `server error (${resp.status})`);
        return;
      }
      setLocalAnswered(answer);
    } catch (e) {
      console.warn('panel: question answer failed', e);
      setPending(false);
      setError(e instanceof Error ? e.message : 'network error');
    }
  }

  const isResolved = answered !== null;
  const answeredChoice = isResolved
    ? normalized.find(c => c.value === answered || c.label === answered)
    : null;

  return (
    <section className="question">
      <p className="question-text">{question}</p>

      {isResolved ? (
        <p className={`question-resolved${isCancelled ? ' cancelled' : ''}`}>
          {isCancelled
            ? 'Cancelled'
            : `Answered: ${answeredChoice ? `${answeredChoice.icon} ${answeredChoice.label}` : answered}`}
        </p>
      ) : (
        <>
          <div className="question-choices">
            {normalized.map((c, i) => (
              <button
                key={i}
                type="button"
                className="question-choice"
                disabled={pending}
                onClick={() => submit(c.value)}
              >
                <span className="question-choice-icon">{c.icon}</span>
                <span className="question-choice-label">{c.label}</span>
              </button>
            ))}
            <button
              type="button"
              className="question-choice question-cancel"
              disabled={pending}
              onClick={() => submit('cancelled')}
            >
              <span className="question-choice-icon">✕</span>
              <span className="question-choice-label">Cancel</span>
            </button>
          </div>
          {error && <p className="question-error">{error}</p>}
        </>
      )}
    </section>
  );
}