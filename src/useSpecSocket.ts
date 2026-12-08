import { useEffect, useRef, useState } from 'react';

export interface SpecMessage {
  receivedAt: number;
  raw: string;
  spec: unknown;
}

/**
 * Connects to the Squid-OS Visual WebSocket server (ws://localhost:9377)
 * and keeps the latest received specs. Reconnects with a short backoff.
 */
export function useSpecSocket(
  url?: string,
  onFlush?: () => void,
  onSpec?: () => void,
): {
  connected: boolean;
  specs: SpecMessage[];
} {
  const wsUrl = url ?? `ws://${window.location.hostname}:9377`;
  const [connected, setConnected] = useState(false);
  const [specs, setSpecs] = useState<SpecMessage[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const retryTimer = useRef<number | null>(null);
  const disposed = useRef(false);
  const onFlushRef = useRef(onFlush);
  onFlushRef.current = onFlush;
  const onSpecRef = useRef(onSpec);
  onSpecRef.current = onSpec;
  // Specs received during the initial history replay (server sends the last
  // 100 on connect) must not trigger feedback — only genuinely new ones.
  const replayDone = useRef(false);

  useEffect(() => {
    disposed.current = false;

    // Firefox kills WebSockets opened while the document is still loading
    // ("interrupted while the page was loading"); Chrome tolerates it. Wait
    // for load (or immediately if already loaded) before connecting.
    const startWhenLoaded = (fn: () => void) => {
      if (document.readyState === 'complete') {
        fn();
      } else {
        window.addEventListener('load', fn, { once: true });
      }
    };

    const connect = () => {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        // Only mark connected if this is still the current socket
        // (guards against StrictMode's double-mount racing).
        if (wsRef.current === ws) setConnected(true);
        // The server replays history immediately on connect; consider the
        // replay over after a short grace window so only live specs buzz.
        replayDone.current = false;
        window.setTimeout(() => { replayDone.current = true; }, 1000);
      };

      ws.onmessage = event => {
        if (wsRef.current !== ws) return;
        const raw = typeof event.data === 'string' ? event.data : '';
        let spec: unknown;
        try {
          spec = JSON.parse(raw);
        } catch {
          spec = { parseError: true };
        }
        // Control message: server flush clears every client's spec list
        // and resets the history view to newest.
        if ((spec as { flush?: boolean })?.flush === true) {
          setSpecs([]);
          onFlushRef.current?.();
          return;
        }
        setSpecs(prev =>
          [{ receivedAt: Date.now(), raw, spec }, ...prev].slice(0, 100),
        );
        // New spec arrived — let the pane give feedback (vibrate, etc.),
        // except during the connect-time history replay.
        if (replayDone.current) onSpecRef.current?.();
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return; // stale socket; ignore
        setConnected(false);
        if (!disposed.current) {
          retryTimer.current = window.setTimeout(connect, 1000);
        }
      };

      ws.onerror = () => {
        // onclose will follow and trigger reconnect.
        ws.close();
      };
    };

    startWhenLoaded(connect);

    return () => {
      disposed.current = true;
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
      wsRef.current?.close();
    };
  }, [wsUrl]);

  return { connected, specs };
}