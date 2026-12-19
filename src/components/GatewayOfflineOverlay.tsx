// GatewayOfflineOverlay — full-screen "no signal" feedback when the mic is
// pressed while the voice gateway is down.
//
// NO waveform — there is no mic level to draw when the gateway is offline.
// Just the dark veil (the panel behind goes grey/black & white via CSS) and
// a black & white caption in the centre: the voice gateway is unreachable.
//
// The parent controls WHEN it disappears (press = show, release = hide),
// same as the live overlay. Pure canvas + rAF, no props.

import { useEffect, useRef } from 'react';

export function GatewayOfflineOverlay() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;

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
      const g = ctx!;
      // Transparent canvas — the grey panel shows through the CSS veil.
      g.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const t = performance.now() / 1000;

      // ── radar sweep: a rotating beam scanning for the gateway ────────────
      const sweep = (t * 1.6) % (Math.PI * 2);
      const R = Math.min(w, h) * 0.22;
      g.save();
      g.translate(cx, cy);
      // concentric rings
      g.strokeStyle = 'rgba(232, 232, 232, 0.25)';
      g.lineWidth = 1;
      for (let r = 1; r <= 3; r++) {
        g.beginPath();
        g.arc(0, 0, (R * r) / 3, 0, Math.PI * 2);
        g.stroke();
      }
      // the beam: a fading wedge
      const grad = g.createConicGradient
        ? g.createConicGradient(sweep - 0.9, 0, 0)
        : null;
      if (grad) {
        grad.addColorStop(0, 'rgba(232, 232, 232, 0)');
        grad.addColorStop(0.12, 'rgba(232, 232, 232, 0.35)');
        grad.addColorStop(0.13, 'rgba(232, 232, 232, 0)');
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, R, 0, Math.PI * 2);
        g.fill();
      }
      // beam line
      g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(sweep) * R, Math.sin(sweep) * R);
      g.stroke();
      // blips: faint dots that light up as the beam passes
      g.fillStyle = 'rgba(255, 255, 255, 0.5)';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.7;
        const rr = R * (0.4 + 0.5 * ((i * 37) % 10) / 10);
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        // light up when the beam is near this angle
        let d = Math.abs(((sweep - a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        const glow = Math.max(0, 1 - d / 0.8);
        g.globalAlpha = 0.15 + glow * 0.85;
        g.beginPath();
        g.arc(x, y, 3 + glow * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.restore();

      // ── centre caption: black & white, we are offline ────────────────────
      g.save();
      g.textAlign = 'center';
      g.fillStyle = '#ffffff';
      g.shadowColor = '#000000';
      g.shadowBlur = 10;
      g.font = '700 24px system-ui, sans-serif';
      g.fillText('SEARCHING FOR SIGNAL…', cx, cy + R + 40);
      g.font = '500 14px system-ui, sans-serif';
      g.fillStyle = '#e8e8e8';
      g.fillText('squid-voice-gateway is offline — keep holding to search', cx, cy + R + 66);
      g.restore();

      raf = requestAnimationFrame(draw);
    }
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div className="gateway-offline-overlay" role="img" aria-label="Voice gateway offline">
      <canvas ref={canvasRef} className="gateway-offline-canvas" />
    </div>
  );
}