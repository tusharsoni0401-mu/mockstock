import { useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "../useReducedMotion";

const COLORS = ["#4be39b", "#4c8dff", "#f2c14e", "#ff6b6b", "#ffffff"];

/**
 * Zero-dependency canvas confetti burst for the peak-end finale. Renders nothing
 * (and runs no rAF) under prefers-reduced-motion — the CSS gate can't stop a
 * canvas loop, so this is JS-gated.
 */
export function Confetti({ fire }: { fire: boolean }) {
  const reduced = usePrefersReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!fire || reduced) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;

    const parts = Array.from({ length: 120 }, () => ({
      x: (window.innerWidth / 2) * dpr,
      y: window.innerHeight * 0.35 * dpr,
      vx: (Math.random() - 0.5) * 14 * dpr,
      vy: (Math.random() * -10 - 4) * dpr,
      g: 0.35 * dpr,
      size: (4 + Math.random() * 4) * dpr,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    }));

    const MAX = 170;
    let frame = 0;
    const draw = () => {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const alpha = Math.max(0, 1 - frame / MAX);
      for (const p of parts) {
        p.vy += p.g;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.99;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      }
      if (frame < MAX) rafRef.current = requestAnimationFrame(draw);
    };
    rafRef.current = requestAnimationFrame(draw);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [fire, reduced]);

  if (!fire || reduced) return null;
  return <canvas ref={canvasRef} className="confetti-canvas" aria-hidden="true" />;
}
