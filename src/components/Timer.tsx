// Timer — countdown or elapsed time display with a CSS-only progress bar.
//
// Design decisions (documented per task 2.7):
// - Formatting: < 1 hour → MM:SS; >= 1 hour → HH:MM:SS.
// - Negative handling: countdown clamps at 0 (shows 00:00 forever after the
//   deadline passes — a clamped clock is friendlier than a scrolling -1, -2).
// - Progress indicator: linear CSS bar. Countdown: remaining/total ratio,
//   shrinking as time runs out. Elapsed: indeterminate (no meaningful total
//   exists), shown as an animated pulsing sweep. No canvas, pure CSS.
// - Guards: `seconds` must be a finite number; `mode` must be
//   'countdown' | 'elapsed'. Invalid input renders a graceful note instead
//   of throwing (same pattern as Status/Chart/Media).
// - No interval leaks: the single useEffect creates the interval and its
//   cleanup clears it on unmount and whenever mode/seconds change.

import { useEffect, useState } from 'react';

export interface TimerProps {
  seconds: number;
  mode: 'countdown' | 'elapsed';
  label?: string;
}

function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`;
}

export function Timer({ seconds, mode, label }: TimerProps) {
  const validMode = mode === 'countdown' || mode === 'elapsed';
  const validSeconds = typeof seconds === 'number' && Number.isFinite(seconds);
  const [current, setCurrent] = useState<number>(seconds);

  useEffect(() => {
    if (!validMode || !validSeconds) return;
    // Reset to the incoming spec value whenever mode/seconds change.
    setCurrent(seconds);
    const id = setInterval(() => {
      setCurrent((c) =>
        mode === 'countdown' ? Math.max(0, c - 1) : c + 1
      );
    }, 1000);
    return () => clearInterval(id);
  }, [mode, seconds, validMode, validSeconds]);

  if (!validSeconds) {
    return (
      <section className="timer">
        <p className="timer-invalid">
          invalid spec: `seconds` must be a finite number
        </p>
      </section>
    );
  }
  if (!validMode) {
    return (
      <section className="timer">
        <p className="timer-invalid">
          invalid spec: `mode` must be 'countdown' or 'elapsed' (got: {String(mode)})
        </p>
      </section>
    );
  }

  // Countdown progress: remaining/total (0 when seconds <= 0 — bar hidden).
  // Elapsed progress: indeterminate — animated sweep, no total to measure.
  let progressStyle: React.CSSProperties | undefined;
  let progressClass = 'timer-bar';
  if (mode === 'countdown' && seconds > 0) {
    const fraction = Math.min(1, Math.max(0, current / seconds));
    progressStyle = { width: `${fraction * 100}%` };
  } else {
    progressClass = 'timer-bar-indeterminate';
  }

  return (
    <section className="timer">
      {label && <h3 className="timer-label">{label}</h3>}
      <div className="timer-display">{formatTime(current)}</div>
      <div className="timer-track">
        <div className={progressClass} style={progressStyle} />
      </div>
    </section>
  );
}