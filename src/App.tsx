import { useEffect, useRef, useState } from 'react';
import { useSpecSocket } from './useSpecSocket';
import { SpecRenderer } from './components/SpecRenderer';

const GW = `http://${window.location.hostname}:9377`;

// Vibration feedback — same helper as the presentations companion: warn once
// if unavailable, never throw.
let vibrateWarned = false;
function buzz(pattern: number | number[]) {
  if (!navigator.vibrate) {
    if (!vibrateWarned) {
      vibrateWarned = true;
      console.warn('pane: vibration not available in this browser/context');
    }
    return;
  }
  try { navigator.vibrate(pattern); } catch { /* noop */ }
}

function App() {
  const [viewIndex, setViewIndex] = useState(0);
  const { connected, specs } = useSpecSocket(
    undefined,
    () => setViewIndex(0),
    () => {
      // New spec arrived: jump to newest (last) so the user always sees it,
      // even if they were browsing older history. Then buzz.
      setViewIndex(0);
      buzz([25, 40, 25]);
    },
  );

  // ── voice FAB (hold to talk) — mirrors the presentations companion ───────
  const [recording, setRecording] = useState(false);
  const holdingRef = useRef(false);

  async function voiceCmd(action: 'start' | 'stop') {
    try {
      await fetch(`${GW}/voice/${action}`, { method: 'POST' });
    } catch { /* pane stays usable even if the gateway is down */ }
  }

  function voiceDown(e: React.SyntheticEvent) {
    e.preventDefault();
    if (holdingRef.current) return;
    holdingRef.current = true;
    buzz(20);
    setRecording(true);
    voiceCmd('start');
  }
  function voiceUp() {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    buzz([20, 40, 20]);
    setRecording(false);
    voiceCmd('stop');
  }

  // Keep the visual honest: if the gateway says we're recording (e.g. started
  // from elsewhere or after a page reload mid-capture), reflect it. Matches
  // the companion: recording OR starting, OR while our own hold is active.
  useEffect(() => {
    const id = window.setInterval(async () => {
      try {
        const r = await fetch(`${GW}/voice/status`);
        const d = await r.json();
        const rec = d.state === 'recording' || d.state === 'starting';
        setRecording(rec || holdingRef.current);
      } catch { /* server down; keep current state */ }
    }, 800);
    return () => window.clearInterval(id);
  }, []);

  // Release anywhere (window mouseup / touchcancel) ends the capture.
  useEffect(() => {
    window.addEventListener('mouseup', voiceUp);
    window.addEventListener('touchcancel', voiceUp);
    return () => {
      window.removeEventListener('mouseup', voiceUp);
      window.removeEventListener('touchcancel', voiceUp);
    };
  }, []);

  // specs[0] is newest. viewIndex 0 = newest, viewIndex N = Nth older.
  // "prev" (◀) = go back in time = older = index+1
  // "next" (▶) = go forward in time = newer = index-1
  const current = specs[viewIndex];
  const total = specs.length;
  const canPrev = viewIndex < total - 1;  // can go older?
  const canNext = viewIndex > 0;          // can go newer?

  return (
    <div className="pane">
      <header className="brand">
        <img src="/assets/squid-logo.png" alt="Squid OS" className="brand-logo" />
        <span className={`ws-status ${connected ? 'ws-online' : 'ws-offline'}`}>
          {connected ? '● ws' : '○ ws'}
        </span>
      </header>
      <main className="visual-zone">
        {total > 1 && (
          <div className="spec-counter">
            {total - viewIndex}/{total}
            {(current?.spec as any)?.label && <span className="spec-label"> — {(current.spec as any).label}</span>}
          </div>
        )}
        {current ? (
          <SpecRenderer spec={current.spec} />
        ) : (
          <p className="spec-empty">No specs yet — waiting for agent…</p>
        )}
      </main>
      <footer className="nav-space">
        <button
          className="step-btn prev"
          type="button"
          aria-label="Older spec"
          disabled={!canPrev}
          onClick={() => { buzz(15); setViewIndex(i => Math.min(i + 1, total - 1)); }}
        >
          <svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <button
          className={`nav-fab${recording ? ' recording' : ''}`}
          type="button"
          aria-label="Hold to talk"
          onTouchStart={voiceDown}
          onTouchEnd={voiceUp}
          onMouseDown={voiceDown}
        >
          <img src="/assets/squid-mark.png" alt="squid" />
        </button>
        <button
          className="step-btn next"
          type="button"
          aria-label="Newer spec"
          disabled={!canNext}
          onClick={() => { buzz(15); setViewIndex(i => Math.max(i - 1, 0)); }}
        >
          <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </footer>
    </div>
  );
}

export default App;