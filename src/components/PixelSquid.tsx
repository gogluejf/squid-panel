// PixelSquid — ambient background for the empty panel.
//
// The 30×30 pixel squid from the Squid-OS website hero animation
// (website/hero.js), redrawn here as a calm, permanent backdrop: centred,
// ~50% of the panel height, turquoise tint, with subtle electric sparkle —
// random pixels flash brighter, occasional RGB-split ghosts and row tears.
// No text, no timeline: it just lives behind the panel until specs arrive.

import { useEffect, useRef } from 'react';

// 30×30 sprite extracted from the original 8-bit artwork (same as website).
const SPRITE = [
  '000000000000000000000000000000','000000000000000000000000000000','000000000000000000000000000000',
  '000000000000011110000000000000','000000000001100001100000000000','000000000010000000010000000000',
  '000000000100000011001000000000','000000000100000011001000000000','000000001000000000100100000000',
  '000000001000000000000100000000','000000001000010010000100000000','000000001000010010000100000000',
  '000000000110000000011000000000','000000000002211112200000000000','000000000000000000000000000000',
  '000000000000011110000000000000','000000000001111111100000000000','000000000011111111110000000000',
  '000000000010011001011000000000','000000000011001001001000000000','000000000001001101001100000000',
  '000000000001001101001100000000','000000000010001001001000000000','000000000100100100000100000000',
  '000000000011001000001000000000','000000000000000000010000000000','000000000000000000000000000000',
  '000000000000000000000000000000','000000000000000000000000000000','000000000000000000000000000000'
];
const SBOX = { x: 8, y: 3, w: 16, h: 23 };

// Palette — one hue off the ocean background (#06121f → #0b2036), so the
// squid blends in and only reads as a subtle silhouette.
const BODY = '#1d4a5e';
const DARK = '#153a4c';
const SPARK = '#3d7d96';
const SPARK_BRIGHT = '#5a9db8';
const GHOST_R = 'rgba(224,64,80,0.35)';
const GHOST_B = 'rgba(64,160,216,0.35)';

export function PixelSquid() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let W = 0, H = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas!.parentElement?.clientWidth ?? window.innerWidth;
      H = window.innerHeight;
      canvas!.width = Math.floor(W * dpr);
      canvas!.height = Math.floor(H * dpr);
      canvas!.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    // Pixel cells to sparkle: {row, col, until, bright}
    type Spark = { row: number; col: number; until: number; bright: boolean };
    let sparks: Spark[] = [];
    let nextSparkAt = 0;
    let ghostUntil = 0;
    let ghostRow = -1;
    let nextGhostAt = 0;

    function draw(px: number, py: number, cell: number, alpha: number, now: number) {
      ctx.globalAlpha = alpha;
      for (let y = SBOX.y; y < SBOX.y + SBOX.h; y++) {
        // Occasional row tear during a ghost event.
        const dx = (now < ghostUntil && y === ghostRow)
          ? (Math.random() * 2 - 1) * cell * 3 : 0;
        const row = SPRITE[y];
        for (let x = SBOX.x; x < SBOX.x + SBOX.w; x++) {
          const v = row[x];
          if (v === '0') continue;
          // Base colour, or brightened while this pixel is sparkling.
          const sp = sparks.find(s => s.row === y && s.col === x && s.until > now);
          let color = v === '1' ? BODY : DARK;
          if (sp && sp.bright) color = SPARK_BRIGHT;
          else if (sp) color = SPARK;
          ctx.fillStyle = color;
          ctx.fillRect(px + (x - SBOX.x) * cell + dx, py + (y - SBOX.y) * cell, cell + 0.5, cell + 0.5);
        }
      }
      // RGB-split ghosts while an event is active.
      if (now < ghostUntil && Math.random() < 0.6) {
        ctx.globalAlpha = alpha * 0.4;
        ctx.fillStyle = GHOST_R;
        for (let y = SBOX.y; y < SBOX.y + SBOX.h; y += 2) {
          const row = SPRITE[y];
          for (let x = SBOX.x; x < SBOX.x + SBOX.w; x += 2) {
            if (row[x] !== '0') {
              ctx.fillRect(px - 4 + (x - SBOX.x) * cell, py + (y - SBOX.y) * cell, cell, cell);
              ctx.fillStyle = GHOST_B;
              ctx.fillRect(px + 4 + (x - SBOX.x) * cell, py + (y - SBOX.y) * cell, cell, cell);
            }
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    function frame(now: number) {
      ctx.clearRect(0, 0, W, H);

      // Squid centred, ~37% of panel height (50% reduced by a quarter).
      const cell = (H * 0.375) / SBOX.h;
      const px = (W - SBOX.w * cell) / 2;
      const py = (H - SBOX.h * cell) / 2;

      // Schedule sparkles: a few pixels flash, then fade.
      if (now > nextSparkAt) {
        nextSparkAt = now + 120 + Math.random() * 400;
        for (let k = 0; k < 3 + Math.floor(Math.random() * 5); k++) {
          const y = SBOX.y + Math.floor(Math.random() * SBOX.h);
          const x = SBOX.x + Math.floor(Math.random() * SBOX.w);
          if (SPRITE[y][x] !== '0') {
            sparks.push({ row: y, col: x, until: now + 150 + Math.random() * 500, bright: Math.random() < 0.4 });
          }
        }
        if (sparks.length > 60) sparks = sparks.slice(-40);
      }

      // Occasional electric glitch: RGB ghosts + a torn row.
      if (now > nextGhostAt) {
        nextGhostAt = now + 1500 + Math.random() * 3500;
        ghostUntil = now + 140;
        ghostRow = SBOX.y + Math.floor(Math.random() * SBOX.h);
      }

      // Gentle breathing alpha so it feels alive even when quiet.
      const breath = 0.55 + 0.15 * Math.sin(now / 900);
      draw(px, py, cell, breath, now);

      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="pixel-squid" aria-hidden="true" />;
}