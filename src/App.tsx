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
  // Navigation lives only in React memory. Refresh starts at newest;
  // replacing the WebSocket does not replace this state.
  const [selected, select] = useState<{ raw: string; occurrence: number } | null>(null);
  const { connected, specs } = useSpecSocket(
    undefined,
    () => select(null),
    () => { select(null); buzz([25, 40, 25]); },
  );
  const total = specs.length;
  let occurrence = 0;
  const idx = selected === null ? 0 : Math.max(0, specs.findIndex(s =>
    s.raw === selected.raw && occurrence++ === selected.occurrence));
  const current = specs[idx];
  function goTo(i: number) {
    const index = Math.max(0, Math.min(i, total - 1));
    const raw = specs[index]?.raw;
    select(raw === undefined ? null : { raw, occurrence: specs.slice(0, index).filter(s => s.raw === raw).length });
  }
  const canPrev = idx < total - 1;
  const canNext = idx > 0;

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
            {total - idx}/{total}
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
          onClick={() => { buzz(15); goTo(idx + 1); }}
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
        {/* Cyan stub — desktop mic streaming (will drive the gateway's
            virtual-mic audio path). Control comes with the real stream. */}
        <button
          className="nav-fab mic"
          type="button"
          aria-label="Desktop mic (coming soon)"
          title="Desktop mic stream — stub"
          onClick={() => buzz(10)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0" />
            <path d="M12 18v3" />
          </svg>
        </button>
        <button
          className="step-btn next"
          type="button"
          aria-label="Newer spec"
          disabled={!canNext}
          onClick={() => { buzz(15); goTo(idx - 1); }}
        >
          <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </footer>
    </div>
  );
}

export default App;