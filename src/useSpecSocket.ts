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
export function useSpecSocket(url = `ws://${window.location.hostname}:9377`): {
  connected: boolean;
  specs: SpecMessage[];
} {
  const [connected, setConnected] = useState(false);
  const [specs, setSpecs] = useState<SpecMessage[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const retryTimer = useRef<number | null>(null);
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;

    const connect = () => {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        // Only mark connected if this is still the current socket
        // (guards against StrictMode's double-mount racing).
        if (wsRef.current === ws) setConnected(true);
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
        setSpecs(prev =>
          [{ receivedAt: Date.now(), raw, spec }, ...prev].slice(0, 100),
        );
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

    connect();

    return () => {
      disposed.current = true;
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
      wsRef.current?.close();
    };
  }, [url]);

  return { connected, specs };
}