import { useEffect, useRef, useState, useCallback } from 'react';
import { useSpecSocket, type SpecMessage } from './useSpecSocket';
import { SpecRenderer } from './components/SpecRenderer';
import { VoiceOverlay } from './components/VoiceOverlay';
import { GatewayOfflineOverlay } from './components/GatewayOfflineOverlay';
import { PixelSquid } from './components/PixelSquid';
import { UploadStrip, AttachMenu } from './components/UploadStrip';
import { TextComposer } from './components/TextComposer';
import { serializeRegion, emptyRegionStore, type ImageRegion, type RegionStore } from './components/regionGeometry';

// Voice gateway — the panel talks to it DIRECTLY over its WebSocket control
// channel (no spec-server middleman, no CLI bridge). Port 8820, same host
// the panel is served from (localhost / LAN / Tailscale).
const VOICE_WS = `ws://${window.location.hostname}:8820/ws`;

// Vibration feedback — same helper as the presentations companion: warn once
// if unavailable, never throw.
let vibrateWarned = false;
function buzz(pattern: number | number[]) {
  if (!navigator.vibrate) {
    if (!vibrateWarned) {
      vibrateWarned = true;
      console.warn('panel: vibration not available in this browser/context');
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
  // Drawing state, keyed by spec id — must be declared before getRegionStore
  // below (hooks/refs in declaration order; getRegionStore runs during render).
  const regionStoresRef = useRef<Map<string, RegionStore>>(new Map());
  const regionsRef = useRef<Map<string, ImageRegion>>(new Map());
  // Fullscreen editor: spec id being edited, or null when closed.
  // The spec is SNAPSHOTTED at open time — looking it up live in `specs`
  // made a history flush (setSpecs([]) + replay) unmount the editor
  // mid-draw, then remount it: the white flash. The snapshot never
  // depends on the live history array.
  const [fullscreenId, setFullscreenId] = useState<string | null>(null);
  const [fullscreenSnapshot, setFullscreenSnapshot] = useState<SpecMessage | null>(null);
  // Backdrop-tap bookkeeping: a press that STARTS on the overlay itself.
  // Close only if the release also lands on the overlay itself (see
  // onBackdropPointerUp) — that single rule keeps drawing, undo and ✕
  // from ever triggering a backdrop close.
  const backdropDownRef = useRef<{ id: number; x: number; y: number } | null>(null);
  // Current spec id (for region store lookup / fullscreen open).
  const currentId = current && typeof (current.spec as any)?.id === 'string'
    ? (current.spec as any).id as string
    : null;
  function getRegionStore(id: string): RegionStore {
    let s = regionStoresRef.current.get(id);
    if (!s) {
      s = emptyRegionStore();
      regionStoresRef.current.set(id, s);
    }
    return s;
  }
  function handleRegionChange(id: string, region: ImageRegion | null) {
    if (region) regionsRef.current.set(id, region);
    else regionsRef.current.delete(id);
  }
  // Consume a delivered region: clear the SEND snapshot AND the painted
  // strokes in the shared store. Clearing only regionsRef left the old
  // strokes in the store, so the canvas kept painting them after send.
  // A ref mutation alone never triggers React — App re-renders on send
  // (mic/composer state), and each canvas's strokes-identity effect then
  // repaints from the emptied store.
  function clearRegion(id: string) {
    regionsRef.current.delete(id);
    const st = regionStoresRef.current.get(id);
    if (st && st.strokes.length) {
      st.strokes = [];
      st.nextId = 0;
    }
  }
  function openFullscreen(spec: SpecMessage) {
    setFullscreenId((spec.spec as any)?.id as string);
    setFullscreenSnapshot(spec);
  }
  function closeFullscreen() {
    setFullscreenId(null);
    setFullscreenSnapshot(null);
    backdropDownRef.current = null;
  }
  // Backdrop close, on POINTER events — never on `click`. `click` fires
  // AFTER pointerup, and undo removes the last stroke in that window:
  // the button unmounts before the click arrives, the click lands on the
  // overlay, and the fullscreen closed (the white flash). So the only
  // thing that may close is a press that started AND ended on the
  // overlay ITSELF (e.currentTarget) — never on a child. A press that
  // starts on the image/canvas/buttons never registers here at all,
  // because those elements are pointer-events:auto children of the
  // wrap and the press targets them, not the overlay.
  function onBackdropPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    backdropDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }
  function onBackdropPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const down = backdropDownRef.current;
    backdropDownRef.current = null;
    if (!down || down.id !== e.pointerId) return;
    // `e.target` must be the overlay itself — a press on the image,
    // canvas, ✕ or undo bubbled up with a different target and is NOT a
    // backdrop tap. Also require it to be a TAP (little movement), so a
    // drag across the blurred backdrop (scroll/pinch) never closes.
    if (e.target !== e.currentTarget) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) return;
    closeFullscreen();
  }
  function onBackdropPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
    if (backdropDownRef.current?.id === e.pointerId) backdropDownRef.current = null;
  }

  // ── gateway socket — shared by the voice FAB and TTS playback ──────────
  // Voice gateway liveness: the socket alone is not enough (a dead gateway
  // can still leave a stale socket object around), so we only trust it once
  // the gateway greets us with a hello frame. false → mic shows offline.
  const [voiceOnline, setVoiceOnline] = useState(false);
  // Mirror into a ref so event handlers/micDown read the live value.
  const voiceOnlineRef = useRef(false);
  // True while the "gateway offline" overlay is shown (mic press while down).
  const [gatewayOffline, setGatewayOffline] = useState(false);
  const gatewayOfflineRef = useRef(false);
  // True while the mic button is HELD during the offline overlay — used to
  // auto-recover into a live capture the moment the gateway comes back.
  const offlineHoldingRef = useRef(false);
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
  const [voiceSocket, setVoiceSocket] = useState<WebSocket | null>(null);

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
        ws.binaryType = 'arraybuffer'; // TTS PCM arrives as binary frames
        ws.onopen = () => {
          voiceWsRef.current = ws;
          setVoiceSocket(ws); // re-run the message-listener effect
        };
        ws.onclose = () => {
          if (voiceWsRef.current === ws) voiceWsRef.current = null;
          voiceOnlineRef.current = false;
          setVoiceOnline(false);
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

  // Keep the visual honest: if the gateway says we're recording (e.g. started
  // from elsewhere or after a page reload mid-capture), reflect it. Polls
  // {"cmd":"status"} over the same control socket. The poll doubles as a
  // HEARTBEAT: if no reply arrives within 2.5 s the gateway is considered
  // unreachable — a dead gateway can leave a stale "open" socket that the
  // browser never notices, so without this the mic would keep showing the
  // live-capture effect while nothing is actually listening.
  const lastStatusRef = useRef(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      const ws = ensureVoiceSocket();
      if (ws && ws.readyState === WebSocket.OPEN) {
        voiceSend({ cmd: 'status' });
      }
      // Heartbeat check: no status reply for too long → offline.
      if (lastStatusRef.current && Date.now() - lastStatusRef.current > 2500) {
        voiceOnlineRef.current = false;
        setVoiceOnline(false);
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  // Receive status replies, TTS audio and stream results. Depends on
  // voiceSocket state so the listener attaches as soon as the gateway
  // socket opens (a ref alone would never re-run this effect).
  useEffect(() => {
    const ws = voiceSocket;
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        if (typeof ev.data !== 'string') {
          // Binary frame = TTS PCM chunk (s16le mono).
          ttsPcmRef.current.push(new Int16Array(ev.data));
          ttsFlushPcm();
          return;
        }
        const d = JSON.parse(ev.data);
        if (d.cmd === 'hello') {
          // Gateway greeted us → it is alive. Mark voice online.
          voiceOnlineRef.current = true;
          setVoiceOnline(true);
          lastStatusRef.current = Date.now();
          // Auto-recover: if the user is STILL HOLDING the mic while the
          // offline overlay was showing, switch straight into a live
          // capture — no release-and-press-again needed.
          if (gatewayOfflineRef.current && offlineHoldingRef.current) {
            gatewayOfflineRef.current = false;
            setGatewayOffline(false);
            micHoldingRef.current = true;
            startMicCapture();
          }
        }
        if (d.cmd === 'status') {
          // Any status reply proves the gateway is reachable.
          lastStatusRef.current = Date.now();
          voiceOnlineRef.current = true;
          setVoiceOnline(true);
        }
        if (d.cmd === 'tts_format') {
          ttsSampleRateRef.current = d.sample_rate || 44100;
        }
        if (d.cmd === 'tts_error') {
          showMicResult(null, `Voice output failed: ${d.error}`);
        }
        if (d.cmd === 'stream_result') {
          // Sponge's pipeline delivered a streamed transcript. Surface it on
          // the panel so the user sees what was captured.
          showMicResult(d.transcript || null, d.detail);
        }
      } catch { /* ignore non-JSON */ }
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  });

  // ── TTS playback — gateway tees PCM down the open socket ──────────────────
  // The gateway streams raw s16le PCM chunks (binary frames) after a
  // {"cmd":"speak"}; we queue them into an AudioContext and play continuously.
  // The browser may prompt for audio permission on first playback.
  const ttsCtxRef = useRef<AudioContext | null>(null);
  const ttsQueueRef = useRef<AudioBuffer[]>([]);
  const ttsPlayingRef = useRef(false);
  const ttsSampleRateRef = useRef(44100);
  const ttsPcmRef = useRef<Int16Array[]>([]);
  // Temporary mic silence only changes output gain. Playback and the normal
  // queue keep advancing, including audio already received before capture.
  const ttsGainRef = useRef<GainNode | null>(null);
  const micCaptureActiveRef = useRef(false);

  function ttsUpdateVolume() {
    const gain = ttsGainRef.current;
    if (gain) {
      gain.gain.value = audioEnabledRef.current
        && !micCaptureActiveRef.current ? 1 : 0;
    }
  }
  // ── Audio enabled toggle (2026-12-08) ─────────────────────────────────────
  // The panel's AudioContext is muted until a user gesture unlocks it (browser
  // anti-noise rule). This state + the footer button make that explicit:
  //   - shows 🔇/🔊 so the user can SEE whether audio is armed
  //   - clicking it is the gesture that unlocks the AudioContext
  //   - when off, incoming PCM is dropped instead of silently piling up
  const [audioEnabled, setAudioEnabled] = useState(false);
  // Mirror the toggle into a ref: the WebSocket message listener captures
  // ttsFlushPcm in a closure created once, so reading `audioEnabled` state
  // there would always see the value from mount time (false). The ref is
  // read live, so toggling the button actually takes effect.
  const audioEnabledRef = useRef(audioEnabled);

  function ttsEnsureContext(sampleRate: number): AudioContext {
    if (!ttsCtxRef.current || ttsCtxRef.current.state === 'closed') {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new Ctx({ sampleRate });
      ttsCtxRef.current = ctx;
      ttsGainRef.current = ctx.createGain();
      ttsGainRef.current.connect(ctx.destination);
      ttsUpdateVolume();
    }
    return ttsCtxRef.current;
  }

  function ttsFlushPcm() {
    // Audio off → drop chunks (user muted the panel).
    if (!audioEnabledRef.current) {
      console.log('panel: audio disabled, dropping PCM');
      ttsPcmRef.current = [];
      return;
    }
    const ctx = ttsEnsureContext(ttsSampleRateRef.current);
    console.log('panel: flushing PCM, ctx.state =', ctx.state);
    // Mobile browsers suspend AudioContext until a user gesture; resume is
    // async, so retry on every flush and log failures instead of swallowing.
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        console.log('panel: resumed, state =', ctx.state);
        if (ctx.state !== 'running') {
          console.warn('panel: audio context still suspended after resume');
        }
      }).catch((e) => console.warn('panel: audio resume failed', e));
    }
    // Concatenate queued PCM into one buffer per flush for smooth playback.
    const total = ttsPcmRef.current.reduce((n, a) => n + a.length, 0);
    if (total === 0) return;
    const merged = new Int16Array(total);
    let off = 0;
    for (const a of ttsPcmRef.current) { merged.set(a, off); off += a.length; }
    ttsPcmRef.current = [];
    const buf = ctx.createBuffer(1, merged.length, ttsSampleRateRef.current);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < merged.length; i++) ch[i] = merged[i] / 0x8000;
    ttsQueueRef.current.push(buf);
    // Start playback as soon as there is queued audio. The backend generates
    // in bursts that can be seconds apart; the queue keeps the speaker fed
    // between bursts so there is no stall when chunks are late.
    if (!ttsPlayingRef.current) {
      ttsPlayingRef.current = true;
      const playNext = () => {
        const next = ttsQueueRef.current.shift();
        if (!next) { ttsPlayingRef.current = false; return; }
        const src = ctx.createBufferSource();
        src.buffer = next;
        src.connect(ttsGainRef.current!);
        src.onended = playNext;
        src.start();
      };
      playNext();
    }
  }

  // ── mic stream (PRESS AND HOLD to capture) — desktop mic → binary PCM ─────
  // Same gateway socket as the voice FAB. Press = stream_start + capture
  // begins (button pulses cyan); release = stream_stop → gateway transcribes
  // (hex transcribe) and delivers. The transcript result arrives later as a
  // {"cmd":"stream_result"} push and is shown on the panel itself.
  const [streaming, setStreaming] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  // Typed-message composer (keyboard FAB). Rendered above the upload strip;
  // opening it does NOT close the strip (chips must stay visible while typing).
  const [composerOpen, setComposerOpen] = useState(false);
  // Mobile: tapping "+" opens the Camera/Photo/Files popover instead of the
  // strip directly. The strip's hidden inputs are reached through this ref.
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const openersRef = useRef<{ camera: () => void; photo: () => void; files: () => void } | null>(null);
  const pasteFilesRef = useRef<(files: File[]) => void>(() => {});
  // Upload state shared with UploadStrip: micUp waits for in-flight uploads
  // (bounded) before sending stream_stop, so the gateway finds the files in the
  // inbox when it processes the WAV.
  const uploadsPendingRef = useRef<Set<string>>(new Set());
  // Server-assigned ids of files uploaded for the CURRENT capture. Sent
  // with stream_stop so the gateway attaches only these — never sweeps the
  // whole inbox (leftovers from other devices/sessions used to collide).
  const uploadedIdsRef = useRef<Set<string>>(new Set());
  // Region drawing state (regionStoresRef / regionsRef) is declared
  // near the top of App, before getRegionStore is defined.
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micNodeRef = useRef<ScriptProcessorNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micHoldingRef = useRef(false);

  // Stable getter for the VoiceOverlay's rAF loop (no re-renders).
  const getMicAnalyser = useCallback(() => micAnalyserRef.current, []);

  function stopMicStream() {
    micCaptureActiveRef.current = false;
    ttsUpdateVolume();
    micAnalyserRef.current = null;
    micNodeRef.current?.disconnect();
    micNodeRef.current = null;
    micCtxRef.current?.close().catch(() => {});
    micCtxRef.current = null;
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    setStreaming(false);
  }

  function showMicResult(text: string | null, detail?: string) {
    // Push the transcript back onto the panel via the spec server.
    const body = text
      ? { type: 'notification', label: 'Voice captured',
          message: text }
      : { type: 'notification', label: 'Voice capture',
          message: detail || 'No speech heard' };
    fetch('/spec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => { /* spec server down; ignore */ });
  }

  function startMicCapture() {
    const ws = ensureVoiceSocket();
    if (!ws) return;
    const begin = () => {
      voiceSend({ cmd: 'stream_start' });
      navigator.mediaDevices.getUserMedia({ audio: {
        channelCount: 1, echoCancellation: true, noiseSuppression: true,
      } }).then(stream => {
        // Race guard: if the user already released before getUserMedia
        // resolved, tear the stream down immediately instead of starting
        // capture (this left the button stuck in the recording pulse).
        if (!micHoldingRef.current) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        micStreamRef.current = stream;
        const Ctx = window.AudioContext
          || (window as any).webkitAudioContext;
        const ctx: AudioContext = new Ctx();
        micCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        // AnalyserNode taps the same stream for the visual waveform overlay
        // (read-only — the capture path below is untouched).
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.5;
        micAnalyserRef.current = analyser;
        src.connect(analyser);
        // ScriptProcessor gives raw PCM cheaply (no DSP in the panel).
        // 48k mono s16le — exactly what the gateway expects.
        const node = ctx.createScriptProcessor(4096, 1, 1);
        micNodeRef.current = node;
        node.onaudioprocess = (ev) => {
          const wsNow = voiceWsRef.current;
          if (!wsNow || wsNow.readyState !== WebSocket.OPEN) return;
          const input = ev.inputBuffer.getChannelData(0);
          const pcm = new Int16Array(input.length);
          for (let i = 0; i < input.length; i++) {
            const s = Math.max(-1, Math.min(1, input[i]));
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
          }
          wsNow.send(pcm.buffer);
        };
        src.connect(node);
        node.connect(ctx.destination);
        micCaptureActiveRef.current = true;
        ttsUpdateVolume();
        setStreaming(true);
      }).catch((err) => {
        console.warn('panel: mic capture failed', err);
        micHoldingRef.current = false;
        stopMicStream();
        showMicResult(null, 'Mic access denied or unavailable');
      });
    };
    if (ws.readyState === WebSocket.OPEN) begin();
    else ws.addEventListener('open', begin, { once: true });
  }

  function micDown(e: React.SyntheticEvent) {
    e.preventDefault();
    if (micHoldingRef.current) return;
    // Gateway offline → show the "unreachable" overlay for as long as the
    // button is held (same as the live capture overlay), hide on release.
    if (!voiceOnline) {
      buzz([40, 60, 40]);
      gatewayOfflineRef.current = true;
      offlineHoldingRef.current = true;
      setGatewayOffline(true);
      return;
    }
    micHoldingRef.current = true;
    buzz(20);
    // User gesture: unlock/warm the TTS AudioContext so mobile browsers
    // allow playback later without a fresh gesture.
    ttsEnsureContext(ttsSampleRateRef.current);
    startMicCapture();
  }

  // ── Audio toggle (footer button) ──────────────────────────────────────────
  // Clicking this is the user gesture that unlocks the AudioContext; from
  // then on the panel plays TTS. Tapping it off mutes incoming audio.
  function toggleAudio() {
    const next = !audioEnabled;
    audioEnabledRef.current = next;
    if (next) {
      // Unlock/warm the context inside the gesture so the browser allows it.
      const ctx = ttsEnsureContext(ttsSampleRateRef.current);
      // Resume immediately inside the gesture — this is what un-mutes audio.
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          console.log('panel: audio context resumed, state =', ctx.state);
        }).catch((e) => {
          console.warn('panel: audio resume failed', e);
        });
      } else {
        console.log('panel: audio context already', ctx.state);
      }
    }
    ttsUpdateVolume();
    setAudioEnabled(next);
    buzz(next ? [15, 30, 15] : 15);
  }
  function micUp() {
    // Always cancel: even if micDown never fired (touch delay edge case) or
    // getUserMedia is still pending, the release must end everything.
    // If the offline overlay was shown (gateway down), hide it on release.
    if (gatewayOfflineRef.current) {
      gatewayOfflineRef.current = false;
      offlineHoldingRef.current = false;
      setGatewayOffline(false);
    }
    const wasHolding = micHoldingRef.current;
    micHoldingRef.current = false;
    // Snapshot the current spec id NOW: micUp is re-created on every
    // render, but waitForUploads defers, so `current` below must be the
    // value at release time, not a stale closure.
    const currentSpec = current;
    if (!wasHolding && !streaming && !micStreamRef.current) {
      // Nothing was ever started and nothing pending — pure no-op, no buzz.

      return;
    }
    buzz([20, 40, 20]);
    stopMicStream();
    // Wait for in-flight file uploads to settle (bounded, 5 s max), then
    // tell the gateway the stream is done WITH the exact ids of this
    // capture's files — the gateway attaches only those, never sweeps the
    // whole inbox (fixes leftovers/cross-device collisions).
    waitForUploads(() => {
      // Send stream_stop with the attachment ids AND any regions drawn on
      // the current image — strokes only (path + strokes). The skill
      // rasterizes/traces outlines itself; no outline, dims, or specId
      // on the wire.
      const currentId = currentSpec && typeof (currentSpec.spec as any).id === 'string'
        ? (currentSpec.spec as any).id as string
        : null;
      // Current frame ONLY — regions drawn on other frames are never
      // delivered (they stay in regionsRef, keyed by spec id).
      const currentRegion = currentId ? regionsRef.current.get(currentId) ?? null : null;
      // Send stream_stop with the attachment ids. The gateway replies with
      // {ok, detail} — we only close the strip when audio was actually
      // captured (ok + "wav dropped"), not on a mistap or empty stream.
      const onReply = (ev: MessageEvent) => {
        try {
          const d = JSON.parse(ev.data as string);
          if (d.cmd === 'stream_stop') {
            voiceWsRef.current?.removeEventListener('message', onReply);
            // Close ONLY on a confirmed capture: the gateway explicitly
            // says captured=true (wav written + sidecar published).
            // captured=false (mistap / no audio) leaves the strip open.
            if (d.ok && d.captured === true && attachOpen) {
              // Give the user a beat to see the ✓ on the chips, then close.
              setTimeout(() => setAttachOpen(false), 800);
            }
            // Only consume the ids when the capture SUCCEEDED. On a short
            // press (captured=false) the ids MUST survive so the next real
            // capture can send them — clearing here would strand the upload.
            if (d.ok && d.captured === true) {
              uploadedIdsRef.current.clear();
              if (currentId) clearRegion(currentId);
            }
          }
        } catch { /* ignore */ }
      };
      voiceWsRef.current?.addEventListener('message', onReply);
      voiceSend({
        cmd: 'stream_stop',
        attachments: [...uploadedIdsRef.current],
        ...(currentRegion ? { region: serializeRegion(currentRegion) } : {}),
      });
    });
  }

  // Poll the shared upload set until empty or the 5 s budget expires.
  function waitForUploads(done: () => void) {
    const deadline = Date.now() + 5000;
    const tick = () => {
      if (uploadsPendingRef.current.size === 0 || Date.now() > deadline) {
        done();
        return;
      }
      setTimeout(tick, 150);
    };
    tick();
  }

  // Release anywhere ends the capture (same as the voice FAB).
  useEffect(() => {
    const up = () => micUp();
    window.addEventListener('mouseup', up);
    window.addEventListener('touchend', up);
    window.addEventListener('touchcancel', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('mouseup', up);
      window.removeEventListener('touchend', up);
      window.removeEventListener('touchcancel', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // Clean up the mic if the page unloads mid-stream.
  useEffect(() => () => stopMicStream(), []);

  // Global drag & drop: dragging a file over the panel opens the upload
  // strip (feedback), but the actual drop must land IN the strip's drop
  // zone to upload. Dropping elsewhere does nothing — prevents accidental
  // uploads. The window-level handler only preventDefault to stop the
  // browser navigating; it does not capture files.
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        setAttachOpen(true);
      }
    };
    window.addEventListener('dragover', onDragOver);
    return () => window.removeEventListener('dragover', onDragOver);
  }, []);

  // Keyboard navigation: left/right arrows to navigate specs
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't interfere with input fields or text areas
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      // Gallery zoom (and any other fullscreen overlay) has its own
      // keydown handler. Panel nav must stay silent while one is mounted,
      // or both fire and the panel navigates away from under the zoom.
      if (document.querySelector('.gallery-zoom-overlay')) {
        return;
      }

      if (e.key === 'ArrowLeft' && canPrev) {
        e.preventDefault();
        buzz(15);
        goTo(idx + 1);
      } else if (e.key === 'ArrowRight' && canNext) {
        e.preventDefault();
        buzz(15);
        goTo(idx - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canPrev, canNext, idx, goTo]);

  // Touch swipe navigation: swipe left → next spec, swipe right → previous
  // spec (same direction as the ◀ ▶ buttons and the arrow keys). Ignored
  // while the mic FAB is held (it sets touch-action:none) and when the
  // gesture is mostly vertical (scrolling) or starts inside an interactive
  // area (iframe content, links, inputs).
  //
  // Scrollable content must OWN its own drags: a gesture starting inside a
  // scrollable box (code snippet, markdown, preview) may pan that box in any
  // direction — including horizontal (line-numbered code, wide ASCII art).
  // The swipe decision is made on touchmove, not touchend: the FIRST time
  // the drag is clearly horizontal we lock it as a navigation swipe, but
  // only if the gesture started OUTSIDE any scrollable ancestor. A slow
  // drag that starts inside a scrollable zone is handed to the browser's
  // native scrolling and never navigates, however far it travels.
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let startTarget: HTMLElement | null = null;
    let tracking = false;
    let decided = false; // true once locked in as a navigation swipe

    const isScrollable = (el: HTMLElement | null): boolean => {
      // Walk up from the touch target: any ancestor that can actually
      // scroll (overflow auto/scroll AND content larger than the box).
      let node: HTMLElement | null = el;
      while (node && node !== document.body) {
        const cs = getComputedStyle(node);
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' ||
             cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
            (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)) {
          return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      const target = e.target as HTMLElement | null;
      // Ignore gestures that start inside interactive controls. Native media
      // scrubbers (audio/video) live in shadow DOM and are NOT matched by
      // closest(), so check the element and its assigned shadow root too —
      // otherwise a horizontal drag on the timeline is read as a swipe and
      // navigates away instead of scrubbing.
      if (target?.closest('input, textarea, select, a, iframe, button, audio, video, [contenteditable], .region-canvas, .region-wrap')) {
        tracking = false;
        return;
      }
      const shadowHost = target?.getRootNode() as (ShadowRoot & { host?: HTMLElement }) | null;
      if (shadowHost?.host && shadowHost.host.closest('audio, video')) {
        tracking = false;
        return;
      }
      startX = t.clientX;
      startY = t.clientY;
      startTarget = target;
      decided = false;
      tracking = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || decided) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      // Lock in only once the drag is unambiguously horizontal.
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
      // A horizontal drag that started inside scrollable content belongs to
      // that content (native horizontal scroll) — never a navigation swipe.
      if (isScrollable(startTarget)) {
        tracking = false;
        return;
      }
      decided = true;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      if (!decided) return; // vertical drag, slow drag, or scrollable zone
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - startX;
      if (dx < 0 && canPrev) { buzz(15); goTo(idx + 1); }
      else if (dx > 0 && canNext) { buzz(15); goTo(idx - 1); }
    };

    const onTouchCancel = () => { tracking = false; };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [canPrev, canNext, idx, goTo]);

  return (
    <div className={`panel${streaming ? ' mic-streaming' : ''}${gatewayOffline ? ' gateway-offline' : ''}`}>
      {/* Full-screen voice feedback: panel dims + blurs behind a neon
          waveform while the mic is held (streaming = true). */}
      {streaming && <VoiceOverlay getAnalyser={getMicAnalyser} />}
      {gatewayOffline && <GatewayOfflineOverlay />}
      <header className="brand">
        <img src="/assets/squid-logo.png" alt="Squid OS" className="brand-logo" />
        <span className={`ws-status ${connected ? 'ws-online' : 'ws-offline'}`}>
          {connected ? '● ws' : '○ ws'}
        </span>
        {/* Audio toggle in the header — shows whether TTS audio is armed, and
            clicking it is the gesture that unlocks the AudioContext. */}
        <button
          className={`audio-toggle${audioEnabled ? ' on' : ''}`}
          type="button"
          aria-label={audioEnabled ? 'Mute panel audio' : 'Enable panel audio'}
          title={audioEnabled ? 'Audio on — tap to mute' : 'Audio off — tap to enable'}
          onClick={toggleAudio}
        >
          {audioEnabled ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor"/>
              <path d="M15.5 8.5a5 5 0 010 7" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round"/>
              <path d="M18.5 5.5a9 9 0 010 13" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor"/>
              <path d="M23 9l-6 6M17 9l6 6" stroke="currentColor" fill="none" strokeWidth="2.2" strokeLinecap="round"/>
            </svg>
          )}
        </button>
      </header>
      <main className="visual-zone">
        {total > 1 && (
          <div className="spec-counter">
            {total - idx}/{total}
            {(current?.spec as any)?.label && <span className="spec-label"> — {(current.spec as any).label}</span>}
          </div>
        )}
        {current ? (
          <SpecRenderer
            spec={current.spec}
            store={currentId ? getRegionStore(currentId) : undefined}
            onRegionChange={region => {
              if (currentId) handleRegionChange(currentId, region);
            }}
            onOpenFullscreen={currentId && current ? () => openFullscreen(current) : undefined}
          />
        ) : (
          <PixelSquid />
        )}
      </main>
      {/* Mobile attach menu: popover above the nav when "+" is tapped on
          touch. Picks camera/gallery → fires the strip's hidden inputs.
          Rendered LAST (after the composer and upload strip) so the popover
          is the topmost layer even before z-index is considered. */}
      {composerOpen && (
        <TextComposer
          attachOpen={attachOpen}
          onOpenAttach={() => setAttachOpen(true)}
          onPasteFiles={files => pasteFilesRef.current(files)}
          onCloseAttach={() => setAttachOpen(false)}
          pendingRef={uploadsPendingRef}
          uploadedIdsRef={uploadedIdsRef}
          currentRegion={
            current && typeof (current.spec as any).id === 'string'
              ? regionsRef.current.get((current.spec as any).id as string) ?? null
              : null
          }
          onRegionConsumed={() => {
            if (current && typeof (current.spec as any).id === 'string') {
              clearRegion((current.spec as any).id as string);
            }
          }}
          onClose={() => setComposerOpen(false)}
        />
      )}
      {attachOpen && (
        <UploadStrip
          onClose={() => setAttachOpen(false)}
          pendingRef={uploadsPendingRef}
          uploadedIdsRef={uploadedIdsRef}
          registerOpeners={o => { openersRef.current = o; }}
          registerPaste={fn => { pasteFilesRef.current = fn; }}
        />
      )}
      {attachMenuOpen && (
        <div className="attach-menu-backdrop" onClick={() => setAttachMenuOpen(false)}>
        <AttachMenu
          onPick={kind => {
            // Ensure the strip is mounted so its hidden inputs exist.
            setAttachOpen(true);
            // Defer one tick so the inputs are in the DOM, then fire.
            setTimeout(() => {
              if (kind === 'camera') openersRef.current?.camera();
              else if (kind === 'photo') openersRef.current?.photo();
              else openersRef.current?.files();
            }, 0);
          }}
          onClose={() => setAttachMenuOpen(false)}
        />
        </div>
      )}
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
        {/* Attach "+" — on touch devices opens the Camera/Photo/Files
            popover; on desktop toggles the upload strip directly. */}
        <button
          className="nav-fab attach"
          type="button"
          aria-label="Attach a file"
          title="Attach a file"
          onClick={() => {
            const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
            if (touch) {
              setAttachMenuOpen(o => !o);
            } else {
              setAttachOpen(o => !o);
            }
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
        </button>

        {/* Type — opens the typed-message composer (POST /message). Same
            52px size as the attach button, keyboard icon. Toggle: tap again
            while open closes it, draft discarded (like the strip's ✕). */}
        <button
          className="nav-fab type"
          type="button"
          aria-label="Type a message"
          title="Type a message"
          aria-expanded={composerOpen}
          onClick={() => { buzz(15); setComposerOpen(o => !o); }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M6 9h2M10 9h2M14 9h2M18 9h.01M6 12h2M10 12h2M14 12h2M18 12h.01M7 15h10" />
          </svg>
        </button>

        {/* Squid voice — same press-and-hold as the mic FAB: PCM frames go
            to the gateway's streamed-mic path (hex transcribe). Squid icon,
            gold ring, like the original squid button. */}
        <button
          className={`nav-fab mic${streaming ? ' recording' : ''}`}
          type="button"
          aria-label={streaming ? 'Release to finish capture' : 'Hold to capture'}
          title={streaming ? 'Capturing — release to finish' : 'Hold to speak'}
          onMouseDown={micDown}
          onTouchStart={micDown}
          onTouchEnd={micUp}
          onPointerUp={micUp}
          style={{ touchAction: 'none' }}
        >
          <img src="/assets/squid-mark.png" alt="squid" />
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
      {/* Fullscreen image editor: grey circle ✕ on top, undo under it.
          Drawing state is shared with the parent view (same RegionStore),
          so closing preserves the region and the parent still shows it.
          Tap on the blurred backdrop (empty space around the image)
          closes too — but ONLY a tap that starts and ends on the overlay
          itself (onBackdropPointerUp); taps on the image, ✕ or undo
          never reach that rule. */}
      {fullscreenSnapshot && fullscreenId && (
        <div
          className="region-fullscreen-overlay"
          onPointerDown={onBackdropPointerDown}
          onPointerUp={onBackdropPointerUp}
          onPointerCancel={onBackdropPointerCancel}
        >
          <SpecRenderer
            spec={fullscreenSnapshot.spec}
            store={getRegionStore(fullscreenId)}
            onRegionChange={region => handleRegionChange(fullscreenId, region)}
            onOpenFullscreen={undefined}
            fullscreen
            onClose={closeFullscreen}
          />
        </div>
      )}
    </div>
  );
}

export default App;