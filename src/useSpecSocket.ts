import { useEffect, useRef, useState } from 'react';

export interface SpecMessage {
  receivedAt: number;
  raw: string;
  spec: unknown;
}

/** Publish history replay atomically; only live frames trigger onSpec. */
export function useSpecSocket(
  url?: string,
  onFlush?: () => void,
  onSpec?: () => void,
): { connected: boolean; specs: SpecMessage[] } {
  // Same-origin via the Vite dev proxy (/spec → :9377).
  const wsUrl = url ?? '/spec';
  const [connected, setConnected] = useState(false);
  const [specs, setSpecs] = useState<SpecMessage[]>([]);
  const historyRef = useRef<SpecMessage[]>([]);
  const baselineRef = useRef<{ count: number; newest: string | null } | null>(null);
  function rememberHistory(entries: SpecMessage[]) {
    baselineRef.current = { count: entries.length, newest: entries[0]?.raw ?? null };
  }
  const callbacks = useRef({ onFlush, onSpec });
  callbacks.current = { onFlush, onSpec };

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let replayTimer: ReturnType<typeof setTimeout> | undefined;

    function connect() {
      if (disposed) return;
      clearTimeout(retry);
      const ws = new WebSocket(wsUrl);
      socket = ws;
      let replaying = true;
      let explicitReplay = false;
      let replay: SpecMessage[] = [];
      function finishReplay() {
        if (disposed || socket !== ws) return;
        clearTimeout(replayTimer);
        replaying = false;
        const previous = historyRef.current;
        const changed = previous.length !== replay.length ||
          previous.some((entry, i) => entry.raw !== replay[i]?.raw);
        const baseline = baselineRef.current;
        const addedContent = baseline !== null && replay.length > 0 &&
          (replay.length > baseline.count ||
            (replay.length === baseline.count && replay[0]?.raw !== baseline.newest));
        // Preserve the exact array and spec object identities when unchanged.
        // No slide update, unmount or component-local state reset.
        if (changed) {
          historyRef.current = replay;
          setSpecs(replay);
        }
        rememberHistory(historyRef.current);
        // Same snapshot: preserve selection. Added content while offline
        // (or during replay): follow newest, just like a live message.
        if (addedContent) callbacks.current.onSpec?.();
      }
      // Compatibility with the currently running legacy server. New servers
      // send explicit replay boundaries; no timing guess is then required.
      function finishReplaySoon() {
        clearTimeout(replayTimer);
        if (!explicitReplay) replayTimer = setTimeout(finishReplay, 250);
      }
      ws.onopen = () => {
        if (disposed || socket !== ws) return;
        setConnected(true);
        finishReplaySoon();
      };
      ws.onmessage = event => {
        if (disposed || socket !== ws) return;
        const raw = String(event.data);
        let spec: unknown;
        try { spec = JSON.parse(raw); } catch { return; }
        const control = spec as { flush?: boolean; replay?: string } | null;
        if (control?.replay === 'begin') {
          explicitReplay = true;
          replaying = true;
          replay = [];
          clearTimeout(replayTimer);
          return;
        }
        if (control?.replay === 'end') {
          finishReplay();
          return;
        }
        const flush = control?.flush === true;
        if (replaying) {
          // Legacy history includes flush. It resets ONLY the pending
          // snapshot, never the visible list or user's bookmark.
          replay = flush ? [] : [{ raw, spec, receivedAt: Date.now() }, ...replay].slice(0, 100);
          finishReplaySoon();
          return;
        }
        if (flush) {
          historyRef.current = [];
          rememberHistory([]);
          setSpecs([]);
          callbacks.current.onFlush?.();
        } else {
          // question_answered markers are not standalone specs: they update
          // the matching question spec in history so every panel flips it to
          // resolved. They are never added to the visible list.
          const answered = spec as { type?: string; id?: string; answer?: string; cancelled?: boolean } | null;
          if (answered?.type === 'question_answered' && typeof answered.id === 'string') {
            const next = historyRef.current.map(entry => {
              const s = entry.spec as Record<string, unknown> | null;
              if (s && s.type === 'question' && s.id === answered.id) {
                return {
                  ...entry,
                  spec: { ...s, answered: answered.answer ?? '', cancelled: answered.cancelled === true },
                };
              }
              return entry;
            });
            historyRef.current = next;
            rememberHistory(next);
            setSpecs(next);
            return;
          }
          // Identical payloads are still distinct NEW messages.
          historyRef.current = [{ raw, spec, receivedAt: Date.now() }, ...historyRef.current].slice(0, 100);
          rememberHistory(historyRef.current);
          setSpecs(historyRef.current);
          callbacks.current.onSpec?.();
        }
      };
      ws.onclose = () => {
        if (disposed || socket !== ws) return;
        clearTimeout(replayTimer);
        setConnected(false);
        retry = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    }
    function onVisible() {
      if (document.visibilityState === 'visible' &&
          (!socket || socket.readyState === WebSocket.CLOSED)) connect();
    }
    if (document.readyState === 'complete') connect();
    else window.addEventListener('load', connect, { once: true });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      clearTimeout(retry);
      clearTimeout(replayTimer);
      window.removeEventListener('load', connect);
      document.removeEventListener('visibilitychange', onVisible);
      socket?.close();
    };
  }, [wsUrl]);
  return { connected, specs };
}
