// VoiceOverlay — full-screen mic feedback while the mic button is held.
//
// The whole panel dims + blurs behind a dark veil; in the centre a neon-blue
// electric waveform ripples across the screen, driven by the REAL mic level
// (a smoothed RMS + transient peak from the live analyser). Amplitude and
// glow scale with how loud you are, so a flat line means the mic is silent.
//
// The overlay owns its own canvas + rAF loop and receives a getter for the
// live AnalyserNode (created by App when capture starts). It never touches
// the audio graph itself.

import { useEffect, useRef } from 'react';

interface VoiceOverlayProps {
  /** Returns the live analyser for the current capture, or null before the
   *  mic stream is ready (overlay shows a "waiting" shimmer meanwhile). */
  getAnalyser: () => AnalyserNode | null;
  /** True when the voice gateway is offline — the overlay then draws a
   *  flat, sad "no signal" line instead of the electric waveform. */
  offline?: boolean;
}

const POINTS = 220;          // waveform sample count
const IDLE_LINE = 0.012;     // baseline shimmer when silent

export function VoiceOverlay({ getAnalyser, offline }: VoiceOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    let raf = 0;
    let smoothAmp = 0;      // smoothed RMS 0..1
    let smoothPeak = 0;     // fast attack / slow decay envelope
    let phase = 0;
    const buf = new Uint8Array(1024);

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.floor(window.innerWidth * dpr);
      canvas!.height = Math.floor(window.innerHeight * dpr);
      canvas!.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    function draw() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const g = ctx2d!;
      g.clearRect(0, 0, w, h);

      // ── read the live mic level ──────────────────────────────────────────
      const analyser = getAnalyser();
      let rms = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        rms = Math.sqrt(sum / buf.length);
      }
      // Gateway offline → no live mic at all: draw a flat, dead line with
      // a slow droop so it reads as "no signal" rather than "silent mic".
      if (offline) {
        const cx0 = w / 2;
        const cy0 = h / 2;
        g.save();
        g.globalAlpha = 0.5;
        g.strokeStyle = '#5a6470';
        g.lineWidth = 2;
        g.lineCap = 'round';
        g.setLineDash([6, 10]);
        g.beginPath();
        g.moveTo(cx0 - w / 2 + 40, cy0);
        g.lineTo(cx0 + w / 2 - 40, cy0);
        g.stroke();
        g.setLineDash([]);
        g.restore();
        // "no signal" label
        g.save();
        g.globalAlpha = 0.7;
        g.fillStyle = '#8a94a0';
        g.font = '600 15px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText('voice gateway offline — no signal', cx0, cy0 - 24);
        g.restore();
        raf = requestAnimationFrame(draw);
        return;
      }
      // Fast attack, slow decay — feels electric instead of laggy.
      smoothPeak = Math.max(rms * 3.2, smoothPeak * 0.92);
      smoothAmp += (Math.min(smoothPeak, 1) - smoothAmp) * 0.25;

      const amp = Math.max(smoothAmp, IDLE_LINE);
      const cx = w / 2;
      const cy = h / 2;
      const halfW = w / 2; // edge-to-edge: waveform spans the full screen width
      phase += 0.09 + smoothAmp * 0.06;

      // ── build the waveform: layered sines * envelope + mic jitter ───────
      const pts: Array<{ x: number; y: number; e: number }> = [];
      for (let i = 0; i <= POINTS; i++) {
        const t = i / POINTS;                       // 0..1 across screen
        const x = cx - halfW + t * halfW * 2;
        // Gentle taper so the wave stays visible but touches both edges.
        const window_ = 0.55 + 0.45 * Math.sin(Math.PI * t);
        const carrier =
          Math.sin(t * 22 + phase) * 0.55 +
          Math.sin(t * 9 - phase * 1.7) * 0.30 +
          Math.sin(t * 41 + phase * 0.6) * 0.15;
        const jitter = analyser
          ? ((buf[Math.floor(t * (buf.length - 1))] - 128) / 128) * 0.9
          : 0;
        const y = cy + (carrier + jitter) * window_ * amp * h * 0.30;
        pts.push({ x, y, e: window_ });
      }

      // ── draw: soft glow passes, then a hot white-blue core ──────────────
      const stroke = (width: number, color: string, blur: number, alpha: number) => {
        g.save();
        g.globalAlpha = alpha;
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.shadowColor = '#22d3ff';
        g.shadowBlur = blur;
        g.beginPath();
        pts.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
        g.stroke();
        g.restore();
      };

      const boost = 0.75 + smoothAmp * 1.6;
      stroke(9, '#0891b2', 30 * boost, 0.35);   // wide haze
      stroke(3.5, '#22d3ff', 18 * boost, 0.8);  // neon body
      stroke(1.4, '#e0feff', 8 * boost, 1);     // hot core

      // ── energy particles riding the loudest spots ───────────────────────
      if (smoothAmp > 0.18) {
        g.save();
        g.fillStyle = '#a5f3fc';
        g.shadowColor = '#22d3ff';
        g.shadowBlur = 18;
        const n = Math.floor(smoothAmp * 14);
        for (let k = 0; k < n; k++) {
          const p = pts[Math.floor(((Math.sin(phase * 3 + k * 7.3) + 1) / 2) * POINTS)];
          if (!p) continue;
          const r = 1.5 + smoothAmp * 3.5 * p.e;
          g.globalAlpha = 0.4 + smoothAmp * 0.5;
          g.beginPath();
          g.arc(p.x, p.y + (k % 2 ? -1 : 1) * (10 + smoothAmp * 30), r, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }

      raf = requestAnimationFrame(draw);
    }
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [getAnalyser]);

  return (
    <div className="voice-overlay" role="img" aria-label="Listening — speak now">
      <canvas ref={canvasRef} className="voice-overlay-canvas" />
    </div>
  );
}