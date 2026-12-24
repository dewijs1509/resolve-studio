import { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/playback';

function dbToNorm(db: number): number {
  if (!Number.isFinite(db) || db < -60) return 0;
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

/** Stereo peak/RMS meter driven by the live Web Audio graph. */
export function AudioMeter({ orientation = 'vertical', trackId, height = 110, width = 24, channels = 2, showScale = false, compact = false }: {
  orientation?: 'vertical' | 'horizontal'; trackId?: string; height?: number; width?: number; channels?: 1 | 2; showScale?: boolean; compact?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smooth = useRef<number[]>([0, 0]);
  const holdVal = useRef<number[]>([0, 0]);
  const holdAt = useRef<number[]>([0, 0]);
  useEffect(() => {
    let raf = 0; let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 32) return; last = now;
      const canvas = canvasRef.current; if (!canvas) return; const dpr = window.devicePixelRatio || 1;
      const W = width; const H = height;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      const ctx = canvas.getContext('2d'); if (!ctx) return; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const m = audioEngine.meters(); const vals = trackId ? (m.tracks[trackId] || [-Infinity, -Infinity]) : m.main;
      const scaleW = showScale ? 18 : 0;
      ctx.clearRect(0, 0, W, H);
      const barArea = orientation === 'vertical' ? { w: W - scaleW, h: H } : { w: W, h: H };
      if (!compact) { ctx.fillStyle = '#0a0c0f'; ctx.fillRect(0, 0, barArea.w, barArea.h); }
      const n = channels; const gap = n > 1 ? 2 : 0;
      const barW = (barArea.w - gap * (n - 1)) / n; const barH = (barArea.h - gap * (n - 1)) / n;
      for (let c = 0; c < n; c++) {
        const raw = Number.isFinite(vals[c]) ? vals[c]! : -Infinity; const normRaw = dbToNorm(raw);
        smooth.current[c] = normRaw > smooth.current[c] ? normRaw : smooth.current[c] * 0.9 + normRaw * 0.1;
        const v = smooth.current[c];
        if (v >= holdVal.current[c]) { holdVal.current[c] = v; holdAt.current[c] = now; }
        else if (now - holdAt.current[c] > 850) holdVal.current[c] = Math.max(v, holdVal.current[c] - 0.02);
        if (orientation === 'vertical') {
          const x = c * (barW + gap); const h = v * H; const y = H - h;
          const grad = ctx.createLinearGradient(0, H, 0, 0);
          grad.addColorStop(0, '#3ea66f'); grad.addColorStop(0.62, '#9fc44b'); grad.addColorStop(0.82, '#e6b83e'); grad.addColorStop(0.94, '#e05252');
          ctx.fillStyle = grad; ctx.fillRect(x, y, barW, h);
          ctx.fillStyle = holdVal.current[c] > 0.86 ? '#ff6b6b' : '#e9eef2'; ctx.fillRect(x, Math.max(0, H - holdVal.current[c] * H - 1), barW, 2);
        } else {
          const y = c * (barH + gap); const w = v * W;
          const grad = ctx.createLinearGradient(0, 0, W, 0);
          grad.addColorStop(0, '#3ea66f'); grad.addColorStop(0.62, '#9fc44b'); grad.addColorStop(0.82, '#e6b83e'); grad.addColorStop(0.94, '#e05252');
          ctx.fillStyle = grad; ctx.fillRect(0, y, w, barH);
          ctx.fillStyle = holdVal.current[c] > 0.86 ? '#ff6b6b' : '#e9eef2'; ctx.fillRect(Math.min(W - 2, holdVal.current[c] * W), y, 2, barH);
        }
      }
      if (showScale && orientation === 'vertical') {
        ctx.fillStyle = '#657080'; ctx.font = '8px "IBM Plex Mono", monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        for (const db of [0, -6, -12, -18, -24, -36, -48]) { const y = H - dbToNorm(db) * H; ctx.fillText(String(db), barArea.w + 2, Math.max(4, Math.min(H - 4, y))); }
      }
    };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
  }, [orientation, trackId, height, width, channels, showScale, compact]);
  return <canvas ref={canvasRef} className="audio-meter" style={{ width, height, display: 'block' }} aria-label="Audio level meter" />;
}
