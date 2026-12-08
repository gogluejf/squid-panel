import { useEffect, useRef, useState } from 'react';
import { useSpecSocket } from './useSpecSocket';
import { SpecRenderer } from './components/SpecRenderer';

// Voice gateway — the pane talks to it DIRECTLY over its WebSocket control
// channel (no spec-server middleman, no CLI bridge). Port 8820, same host
// the pane is served from (localhost / LAN / Tailscale).
const VOICE_WS = `ws://${window.location.hostname}:8820/ws`;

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

  // ── voice FAB (hold to talk) — direct WebSocket to the voice gateway ─────
  const [recording, setRecording] = useState(false);
  const holdingRef = useRef(false);
  const voiceWsRef = useRef<WebSocket | null>(null);

  function voiceSend(cmd: Record<string, unknown>) {
    const ws = voiceWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(cmd));
    }
  }

  // Open (or reuse) the gateway control socket. Lazily connected on first
  // use; reconnects with backoff if it drops. Firefox interrupts WebSockets
  // opened while the document is still loading, so defer the first connect
  // until the page has finished loading.
  function ensureVoiceSocket(): WebSocket | null {
    if (voiceWsRef.current
        && (voiceWsRef.current.readyState === WebSocket.OPEN
            || voiceWsRef.current.readyState === WebSocket.CONNECTING)) {
      return voiceWsRef.current;
    }
    const open = () => {
      if (voiceWsRef.current
          && (voiceWsRef.current.readyState === WebSocket.OPEN
              || voiceWsRef.current.readyState === WebSocket.CONNECTING)) {
        return;
      }
      try {
        const ws = new WebSocket(VOICE_WS);
        ws.onopen = () => { voiceWsRef.current = ws; };
        ws.onclose = () => {
          if (voiceWsRef.current === ws) voiceWsRef.current = null;
          // Reconnect after a short delay so a later hold still works.
          window.setTimeout(() => { if (!voiceWsRef.current) ensureVoiceSocket(); }, 2000);
        };
        ws.onerror = () => { /* onclose follows */ };
        voiceWsRef.current = ws;
      } catch { /* gateway unreachable; retry on next hold */ }
    };
    if (document.readyState === 'complete') {
      open();
    } else {
      window.addEventListener('load', open, { once: true });
    }
    return voiceWsRef.current;
  }

  function voiceCmd(action: 'start' | 'stop') {
    const ws = ensureVoiceSocket();
    if (!ws) return;
    const send = () => voiceSend({ cmd: action });
    if (ws.readyState === WebSocket.OPEN) send();
    else ws.addEventListener('open', send, { once: true });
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
  // from elsewhere or after a page reload mid-capture), reflect it. Polls
  // {"cmd":"status"} over the same control socket.
  useEffect(() => {
    const id = window.setInterval(() => {
      const ws = ensureVoiceSocket();
      if (ws && ws.readyState === WebSocket.OPEN) {
        voiceSend({ cmd: 'status' });
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  // Receive status replies and mirror the recording state.
  useEffect(() => {
    const ws = voiceWsRef.current;
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.cmd === 'status') {
          const rec = d.state === 'recording' || d.state === 'starting';
          setRecording(rec || holdingRef.current);
        }
      } catch { /* ignore non-JSON */ }
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  });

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