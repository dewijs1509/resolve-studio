import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture, Camera, Check, ChevronRight, CircleSlash, Copy, Download, Eye, EyeOff, Grid2X2, Image as ImageIcon, Info, Layers, Plus, RotateCcw, SlidersHorizontal, Sparkles, SquareDashed, Target, Trash2, TriangleAlert, Upload, Wand2, X,
} from 'lucide-react';
import { useStore } from '../store';
import { ProgramMonitor, useCaptionsPref } from '../components/Viewer';
import { Timeline } from '../components/Timeline';
import { Badge, Button, EmptyState, IconButton, Panel, Select, Slider, Splitter, Toggle } from '../components/UI';
import { clamp, uid } from '../lib/time';
import { LUT_LOOKS } from '../lib/defaults';
import { combineGradeNodes, gradeIsNeutral, gradeShortLabel } from '../lib/grade';
import { getProgramCanvas, onProgramCanvas } from '../lib/playback';
import { EMPTY_LUT_SWATCH, getLut, lutIdFromRef, lutSwatch } from '../lib/luts';
import type { ClipTransition, Grade, GradeNode, GradeWindow, Project, TimelineClip } from '../types';

type PaletteTab = 'primaries' | 'wheels' | 'curves' | 'hdr' | 'window' | 'qualifier' | 'luts';
type ScopeKind = 'waveform' | 'parade' | 'vectorscope' | 'histogram';

/* ---------- Color wheel ---------- */
function ColorWheel({ label, values, onChange, scale = 0.4 }: { label: string; values: [number, number, number]; onChange: (v: [number, number, number]) => void; scale?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [r, g, b] = values; const nx = clamp(r / scale, -1, 1); const ny = clamp((b - g) / (2 * 0.866 * scale), -1, 1); const avg = (r + g + b) / 3;
  const setFromPointer = (clientX: number, clientY: number) => {
    const el = ref.current; if (!el) return; const rect = el.getBoundingClientRect(); const rad = rect.width / 2;
    let dx = (clientX - rect.left - rad) / rad; let dy = (clientY - rect.top - rad) / rad; const mag = Math.hypot(dx, dy); if (mag > 1) { dx /= mag; dy /= mag; }
    const rr = dx * scale; const gg = -0.5 * dx * scale - 0.866 * dy * scale; const bb = -0.5 * dx * scale + 0.866 * dy * scale;
    onChange([Number(rr.toFixed(3)), Number(gg.toFixed(3)), Number(bb.toFixed(3))]);
  };
  const setMaster = (m: number) => { const delta = m - avg; onChange([Number(clamp(r + delta, -0.6, 0.6).toFixed(3)), Number(clamp(g + delta, -0.6, 0.6).toFixed(3)), Number(clamp(b + delta, -0.6, 0.6).toFixed(3))]); };
  return (
    <div className="cwheel">
      <div className="cwheel-label"><span>{label}</span><button type="button" title={`Reset ${label}`} onClick={() => onChange([0, 0, 0])}><RotateCcw size={10} /></button></div>
      <div ref={ref} className="cwheel-disc" title={`Drag to balance ${label}. Double-click to reset.`}
        onDoubleClick={() => onChange([0, 0, 0])}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setFromPointer(e.clientX, e.clientY); }}
        onPointerMove={e => { if (e.buttons === 1) setFromPointer(e.clientX, e.clientY); }}>
        <span className="cwheel-cross-h" /><span className="cwheel-cross-v" /><span className="cwheel-center" />
        <span className="cwheel-handle" style={{ left: `${50 + nx * 42}%`, top: `${50 + ny * 42}%` }} />
      </div>
      <div className="cwheel-master"><input type="range" min={-0.4} max={0.4} step={0.005} value={avg} onChange={e => setMaster(Number(e.target.value))} title={`${label} master`} /><em>{avg >= 0 ? '+' : ''}{(avg * 100).toFixed(0)}</em></div>
    </div>
  );
}

/* ---------- Curves ---------- */
function masterCurveY(x: number, g: Grade): number {
  const s = x * x * (3 - 2 * x);
  const y = x + (g.contrast / 100) * 0.85 * (s - x) + (g.shadows / 100) * 0.24 * (1 - x) * (1 - x) + (g.highlights / 100) * 0.24 * x * x + g.exposure * 0.09 + ((g.whites - g.blacks) / 100) * 0.16 * (x - 0.35);
  return clamp(y, 0, 1);
}
function channelCurveY(x: number, g: Grade, ch: number): number {
  const y = x + g.lift[ch] * 1.35 * (1 - x) * (1 - x) + g.gamma[ch] * 1.9 * 4 * x * (1 - x) * 0.5 + g.gain[ch] * 1.25 * x * x;
  return clamp(y, 0, 1);
}
function CurveGraph({ grade, channel, onMaster, onChannel }: { grade: Grade; channel: 'master' | 0 | 1 | 2; onMaster: (patch: Partial<Grade>, key: string) => void; onChannel: (ch: number, kind: 'lift' | 'gamma' | 'gain', value: number) => void }) {
  const svgRef = useRef<SVGSVGElement | null>(null); const dragRef = useRef<{ index: number; startY: number; startVal: number; dy: number } | null>(null);
  const yAt = (x: number) => channel === 'master' ? masterCurveY(x, grade) : channelCurveY(x, grade, channel);
  const xs = [0.14, 0.5, 0.86];
  const path = useMemo(() => { const pts: string[] = []; for (let i = 0; i <= 40; i++) { const x = i / 40; pts.push(`${i === 0 ? 'M' : 'L'} ${(x * 100).toFixed(2)} ${((1 - yAt(x)) * 100).toFixed(2)}`); } return pts.join(' '); }, [grade, channel]);
  const color = channel === 'master' ? '#f3f5f8' : channel === 0 ? '#ff6b6b' : channel === 1 ? '#57d68a' : '#5b9cf5';
  const startDrag = (e: React.PointerEvent, index: number) => { e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); const masterKeys = ['shadows', 'contrast', 'highlights'] as const; const startVal = channel === 'master' ? grade[masterKeys[index]] / 100 : grade[['lift', 'gamma', 'gain'][index] as 'lift' | 'gamma' | 'gain'][channel ?? 0]; dragRef.current = { index, startY: e.clientY, startVal, dy: 0 }; };
  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current; if (!d) return; const rect = svgRef.current?.getBoundingClientRect(); if (!rect) return; const delta = (d.startY - e.clientY) / rect.height;
    if (channel === 'master') {
      const val = clamp((d.startVal + delta * 1.9) * 100, -100, 100); if (d.index === 0) onMaster({ shadows: Math.round(val) }, 'shadows'); else if (d.index === 1) onMaster({ contrast: Math.round(val) }, 'contrast'); else onMaster({ highlights: Math.round(val) }, 'highlights');
    } else {
      const kind = (['lift', 'gamma', 'gain'] as const)[d.index]; const val = clamp(d.startVal + delta * 1.2, -0.5, 0.5); onChannel(channel, kind, Number(val.toFixed(3)));
    }
  };
  const endDrag = () => { dragRef.current = null; };
  return (
    <div className="curve-wrap">
      <svg ref={svgRef} className="curve-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        {[0, 25, 50, 75, 100].map(v => <g key={v}><line x1={v} y1={0} x2={v} y2={100} className="curve-grid" /><line x1={0} y1={v} x2={100} y2={v} className="curve-grid" /></g>)}
        <line x1={0} y1={100} x2={100} y2={0} className="curve-identity" />
        <path d={path} fill="none" stroke={color} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
        {xs.map((x, i) => <circle key={i} cx={x * 100} cy={(1 - yAt(x)) * 100} r={2.6} fill="#14171c" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" className="curve-handle" onPointerDown={e => startDrag(e, i)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} />)}
      </svg>
      <div className="curve-axis"><span>Shadows 0</span><span>Input → Output</span><span>1.0 Highlights</span></div>
    </div>
  );
}

/* ---------- Scopes (computed from the live program canvas) ---------- */
function ScopesPanel() {
  const [kind, setKind] = useState<ScopeKind>('waveform'); const canvasRef = useRef<HTMLCanvasElement | null>(null); const [hasSignal, setHasSignal] = useState(false);
  useEffect(() => {
    let raf = 0; let last = 0;
    const draw = () => {
      const out = canvasRef.current; const src = getProgramCanvas(); const now = performance.now();
      if (out && now - last > 150) {
        last = now;
        if (!src || src.width < 2) { setHasSignal(false); } else {
          setHasSignal(true);
          const W = 360, H = 190; if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
          const octx = out.getContext('2d'); if (!octx) return;
          const sctx = src.getContext('2d', { willReadFrequently: true }); if (!sctx) return;
          let img: ImageData; try { img = sctx.getImageData(0, 0, src.width, src.height); } catch { setHasSignal(false); return; }
          const d = img.data; const sw = src.width, sh = src.height; const step = Math.max(2, Math.floor(Math.sqrt((sw * sh) / 26000)));
          octx.fillStyle = '#0a0c0f'; octx.fillRect(0, 0, W, H);
          if (kind === 'waveform' || kind === 'parade') {
            const channels = kind === 'waveform' ? [0] : [0, 1, 2]; const colW = kind === 'waveform' ? W : Math.floor(W / 3); const bins = kind === 'waveform' ? W : colW - 6; const hgt = H; const grids: Float32Array[] = channels.map(() => new Float32Array(bins * hgt));
            for (let y = 0; y < sh; y += step) for (let x = 0; x < sw; x += step) {
              const i = (y * sw + x) * 4; const offX = kind === 'waveform' ? 0 : 0;
              if (kind === 'waveform') { const luma = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; const xb = Math.min(bins - 1, Math.floor((x / sw) * bins)); const yb = Math.min(hgt - 1, Math.floor((1 - luma) * (hgt - 1))); grids[0][yb * bins + xb] += 1; }
              else { for (let c = 0; c < 3; c++) { const v = d[i + c] / 255; const xb = Math.min(bins - 1, Math.floor((x / sw) * bins)); const yb = Math.min(hgt - 1, Math.floor((1 - v) * (hgt - 1))); grids[c][yb * bins + xb] += 1; } }
              void offX;
            }
            channels.forEach((ch, gi) => {
              const x0 = kind === 'waveform' ? 0 : gi * colW + 3; const grid = grids[gi]; const id = octx.createImageData(bins, hgt); const base = kind === 'waveform' ? [130, 235, 170] : gi === 0 ? [255, 100, 100] : gi === 1 ? [100, 230, 135] : [110, 160, 255];
              for (let p = 0; p < grid.length; p++) { const n = grid[p]; if (!n) continue; const a = Math.min(1, Math.log1p(n) / 3.2); id.data[p * 4] = base[0]; id.data[p * 4 + 1] = base[1]; id.data[p * 4 + 2] = base[2]; id.data[p * 4 + 3] = Math.round(a * 235); }
              const tmp = document.createElement('canvas'); tmp.width = bins; tmp.height = hgt; tmp.getContext('2d')?.putImageData(id, 0, 0); octx.drawImage(tmp, x0, 0, bins, hgt);
            });
            if (kind === 'parade') { octx.fillStyle = '#1a1f26'; [1, 2].forEach(i => octx.fillRect(i * colW - 1, 0, 2, H)); }
          } else if (kind === 'vectorscope') {
            const N = 190; const grid = new Float32Array(N * N); const cx = N / 2, cy = N / 2; const rad = N * 0.46;
            for (let y = 0; y < sh; y += step) for (let x = 0; x < sw; x += step) { const i = (y * sw + x) * 4; const rr = d[i] / 255, gg = d[i + 1] / 255, bb = d[i + 2] / 255; const cb = -0.1687 * rr - 0.3313 * gg + 0.5 * bb; const cr = 0.5 * rr - 0.4187 * gg - 0.0813 * bb; const px = Math.round(cx + (cb / 0.5) * rad); const py = Math.round(cy - (cr / 0.5) * rad); if (px >= 0 && px < N && py >= 0 && py < N) grid[py * N + px] += 1; }
            octx.save(); octx.strokeStyle = '#2a303a'; octx.lineWidth = 1; octx.beginPath(); octx.arc(W / 2, H / 2, H * 0.44, 0, Math.PI * 2); octx.stroke(); octx.beginPath(); octx.moveTo(W / 2 - H * 0.44, H / 2); octx.lineTo(W / 2 + H * 0.44, H / 2); octx.moveTo(W / 2, H / 2 - H * 0.44); octx.lineTo(W / 2, H / 2 + H * 0.44); octx.stroke(); octx.restore();
            const id = octx.createImageData(N, N); for (let p = 0; p < grid.length; p++) { const n = grid[p]; if (!n) continue; id.data[p * 4] = 120; id.data[p * 4 + 1] = 245; id.data[p * 4 + 2] = 190; id.data[p * 4 + 3] = Math.round(Math.min(1, Math.log1p(n) / 2.6) * 240); }
            const tmp = document.createElement('canvas'); tmp.width = N; tmp.height = N; tmp.getContext('2d')?.putImageData(id, 0, 0); octx.drawImage(tmp, W / 2 - (H * 0.88) / 2, H / 2 - (H * 0.88) / 2, H * 0.88, H * 0.88);
            const targets: Array<[string, number, number, string]> = [['R', 0.5, -0.5, '#ff6b6b'], ['Yl', 0.32, -0.28, '#e8d45a'], ['G', -0.12, -0.5, '#67d98a'], ['Cy', -0.5, -0.14, '#5fd4e0'], ['B', -0.42, 0.36, '#6ea0ff'], ['Mg', 0.24, 0.42, '#e079e6']];
            octx.font = '600 9px Inter, sans-serif'; octx.textAlign = 'center'; octx.textBaseline = 'middle';
            for (const [nm, x, y, c] of targets) { const px = W / 2 + x * H * 0.44, py = H / 2 + y * H * 0.44; octx.fillStyle = c; octx.globalAlpha = 0.9; octx.fillText(nm, px, py); octx.globalAlpha = 1; }
            octx.fillStyle = 'rgba(255,255,255,.35)'; octx.font = '9px Inter, sans-serif'; octx.textAlign = 'left'; octx.fillText(`Cb / Cr · ${Math.round(sw)}×${Math.round(sh)} source`, 8, H - 8);
          } else {
            const bins = 128; const hr = new Float32Array(bins), hg = new Float32Array(bins), hb = new Float32Array(bins), hl = new Float32Array(bins); let max = 1;
            for (let y = 0; y < sh; y += step) for (let x = 0; x < sw; x += step) { const i = (y * sw + x) * 4; const rb = Math.min(bins - 1, Math.floor(d[i] / 256 * bins)); const gb = Math.min(bins - 1, Math.floor(d[i + 1] / 256 * bins)); const bb = Math.min(bins - 1, Math.floor(d[i + 2] / 256 * bins)); const lb = Math.min(bins - 1, Math.floor((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 256 * bins)); hr[rb]++; hg[gb]++; hb[bb]++; hl[lb]++; }
            max = Math.max(1, ...hr, ...hg, ...hb);
            const plot = (arr: Float32Array, color: string, fill = false) => { octx.beginPath(); arr.forEach((v, i) => { const x = (i / (bins - 1)) * W; const y = H - Math.log1p(v) / Math.log1p(max) * (H - 18) - 4; if (i === 0) octx.moveTo(x, y); else octx.lineTo(x, y); }); octx.strokeStyle = color; octx.lineWidth = 1.4; octx.stroke(); if (fill) { octx.lineTo(W, H); octx.lineTo(0, H); octx.closePath(); octx.fillStyle = `${color}22`; octx.fill(); } };
            const avg = new Float32Array(bins); for (let i = 0; i < bins; i++) avg[i] = hl[i]; plot(avg, '#c8d0da', true); plot(hr, '#ff6b6b'); plot(hg, '#57d68a'); plot(hb, '#5b9cf5');
            octx.fillStyle = 'rgba(255,255,255,.45)'; octx.font = '9px Inter, sans-serif'; octx.fillText('0', 5, H - 5); octx.textAlign = 'right'; octx.fillText('255', W - 5, H - 5);
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
  }, [kind]);
  const scopes: Array<[ScopeKind, string]> = [['waveform', 'Waveform'], ['parade', 'RGB Parade'], ['vectorscope', 'Vectorscope'], ['histogram', 'Histogram']];
  return (
    <div className="scopes-panel">
      <div className="scopes-tabs">{scopes.map(([id, label]) => <button key={id} type="button" className={kind === id ? 'active' : ''} onClick={() => setKind(id)}>{label}</button>)}</div>
      <div className="scope-canvas-wrap"><canvas ref={canvasRef} width={360} height={190} className="scope-canvas" />{!hasSignal && <div className="scope-empty">No picture at the playhead</div>}</div>
      <div className="scopes-foot"><span>{kind === 'waveform' ? 'Luma · 0–100 IRE' : kind === 'parade' ? 'R · G · B channels' : kind === 'vectorscope' ? 'Cb / Cr chroma plot' : 'RGB + luma distribution'}</span><span>Live from Program canvas</span></div>
    </div>
  );
}

function Palette({ clip, node, tab, setTab }: { clip: TimelineClip; node: GradeNode; tab: PaletteTab; setTab: (t: PaletteTab) => void }) {
  const st = useStore.getState(); const g = node.grade; const nodeId = node.id; const clipId = clip.id;
  const patch = (p: Partial<Grade>, key: string) => useStore.getState().updateClipGrade(clipId, nodeId, p, `grade:${clipId}:${nodeId}:${key}`);
  const setArr = (field: 'lift' | 'gamma' | 'gain', value: [number, number, number], key: string) => patch({ [field]: value } as Partial<Grade>, key);
  const setChannel = (ch: number, field: 'lift' | 'gamma' | 'gain', value: number) => { const arr = [...g[field]] as [number, number, number]; arr[ch] = Number(value.toFixed(3)); patch({ [field]: arr } as Partial<Grade>, `${field}${ch}`); };
  const [curveCh, setCurveCh] = useState<'master' | 0 | 1 | 2>('master');
  const luts = useStore(s => s.luts);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false); const [exporting, setExporting] = useState(false);
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    setImporting(true); try { await useStore.getState().importLutFile(f); } finally { setImporting(false); }
  };
  const onExportGrade = async () => {
    useStore.getState().selectClip(clipId); useStore.getState().setActiveGradeNode(nodeId);
    setExporting(true); try { await useStore.getState().exportActiveGradeLut({ size: 33 }); } finally { setExporting(false); }
  };
  const setWindow = (p: Partial<GradeWindow>, key: string) => patch({ window: { ...g.window, ...p } }, `win-${key}`);
  const tabs: Array<[PaletteTab, string]> = [['primaries', 'Primaries'], ['wheels', 'Wheels'], ['curves', 'Curves'], ['hdr', 'HDR'], ['window', 'Window'], ['qualifier', 'Qualifier'], ['luts', 'LUTs']];
  return (
    <div className="color-palette">
      <div className="color-palette-tabs">{tabs.map(([id, label]) => <button key={id} type="button" className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>)}</div>
      <div className="color-palette-body">
        {tab === 'primaries' && (
          <div className="palette-stack">
            <div className="palette-head"><span className="palette-head-title">Primary Wheels & Bars</span><Button size="xs" variant="ghost" icon={<RotateCcw size={11} />} onClick={() => { useStore.getState().resetGradeNode(clipId, nodeId); useStore.getState().toast(`${node.name} reset to neutral.`, 'info'); }}>Reset Node</Button></div>
            <div className="slider-grid two">
              <Slider label="Temperature" value={g.temperature} min={-100} max={100} onChange={v => patch({ temperature: v }, 'temperature')} defaultValue={0} />
              <Slider label="Tint" value={g.tint} min={-100} max={100} onChange={v => patch({ tint: v }, 'tint')} defaultValue={0} />
              <Slider label="Exposure" value={g.exposure} min={-3} max={3} step={0.01} unit=" EV" onChange={v => patch({ exposure: v }, 'exposure')} defaultValue={0} digits={2} />
              <Slider label="Contrast" value={g.contrast} min={-100} max={100} onChange={v => patch({ contrast: v }, 'contrast')} defaultValue={0} />
              <Slider label="Highlights" value={g.highlights} min={-100} max={100} onChange={v => patch({ highlights: v }, 'highlights')} defaultValue={0} />
              <Slider label="Shadows" value={g.shadows} min={-100} max={100} onChange={v => patch({ shadows: v }, 'shadows')} defaultValue={0} />
              <Slider label="Whites" value={g.whites} min={-100} max={100} onChange={v => patch({ whites: v }, 'whites')} defaultValue={0} />
              <Slider label="Blacks" value={g.blacks} min={-100} max={100} onChange={v => patch({ blacks: v }, 'blacks')} defaultValue={0} />
              <Slider label="Saturation" value={g.saturation} min={-100} max={100} onChange={v => patch({ saturation: v }, 'saturation')} defaultValue={0} />
              <Slider label="Vibrance" value={g.vibrance} min={-100} max={100} onChange={v => patch({ vibrance: v }, 'vibrance')} defaultValue={0} />
              <Slider label="Hue" value={g.hue} min={-180} max={180} unit="°" onChange={v => patch({ hue: v }, 'hue')} defaultValue={0} />
            </div>
            <div className="palette-note"><Info size={13} /><span>All controls act on <b>{node.name}</b> of “{clip.name}”. Values are stored per node and combined down the node chain.</span></div>
          </div>
        )}
        {tab === 'wheels' && (
          <div className="palette-stack">
            <div className="palette-head"><span className="palette-head-title">Lift · Gamma · Gain</span><Badge tone="accent">PRIMARY</Badge></div>
            <div className="wheel-row">
              <ColorWheel label="Lift" values={g.lift} scale={0.4} onChange={v => setArr('lift', v, 'lift')} />
              <ColorWheel label="Gamma" values={g.gamma} scale={0.4} onChange={v => setArr('gamma', v, 'gamma')} />
              <ColorWheel label="Gain" values={g.gain} scale={0.45} onChange={v => setArr('gain', v, 'gain')} />
            </div>
            <div className="wheel-note"><b>Lift</b> shifts shadows · <b>Gamma</b> moves midtones · <b>Gain</b> scales highlights. Drag inside a wheel; the small slider under each wheel is its master level. Double-click a wheel to reset.</div>
            <div className="palette-head" style={{ marginTop: 4 }}><span className="palette-head-title">Log Wheels</span><Badge tone="default">MAPPED</Badge></div>
            <div className="wheel-row">
              <ColorWheel label="Shadow" values={g.lift} scale={0.4} onChange={v => setArr('lift', v, 'log-shadow')} />
              <ColorWheel label="Midtone" values={g.gamma} scale={0.4} onChange={v => setArr('gamma', v, 'log-mid')} />
              <ColorWheel label="Highlight" values={g.gain} scale={0.45} onChange={v => setArr('gain', v, 'log-high')} />
            </div>
            <div className="palette-note"><Info size={13} /><span>Log wheels share the Lift / Gamma / Gain balance of the active node. A separate log-space transfer function is not implemented; timeline colour science is {clip ? 'Rec.709 working space' : 'Rec.709'}.</span></div>
          </div>
        )}
        {tab === 'curves' && (
          <div className="palette-stack">
            <div className="palette-head"><span className="palette-head-title">Tone & Channel Curves</span><Badge tone="accent">3 HANDLES</Badge></div>
            <div className="curve-tabs">{(['master', 0, 1, 2] as const).map(ch => <button key={String(ch)} type="button" className={`${curveCh === ch ? 'active' : ''} ch-${String(ch)}`} onClick={() => setCurveCh(ch)}>{ch === 'master' ? 'Master' : ch === 0 ? 'Red' : ch === 1 ? 'Green' : 'Blue'}</button>)}</div>
            <CurveGraph grade={g} channel={curveCh} onMaster={(p, key) => patch(p, key)} onChannel={(ch, field, value) => setChannel(ch, field, value)} />
            <div className="curve-readouts">
              {curveCh === 'master' ? <><span><em>Shadows</em><b>{g.shadows}</b></span><span><em>Contrast</em><b>{g.contrast}</b></span><span><em>Highlights</em><b>{g.highlights}</b></span></> : <><span><em>Lift</em><b>{g.lift[curveCh].toFixed(3)}</b></span><span><em>Gamma</em><b>{g.gamma[curveCh].toFixed(3)}</b></span><span><em>Gain</em><b>{g.gain[curveCh].toFixed(3)}</b></span></>}
            </div>
            <div className="palette-note"><Info size={13} /><span>Drag the three handles vertically. The Master curve drives Contrast, Shadows and Highlights; Red / Green / Blue curves drive that channel’s Lift, Gamma and Gain, so curves and wheels stay in sync. Curves are tone curves over the primary grade, not imported .cube curves.</span></div>
          </div>
        )}
        {tab === 'hdr' && (
          <div className="palette-stack">
            <div className="palette-head"><span className="palette-head-title">HDR Palette</span><Badge tone="yellow">TONE MAPPING</Badge></div>
            <div className="hdr-bars">
              <Slider label="HDR Exposure" value={g.exposure} min={-3} max={3} step={0.01} unit=" EV" onChange={v => patch({ exposure: v }, 'hdr-exp')} defaultValue={0} digits={2} />
              <Slider label="HDR Contrast" value={g.contrast} min={-100} max={100} onChange={v => patch({ contrast: v }, 'hdr-con')} defaultValue={0} />
              <Slider label="Highlight Rolloff" value={g.highlights} min={-100} max={100} onChange={v => patch({ highlights: v }, 'hdr-hi')} defaultValue={0} />
              <Slider label="Shadow Rolloff" value={g.shadows} min={-100} max={100} onChange={v => patch({ shadows: v }, 'hdr-sh')} defaultValue={0} />
              <Slider label="Specular Whites" value={g.whites} min={-100} max={100} onChange={v => patch({ whites: v }, 'hdr-wh')} defaultValue={0} />
              <Slider label="Black Point" value={g.blacks} min={-100} max={100} onChange={v => patch({ blacks: v }, 'hdr-bl')} defaultValue={0} />
              <Slider label="Colour Boost" value={g.saturation} min={-100} max={100} onChange={v => patch({ saturation: v }, 'hdr-sat')} defaultValue={0} />
              <Slider label="Vibrance" value={g.vibrance} min={-100} max={100} onChange={v => patch({ vibrance: v }, 'hdr-vib')} defaultValue={0} />
            </div>
            <div className="palette-note warn"><TriangleAlert size={13} /><span>HDR controls adjust the active node’s tone-mapping values inside the SDR Rec.709 pipeline. True HDR (PQ / HLG) colour management, wide-gamut output and HDR scopes are not implemented in this build.</span></div>
          </div>
        )}
        {tab === 'window' && (
          <div className="palette-stack">
            <div className="palette-head"><span className="palette-head-title">Power Window</span><Toggle compact checked={g.window.enabled} onChange={v => setWindow({ enabled: v }, 'enabled')} label={g.window.enabled ? 'On' : 'Off'} /></div>
            <div className="seg-inline window-shape">{(['ellipse', 'rectangle'] as const).map(shape => <button key={shape} type="button" className={g.window.shape === shape ? 'active' : ''} onClick={() => setWindow({ shape }, 'shape')}>{shape === 'ellipse' ? '◯ Ellipse' : '▭ Rectangle'}</button>)}<button type="button" className={g.window.invert ? 'active' : ''} onClick={() => setWindow({ invert: !g.window.invert }, 'invert')}>Invert</button></div>
            <Slider label="Center X" value={g.window.x} min={0} max={1} step={0.005} onChange={v => setWindow({ x: v }, 'x')} defaultValue={0.5} digits={3} disabled={!g.window.enabled} />
            <Slider label="Center Y" value={g.window.y} min={0} max={1} step={0.005} onChange={v => setWindow({ y: v }, 'y')} defaultValue={0.5} digits={3} disabled={!g.window.enabled} />
            <Slider label="Width" value={g.window.w} min={0.05} max={1.5} step={0.005} onChange={v => setWindow({ w: v }, 'w')} defaultValue={0.55} digits={3} disabled={!g.window.enabled} />
            <Slider label="Height" value={g.window.h} min={0.05} max={1.5} step={0.005} onChange={v => setWindow({ h: v }, 'h')} defaultValue={0.65} digits={3} disabled={!g.window.enabled} />
            <Slider label="Softness" value={g.window.feather} min={0} max={1} step={0.01} onChange={v => setWindow({ feather: v }, 'feather')} defaultValue={0.35} digits={2} disabled={!g.window.enabled} />
            <div className="palette-note"><Info size={13} /><span><b>Preview:</b> the window shapes the grade live in the Program viewer. <b>Export limit:</b> the FFmpeg renderer applies the node’s grade to the full frame without the window mask. Window tracking is not implemented — position keys manually.</span></div>
            <div className="palette-actions"><Button size="xs" variant="ghost" icon={<RotateCcw size={11} />} onClick={() => patch({ window: { enabled: true, shape: 'ellipse', x: 0.5, y: 0.5, w: 0.55, h: 0.65, feather: 0.35, invert: false } }, 'win-reset')}>Reset Window</Button></div>
          </div>
        )}
        {tab === 'qualifier' && (
          <div className="palette-stack">
            <div className="palette-head"><span className="palette-head-title">Qualifier</span><Badge tone="default">NOT IMPLEMENTED</Badge></div>
            <div className="fusion-note warn"><TriangleAlert size={14} /><div><strong>HSL qualifier & secondary keying are not available in this build</strong><span>There is no per-pixel qualifier stage in the preview or FFmpeg render pipeline, so this panel has no active controls. Use the primary wheels, curves and HDR palette for global grades, or the LUT looks for secondary-style colour separation.</span></div></div>
          </div>
        )}
        {tab === 'luts' && (() => {
          const activeRef = g.lut || 'none';
          const activeUserId = lutIdFromRef(activeRef);
          const activeUserLut = activeUserId ? luts.find(l => l.id === activeUserId) : null;
          const activeMissing = !!activeUserId && !activeUserLut;
          const removeActiveLut = () => { useStore.getState().selectClip(clipId); useStore.getState().setActiveGradeNode(nodeId); useStore.getState().removeLutFromActive(); };
          return (
            <div className="palette-stack">
              <div className="palette-head">
                <span className="palette-head-title">Color LUTs · .cube</span>
                <Button size="xs" variant="outline" icon={<Upload size={11} />} disabled={importing} onClick={() => fileRef.current?.click()}>{importing ? 'Importing…' : 'Import .cube'}</Button>
                <input ref={fileRef} className="lut-file-input" type="file" accept=".cube" onChange={onImportFile} aria-label="Import .cube LUT file" />
              </div>
              {activeUserLut && (
                <div className="lut-active-row"><Badge tone="purple">ACTIVE NODE</Badge><span className="lut-active-name" title={activeUserLut.fileName}>{activeUserLut.name}</span><Button size="xs" variant="ghost" onClick={removeActiveLut}>Remove LUT</Button></div>
              )}
              {activeMissing && (
                <div className="palette-note warn"><TriangleAlert size={13} /><span>The active node references a LUT that is not in the library (<b>{activeUserId}</b>). Re-import the .cube file or remove the link before exporting. <button type="button" onClick={removeActiveLut}>Remove missing LUT</button></span></div>
              )}
              {luts.length === 0 ? (
                <div className="lut-empty"><Upload size={16} /><strong>No imported LUTs</strong><span>Import a 1D or 3D .cube file (up to 20 MB). The server validates the header, domain and sample count before it is stored in the LUT library.</span></div>
              ) : (
                <div className="lut-grid">
                  {luts.map(l => {
                    const table = getLut(l.id); const sw = table ? lutSwatch(table) : EMPTY_LUT_SWATCH;
                    const active = activeRef === `user:${l.id}`;
                    return (
                      <div key={l.id} className={`lut-user-item ${active ? 'active' : ''}`}>
                        <button type="button" className={`lut-card ${active ? 'active' : ''}`} onClick={() => { useStore.getState().selectClip(clipId); useStore.getState().setActiveGradeNode(nodeId); void useStore.getState().applyUserLutToActive(l.id); }} title={`${l.title || l.name} — ${l.kind === '3d' ? `3D ${l.size}³ (${l.rows.toLocaleString()} samples)` : `1D ${l.size} samples`} — ${l.fileName}. Click to apply to ${node.name}.`}>
                          <span className="lut-swatch">{sw.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                          <span className="lut-text"><strong>{l.name}</strong><em>{l.kind === '3d' ? `3D ${l.size}³` : `1D ${l.size}`} · {Math.max(1, Math.round(l.bytes / 1024))} KB</em></span>
                          {active && <Check size={12} className="lut-check" />}
                        </button>
                        <button type="button" className="lut-del" title={`Delete “${l.name}” from the LUT library`} onClick={() => { void useStore.getState().deleteImportedLut(l.id); }}><Trash2 size={11} /></button>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="palette-note"><Info size={13} /><span>Imported .cube LUTs are linked to the active node (<b>grade.lut = user:id</b>), not baked: the preview samples them per pixel and FFmpeg renders them with <b>lut3d</b> or <b>lut1d</b>. Delete removes the file from the server library.</span></div>

              <div className="palette-head" style={{ marginTop: 4 }}><span className="palette-head-title">Export Active Node</span><Button size="xs" variant="outline" icon={<Download size={11} />} disabled={exporting} onClick={onExportGrade}>{exporting ? 'Baking…' : 'Export .cube'}</Button></div>
              <div className="palette-note"><Info size={13} /><span>Bakes the active node <b>{node.name}</b> of “{clip.name}” to a 33³ 3D .cube with the same FFmpeg grade chain the exporter uses (including a linked LUT), sampled through an identity RGB lattice and validated on the server.</span></div>

              <div className="palette-head" style={{ marginTop: 4 }}><span className="palette-head-title">Built-in Look LUTs</span><Button size="xs" variant="ghost" icon={<RotateCcw size={11} />} onClick={() => { useStore.getState().resetGradeNode(clipId, nodeId); useStore.getState().toast('Look removed. Node reset to neutral.', 'info'); }}>Remove Look</Button></div>
              <div className="lut-grid">
                {LUT_LOOKS.map(l => {
                  const active = g.lut === l.id;
                  return <button key={l.id} type="button" className={`lut-card ${active ? 'active' : ''}`} onClick={() => { useStore.getState().selectClip(clipId); useStore.getState().setActiveGradeNode(nodeId); useStore.getState().applyLutToActive(l.id); }} title={`${l.description} — replaces the active node grade with this baked look`}>
                    <span className="lut-swatch">{l.swatch.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                    <span className="lut-text"><strong>{l.name}</strong><em>{l.family}</em></span>
                    {active && <Check size={12} className="lut-check" />}
                  </button>;
                })}
              </div>
              <div className="palette-note"><Info size={13} /><span>Looks are baked into the active node’s real grade parameters (temperature, contrast, colour balance and so on), so they work identically in preview and export. A built-in look and an imported .cube can be combined on one node: the look adjusts the parameters, the .cube is applied after them.</span></div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

function NodeGraphPanel({ clip, activeNodeId }: { clip: TimelineClip; activeNodeId: string | null }) {
  const luts = useStore(s => s.luts);
  const setActive = (id: string) => useStore.getState().setActiveGradeNode(id);
  const remove = (id: string) => { if (clip.gradeNodes.length <= 1) { useStore.getState().toast('A clip needs at least one color node.', 'info'); return; } useStore.getState().removeGradeNode(clip.id, id); };
  const toggle = (id: string) => useStore.getState().mutate('Toggle Color Node', p => ({ ...p, clips: p.clips.map(c => c.id !== clip.id ? c : { ...c, gradeNodes: c.gradeNodes.map(n => n.id === id ? { ...n, enabled: !n.enabled } : n) }) }));
  return (
    <div className="color-nodes-panel">
      <div className="color-nodes-head"><div><Layers size={13} /><strong>Node Graph</strong><span>Serial chain · click a node to grade it</span></div><div className="color-nodes-actions"><Button size="xs" variant="outline" icon={<Plus size={11} />} onClick={() => { useStore.getState().selectClip(clip.id); useStore.getState().addGradeNode(clip.id); useStore.getState().toast('Serial node added and selected.', 'success'); }}>Add Node</Button></div></div>
      <div className="color-nodes-scroll">
        {clip.gradeNodes.map((n, i) => {
          const g = n.grade; const active = n.id === activeNodeId; const look = LUT_LOOKS.find(l => l.id === g.lut);
          const userId = lutIdFromRef(g.lut); const userLut = userId ? luts.find(l => l.id === userId) : null; const missingLut = !!userId && !userLut;
          const userTable = userId ? getLut(userId) : null; const sw = userTable ? lutSwatch(userTable) : EMPTY_LUT_SWATCH;
          return (
            <React.Fragment key={n.id}>
              <div className={`color-node ${active ? 'active' : ''} ${n.enabled ? '' : 'disabled'}`} onClick={() => setActive(n.id)} title={`${n.name} — click to make active`}>
                <div className="color-node-top"><span className="color-node-num">{String(i + 1).padStart(2, '0')}</span><strong>{n.name}</strong><button type="button" title={n.enabled ? 'Disable node' : 'Enable node'} onClick={e => { e.stopPropagation(); toggle(n.id); }}>{n.enabled ? <Eye size={11} /> : <EyeOff size={11} />}</button><button type="button" title="Delete node" disabled={clip.gradeNodes.length <= 1} onClick={e => { e.stopPropagation(); remove(n.id); }}><X size={11} /></button></div>
                <div className="color-node-body" style={{ background: look ? `linear-gradient(120deg, ${look.swatch[0]}, ${look.swatch[1]} 55%, ${look.swatch[2]})` : userId ? `linear-gradient(120deg, ${sw[0]}, ${sw[1]} 55%, ${sw[2]})` : 'linear-gradient(120deg, #1b222c, #252d3a)' }}><span>{gradeShortLabel(g)}</span></div>
                <div className="color-node-foot">{look && <Badge tone="purple">{look.name.split(' · ')[0]}</Badge>}{userLut && <Badge tone="purple">{userLut.name}</Badge>}{missingLut && <Badge tone="red">Missing LUT</Badge>}{g.window.enabled && <Badge tone="blue">Window</Badge>}{!n.enabled && <Badge tone="default">Bypassed</Badge>}</div>
              </div>
              {i < clip.gradeNodes.length - 1 && <span className="color-node-link"><ChevronRight size={14} /></span>}
            </React.Fragment>
          );
        })}
        <span className="color-node-end"><ChevronRight size={14} /><span className="color-out-pill">OUTPUT</span></span>
      </div>
    </div>
  );
}

function GalleryPanel({ clip }: { clip: TimelineClip }) {
  const stills = useStore(s => s.project?.gradeStills || []);
  const luts = useStore(s => s.luts);
  const capture = () => { const canvas = getProgramCanvas(); if (!canvas) { useStore.getState().toast('No Program viewer frame is available to capture. Move the playhead over a picture clip.', 'warning'); return; } let url = ''; try { url = canvas.toDataURL('image/jpeg', 0.72); } catch { useStore.getState().toast('Could not capture the viewer frame.', 'error'); return; } const name = window.prompt('Grade still name', `${clip.name} · Grade ${stills.length + 1}`); if (!name || !name.trim()) return; useStore.getState().captureGradeStill(name.trim(), url); useStore.getState().toast(`Still “${name.trim()}” saved to the Gallery.`, 'success'); };
  return (
    <div className="color-gallery-panel">
      <div className="color-gallery-head"><div><ImageIcon size={13} /><strong>Gallery</strong><span>{stills.length} still{stills.length === 1 ? '' : 's'}</span></div><Button size="xs" variant="outline" icon={<Camera size={11} />} onClick={capture}>Capture Still</Button></div>
      <div className="color-gallery-scroll">
        {stills.length === 0 && <div className="color-gallery-empty"><ImageIcon size={18} /><span>No stills. Capture the current graded frame to reuse its look on other clips.</span></div>}
        <div className="color-gallery-grid">
          {stills.map((s, i) => (
            <div key={s.id} className="gallery-card">
              <div className="gallery-thumb"><img src={s.thumbUrl} alt={s.name} />{i === 0 && <span className="gallery-badge">Hero</span>}</div>
              <div className="gallery-meta"><strong title={s.name}>{s.name}</strong><em>{s.clipName || 'Grade still'} · {s.grade.lut && s.grade.lut !== 'none' ? (LUT_LOOKS.find(l => l.id === s.grade.lut)?.name.split(' · ')[0] || (lutIdFromRef(s.grade.lut) ? (luts.find(l => l.id === lutIdFromRef(s.grade.lut))?.name || 'Missing LUT') : 'Look')) : gradeShortLabel(s.grade)}</em></div>
              <div className="gallery-actions"><Button size="xs" variant="outline" onClick={() => { useStore.getState().selectClip(clip.id); useStore.getState().applyGradeStill(s.id); useStore.getState().toast(`Applied “${s.name}” to ${clip.name}.`, 'success'); }}>Apply</Button><Button size="xs" variant="ghost" title="Delete still" onClick={() => useStore.getState().removeGradeStill(s.id)}><Trash2 size={11} /></Button></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ColorWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const selectedClipId = useStore(s => s.selectedClipId); const activeGradeNode = useStore(s => s.activeGradeNode); const luts = useStore(s => s.luts);
  const [tab, setTab] = useState<PaletteTab>('primaries'); const [plain, setPlain] = useState(false); const [colorBottom, setColorBottom] = useState(248); const [caps, toggleCaps] = useCaptionsPref();
  const clip = useMemo(() => { if (!project) return null; return project.clips.find(c => c.id === selectedClipId && c.kind === 'video') || project.clips.find(c => c.kind === 'video') || null; }, [project?.clips, selectedClipId]);
  const clipId = clip?.id || null;
  useEffect(() => {
    if (!clip) return; const st = useStore.getState(); const exists = clip.gradeNodes.some(n => n.id === st.activeGradeNode); if (!exists) { const fallback = clip.gradeNodes.find(n => n.id === clip.activeGradeNodeId) || clip.gradeNodes[0]; if (fallback) st.setActiveGradeNode(fallback.id); }
  }, [clipId, clip?.gradeNodes.length]);
  if (!project) return null;
  if (!clip) return (
    <div className="workspace ws-color empty-workspace"><EmptyState icon={<Aperture size={28} />} title="No picture clips to grade" text="Add video footage to the timeline, then return to Color to grade it with nodes, wheels, curves, windows, LUT looks and scopes." action={<Button variant="primary" onClick={() => useStore.getState().setWorkspace('media')}>Open Media</Button>} /></div>
  );
  const node = clip.gradeNodes.find(n => n.id === activeGradeNode) || clip.gradeNodes.find(n => n.id === clip.activeGradeNodeId) || clip.gradeNodes[0];
  const combined = combineGradeNodes(clip.gradeNodes); const look = LUT_LOOKS.find(l => l.id === (node?.grade.lut || 'none'));
  const activeLutId = lutIdFromRef(node?.grade.lut); const userLut = activeLutId ? luts.find(l => l.id === activeLutId) : null; const missingLut = !!activeLutId && !userLut;
  const fps = project.settings.fps;
  return (
    <div className="workspace ws-color">
      <div className="ws-color-top">
        <div className="ws-color-left" style={{ width: layout.colorLeft }}><Panel title="Color" icon={<Aperture size={13} />} className="color-panel" noPad>{node ? <Palette clip={clip} node={node} tab={tab} setTab={setTab} /> : <div className="settings-loading">No color node.</div>}</Panel></div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ colorLeft: clamp(layout.colorLeft + dx, 280, 470) })} />
        <div className="color-center">
          <div className="color-viewer-bar">
            <div className="color-clip-chip"><span className={`clip-dot kind-${clip.kind}`} /><strong>{clip.name}</strong><em>{clip.trackId} · {node?.name}</em>{look && <Badge tone="purple">{look.name}</Badge>}{userLut && <Badge tone="purple">{userLut.name}</Badge>}{missingLut && <Badge tone="red">Missing LUT</Badge>}{!gradeIsNeutral(combined) && !look && !activeLutId && <Badge tone="accent">{gradeShortLabel(combined)}</Badge>}</div>
            <div className="color-viewer-actions"><Toggle compact checked={caps} onChange={toggleCaps} label="Captions" /><Toggle compact checked={plain} onChange={setPlain} label="Hide overlays" /></div>
          </div>
          <div className="color-viewer-stage">
            <ProgramMonitor showCaptions={false} onToggleCaptions={toggleCaps} guides={false} label="COLOR · PROGRAM" className="color-program" overlay={plain ? undefined : <div className="color-ov-tag"><span>{node?.name} · {look ? look.name.split(' · ')[0] : userLut ? userLut.name : missingLut ? 'Missing LUT' : gradeShortLabel(node?.grade || combined)}</span>{node?.grade.window.enabled && <em>Window guide active in preview</em>}</div>} />
          </div>
          <div className="color-viewer-strip"><span><i className="dot-graded" />{clip.kind === 'video' ? 'Timeline clip' : 'Title'}</span><span>{clip.gradeNodes.length} node{clip.gradeNodes.length > 1 ? 's' : ''} · {clip.gradeNodes.filter(n => n.enabled).length} enabled</span><span>Preview uses the Program canvas; FFmpeg export is the reference.</span></div>
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ colorRight: clamp(layout.colorRight - dx, 250, 460) })} />
        <div className="ws-color-right" style={{ width: layout.colorRight }}>
          <Panel title="Video Scopes" icon={<Target size={13} />} className="scopes-panel-wrap" noPad><ScopesPanel /></Panel>
        </div>
      </div>
      <Splitter direction="horizontal" onDrag={dy => setColorBottom(clamp(colorBottom - dy, 190, 480))} />
      <div className="ws-color-bottom" style={{ height: colorBottom }}>
        <div className="color-bottom-nodes"><NodeGraphPanel clip={clip} activeNodeId={node?.id || null} /></div>
        <div className="color-bottom-gallery"><GalleryPanel clip={clip} /></div>
        <div className="color-bottom-timeline"><Timeline variant="edit" tracksMode="video" showToolbar={false} /></div>
      </div>
    </div>
  );
}
