import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight, ArrowRightLeft, Eye, EyeOff, Flag, Link2, Lock, LockOpen, Magnet, Maximize, MousePointer2, Scissors,
  SlidersHorizontal, Sparkles, SquareDashed, Trash2, Unlock, Volume2, VolumeX, ZoomIn, ZoomOut, Copy, Palette, Workflow, Plus, X,
} from 'lucide-react';
import { useStore } from '../store';
import type { Project, TimelineClip, ToolMode, Track } from '../types';
import { CLIP_COLORS, MARKER_COLORS, RESOLVE_ORANGE } from '../lib/defaults';
import { clipAlphaAt, clipEnd, getClip, linkedIds, moveClip, rollEdge, slideClip, slipClip, snapFrame, timelineEnd, trimEdge } from '../lib/edit';
import { combineGradeNodes, gradeIsNeutral } from '../lib/grade';
import { clamp, timecode } from '../lib/time';
import { IconButton, Select } from './UI';
import { AudioMeter } from './AudioMeter';

function hashStr(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function Waveform({ seed, dense }: { seed: string; dense?: boolean }) {
  const bars = useMemo(() => {
    let a = hashStr(seed) || 1; const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    const n = dense ? 96 : 72; const arr: Array<{ x: number; h: number }> = [];
    let env = 0.5;
    for (let i = 0; i < n; i++) { const t = i / n; const mac = 0.45 + 0.35 * Math.sin(t * 9 + (seed.length % 5)) + 0.2 * Math.sin(t * 27 + 1.3); env = env * 0.65 + (0.4 + rnd() * 0.6) * 0.35; const h = clamp((0.12 + 0.88 * Math.abs(mac) * env) * (0.55 + rnd() * 0.45), 0.06, 1); arr.push({ x: i, h }); }
    return arr;
  }, [seed, dense]);
  return (
    <svg className="clip-wave" viewBox="0 0 72 30" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((b, i) => <rect key={i} x={b.x} y={15 - b.h * 13} width={0.56} height={b.h * 26} rx={0.2} />)}
    </svg>
  );
}

function ToolbarTc({ fps }: { fps: number }) {
  const playhead = useStore(s => s.playhead);
  return <span className="tl-tc">{timecode(playhead, fps)}</span>;
}

function PlayheadLine({ fps, zoom, height }: { fps: number; zoom: number; height: number }) {
  const playhead = useStore(s => s.playhead);
  const x = (playhead / fps) * zoom;
  return (
    <div className="tl-playhead" style={{ transform: `translateX(${x}px)`, height }}>
      <div className="tl-playhead-head" />
    </div>
  );
}

const TOOL_DEFS: Array<{ id: ToolMode; label: string; short: string; icon: React.ReactNode; title: string }> = [
  { id: 'select', label: 'Select', short: 'A', icon: <MousePointer2 size={13} />, title: 'Selection tool (A) — drag clips, drag edges to trim' },
  { id: 'blade', label: 'Blade', short: 'B', icon: <Scissors size={13} />, title: 'Blade tool (B) — click a clip to split it' },
  { id: 'trim', label: 'Trim', short: 'T', icon: <ArrowLeftRight size={13} />, title: 'Trim tool (T) — drag an edit point, leaving a gap' },
  { id: 'ripple', label: 'Ripple', short: 'R', icon: <ArrowRightLeft size={13} />, title: 'Ripple trim (R) — drag an edit point and close the gap' },
  { id: 'roll', label: 'Roll', short: 'G', icon: <SlidersHorizontal size={13} />, title: 'Roll tool (G) — move an edit point between two adjacent clips' },
  { id: 'slip', label: 'Slip', short: 'Y', icon: <SquareDashed size={13} />, title: 'Slip tool (Y) — change the source range without moving the clip' },
  { id: 'slide', label: 'Slide', short: 'U', icon: <ArrowLeftRight size={13} />, title: 'Slide tool (U) — move a clip and adjust its neighbours' },
];

export type TimelineVariant = 'edit' | 'cut' | 'fairlight';

export function Timeline({ variant = 'edit', tracksMode = 'all', className = '', showToolbar = true }: {
  variant?: TimelineVariant; tracksMode?: 'all' | 'audio' | 'video'; className?: string; showToolbar?: boolean;
}) {
  const project = useStore(s => s.project);
  const zoom = useStore(s => s.layout.timelineZoom);
  const tool = useStore(s => s.tool); const snapping = useStore(s => s.snapping); const linked = useStore(s => s.linkedSelection);
  const selectedClipId = useStore(s => s.selectedClipId); const selectedClipIds = useStore(s => s.selectedClipIds);
  const inPoint = useStore(s => s.inPoint); const outPoint = useStore(s => s.outPoint);
  const setLayout = useStore(s => s.setLayout);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const headersRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportW, setViewportW] = useState(900);
  const [dragInfo, setDragInfo] = useState<string | null>(null);
  const [snapX, setSnapX] = useState<number | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const dragRef = useRef<{ active: boolean }>({ active: false });

  const fps = project?.settings.fps || 24;
  const H_RULER = 26;
  const tracks = useMemo(() => (project?.tracks || []).filter(t => tracksMode === 'audio' ? t.kind === 'audio' : tracksMode === 'video' ? t.kind === 'video' : true), [project?.tracks, tracksMode]);
  const laneH = (t: Track) => (t.kind === 'video' ? 52 : tracksMode === 'audio' ? 72 : 46);
  const lanesHeight = tracks.reduce((s, t) => s + laneH(t), 0);
  const contentHeight = H_RULER + lanesHeight;
  const endFrame = project ? timelineEnd(project) : 0;
  const contentW = Math.max(viewportW, (Math.max(endFrame / fps, 2) + 4) * zoom);

  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setViewportW(Math.max(200, el.clientWidth))); ro.observe(el);
    setViewportW(Math.max(200, el.clientWidth)); return () => ro.disconnect();
  }, []);

  // Zoom with Ctrl/Cmd + wheel.
  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault();
      const cur = useStore.getState().layout.timelineZoom; const next = clamp(cur * (e.deltaY > 0 ? 0.9 : 1.1), 12, 320);
      useStore.getState().setLayout({ timelineZoom: Math.round(next) });
    };
    el.addEventListener('wheel', onWheel, { passive: false }); return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Follow the playhead during playback.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const st = useStore.getState(); if (!st.isPlaying || dragRef.current.active) return; const sc = scrollRef.current; if (!sc) return;
      const x = (st.playhead / fps) * zoom; const left = sc.scrollLeft; const right = left + sc.clientWidth - 120;
      if (x > right) sc.scrollLeft = x - 80; else if (x < left) sc.scrollLeft = Math.max(0, x - 80);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [fps, zoom]);

  useEffect(() => {
    if (!ctxMenu) return; const close = () => setCtxMenu(null); window.addEventListener('pointerdown', close); return () => window.removeEventListener('pointerdown', close);
  }, [ctxMenu]);

  const updateTrack = (trackId: string, patch: Partial<Track>) => {
    useStore.getState().mutate('Track Setting', p => ({ ...p, tracks: p.tracks.map(t => t.id === trackId ? { ...t, ...patch } : t) }));
  };

  const frameFromClientX = useCallback((clientX: number): number => {
    const rect = contentRef.current?.getBoundingClientRect(); if (!rect) return 0;
    return ((clientX - rect.left) / zoom) * fps;
  }, [zoom, fps]);

  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.currentTarget as HTMLElement; target.setPointerCapture?.(e.pointerId);
    const apply = (clientX: number) => useStore.getState().setPlayhead(Math.max(0, Math.round(frameFromClientX(clientX))));
    apply(e.clientX);
    const move = (ev: PointerEvent) => apply(ev.clientX);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const commenceDrag = (e: React.PointerEvent, clip: TimelineClip, kind: 'move' | 'trim' | 'roll' | 'slip' | 'slide', side?: 'left' | 'right') => {
    if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
    const store = useStore.getState(); const origin = store.project!; const track = origin.tracks.find(t => t.id === clip.trackId);
    if (clip.locked || track?.locked) { store.toast('The clip or track is locked. Unlock it in the track header to edit.', 'warning'); return; }
    if (kind === 'move' && useStore.getState().tool === 'blade') {
      store.selectClip(clip.id); const pointerFrame = Math.max(0, Math.round(frameFromClientX(e.clientX))); store.splitClipAt(clip.id, pointerFrame); return;
    }
    store.selectClip(clip.id, { additive: e.shiftKey });
    const zoomAtStart = store.layout.timelineZoom; const startX = e.clientX; const startY = e.clientY; const startPointerFrame = frameFromClientX(e.clientX);
    const originPlayhead = store.playhead; const toolAtStart = store.tool;
    const excludeIds = kind === 'trim' || kind === 'roll' ? linkedIds(origin, clip) : linkedIds(origin, clip);
    const thresholdFrames = (9 / zoomAtStart) * fps;
    store.beginTxn(); dragRef.current.active = true;
    let moved = false; let lastCandidate: Project | null = null; let lastInfo: string | null = null; let lastSnap: number | null = null; let blocked: string | null = null;
    const label = kind === 'move' ? 'Move Clip' : kind === 'trim' ? (toolAtStart === 'ripple' ? 'Ripple Trim' : 'Trim Clip') : kind === 'roll' ? 'Roll Edit' : kind === 'slip' ? 'Slip Clip' : 'Slide Clip';

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return; moved = true;
      let candidate: Project = origin; let info = ''; let snapAt: number | null = null;
      if (kind === 'move') {
        const delta = Math.round((frameFromClientX(ev.clientX) - startPointerFrame));
        let targetTrackId = clip.trackId;
        const under = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null; const lane = under?.closest('[data-track-id]') as HTMLElement | null;
        if (lane) { const tid = lane.dataset.trackId!; const tt = origin.tracks.find(t => t.id === tid); if (tt && (tt.kind === 'audio') === (clip.kind === 'audio') && tracksMode === 'all') targetTrackId = tid; }
        const rawStart = Math.max(0, clip.start + delta);
        const sn = snapping ? snapFrame(origin, rawStart, thresholdFrames, originPlayhead, excludeIds) : { frame: rawStart, snapped: false };
        const target = Math.max(0, Math.round(sn.frame));
        const res = moveClip(origin, clip.id, targetTrackId, target, true, true);
        if (res.blocked) blocked = res.blocked; candidate = res.project;
        snapAt = sn.snapped ? (target / fps) * zoomAtStart : null;
        info = `Move · ${timecode(target, fps)}${targetTrackId !== clip.trackId ? ` → ${targetTrackId}` : ''}${sn.snapped ? ' · SNAP' : ''}`;
      } else if (kind === 'trim') {
        const ripple = toolAtStart === 'ripple' || ev.altKey;
        const pointerFrame = Math.round(frameFromClientX(ev.clientX));
        const sn = snapping ? snapFrame(origin, pointerFrame, thresholdFrames, originPlayhead, excludeIds) : { frame: pointerFrame, snapped: false };
        candidate = trimEdge(origin, clip.id, side!, sn.frame, ripple);
        snapAt = sn.snapped ? (sn.frame / fps) * zoomAtStart : null;
        const dur = candidate.clips.find(c => c.id === clip.id)?.duration ?? clip.duration;
        info = `${ripple ? 'Ripple Trim' : 'Trim'} ${side === 'left' ? 'In' : 'Out'} · Duration ${timecode(dur, fps)}${sn.snapped ? ' · SNAP' : ''}`;
      } else if (kind === 'roll') {
        const pointerFrame = Math.round(frameFromClientX(ev.clientX));
        const sn = snapping ? snapFrame(origin, pointerFrame, thresholdFrames, originPlayhead, excludeIds) : { frame: pointerFrame, snapped: false };
        candidate = rollEdge(origin, clip.id, side!, sn.frame);
        snapAt = sn.snapped ? (sn.frame / fps) * zoomAtStart : null;
        info = `Roll ${side === 'left' ? 'In' : 'Out'} · ${timecode(sn.frame, fps)}${candidate === origin ? ' · Needs an adjacent clip' : ''}${sn.snapped ? ' · SNAP' : ''}`;
      } else if (kind === 'slip') {
        const delta = Math.round(((ev.clientX - startX) / zoomAtStart) * fps);
        candidate = slipClip(origin, clip.id, delta);
        const nc = candidate.clips.find(c => c.id === clip.id); info = `Slip · Source In ${timecode(nc?.sourceIn ?? clip.sourceIn, fps)}`;
      } else if (kind === 'slide') {
        const delta = Math.round((frameFromClientX(ev.clientX) - startPointerFrame));
        const rawStart = Math.max(0, clip.start + delta);
        const sn = snapping ? snapFrame(origin, rawStart, thresholdFrames, originPlayhead, excludeIds) : { frame: rawStart, snapped: false };
        candidate = slideClip(origin, clip.id, sn.frame);
        snapAt = sn.snapped ? (sn.frame / fps) * zoomAtStart : null;
        info = `Slide · ${timecode(candidate.clips.find(c => c.id === clip.id)?.start ?? clip.start, fps)}${sn.snapped ? ' · SNAP' : ''}`;
      }
      if (candidate !== lastCandidate) { lastCandidate = candidate; useStore.getState().liveMutate(() => candidate); }
      if (info !== lastInfo) { lastInfo = info; setDragInfo(info); }
      if (snapAt !== lastSnap) { lastSnap = snapAt; setSnapX(snapAt); }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
      dragRef.current.active = false;
      if (moved && lastCandidate && lastCandidate !== origin) useStore.getState().endTxn(label); else useStore.getState().endTxn(label);
      if (blocked) useStore.getState().toast(blocked, 'warning');
      setDragInfo(null); setSnapX(null);
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
  };

  const fitTimeline = () => {
    const w = scrollRef.current?.clientWidth || viewportW; const sec = Math.max(endFrame / fps, 6);
    setLayout({ timelineZoom: Math.round(clamp((w - 40) / (sec + 0.5), 12, 320)) });
  };
  const addMarker = () => useStore.getState().addMarkerAt(useStore.getState().playhead);
  const stepZoom = (factor: number) => setLayout({ timelineZoom: Math.round(clamp(zoom * factor, 12, 320)) });

  if (!project) return <div className={`timeline ${className}`} />;
  const p = project;
  const majorSteps = [0.5, 1, 2, 5, 10, 15, 30, 60];
  const major = majorSteps.find(s => s * zoom >= (s < 1 ? 76 : 58)) ?? 60;
  const totalSec = contentW / zoom;
  const ticks: Array<{ sec: number; major: boolean; label?: string }> = [];
  const minor = major / 4;
  for (let s = 0; s <= totalSec + 0.001; s += minor) {
    const isMajor = Math.abs(s / major - Math.round(s / major)) < 1e-6;
    const label = isMajor ? (major < 1 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`) : undefined;
    ticks.push({ sec: s, major: isMajor, label });
  }
  const inF = inPoint; const outF = outPoint;
  const rangeShade = inF !== null && outF !== null && outF > inF ? { left: (inF / fps) * zoom, width: ((outF - inF) / fps) * zoom } : null;
  const ctxClip = ctxMenu ? getClip(p, ctxMenu.clipId) : null;

  return (
    <div className={`timeline tl-${variant} ${tracksMode === 'audio' ? 'tl-audio-only' : ''} ${className}`}>
      {showToolbar && (
        <div className="tl-toolbar">
          <div className="tl-toolbar-left">
            <div className="tl-tab active">Timeline 1 <span className="tl-tab-menu">▾</span></div>
            <ToolbarTc fps={fps} />
          </div>
          {tracksMode !== 'audio' && (
            <div className="tl-tools" role="toolbar" aria-label="Timeline tools">
              {TOOL_DEFS.map(t => (
                <button key={t.id} type="button" className={`tool-btn ${tool === t.id ? 'active' : ''}`} title={t.title} onClick={() => useStore.getState().setTool(t.id)}>
                  {t.icon}<span>{t.label}</span>
                </button>
              ))}
            </div>
          )}
          <div className="tl-toolbar-right">
            {tracksMode !== 'audio' && <>
              <IconButton title={snapping ? 'Snapping on (N)' : 'Snapping off (N)'} active={snapping} onClick={() => useStore.getState().toggleSnap()} size="sm"><Magnet size={14} /></IconButton>
              <IconButton title={linked ? 'Linked selection on' : 'Linked selection off'} active={linked} onClick={() => useStore.getState().toggleLinked()} size="sm"><Link2 size={14} /></IconButton>
              <span className="tl-sep" />
              <IconButton title="Add marker at playhead (M)" onClick={addMarker} size="sm"><Flag size={13} /></IconButton>
              <button type="button" className={`t-chip small ${inF !== null ? 'active' : ''}`} title="Mark In (I)" onClick={() => useStore.getState().setInPoint()}>IN</button>
              <button type="button" className={`t-chip small ${outF !== null ? 'active' : ''}`} title="Mark Out (O)" onClick={() => useStore.getState().setOutPoint()}>OUT</button>
            </>}
            <span className="tl-sep" />
            <IconButton title="Zoom out (-)" onClick={() => stepZoom(0.8)} size="sm"><ZoomOut size={14} /></IconButton>
            <input className="tl-zoom-slider" type="range" min={12} max={260} step={1} value={zoom} onChange={e => setLayout({ timelineZoom: Number(e.target.value) })} title={`Timeline zoom: ${zoom} px/s`} />
            <IconButton title="Zoom in (+)" onClick={() => stepZoom(1.25)} size="sm"><ZoomIn size={14} /></IconButton>
            <IconButton title="Fit timeline to window (Shift+Z)" onClick={fitTimeline} size="sm"><Maximize size={13} /></IconButton>
          </div>
        </div>
      )}
      <div className="tl-main">
        <div className="tl-headers-col">
          <div className="tl-corner" style={{ height: H_RULER }}><span>TRACKS</span></div>
          <div className="tl-headers-clip">
            <div ref={headersRef} style={{ transform: `translateY(${-scrollTop}px)` }}>
              {tracks.map(t => (
                <div key={t.id} className={`tl-header ${t.kind} ${t.hidden ? 'is-hidden' : ''}`} style={{ height: laneH(t) }}>
                  <span className="tl-h-color" style={{ background: t.color || '#3b82b8' }} />
                  <div className="tl-h-text"><strong>{t.name}</strong><span>{t.label}</span></div>
                  <div className="tl-h-btns">
                    {t.kind === 'video'
                      ? <button type="button" title={t.hidden ? 'Show track' : 'Hide track'} className={t.hidden ? 'off' : ''} onClick={() => updateTrack(t.id, { hidden: !t.hidden })}>{t.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                      : <button type="button" title={t.muted ? 'Unmute track' : 'Mute track'} className={t.muted ? 'off' : ''} onClick={() => updateTrack(t.id, { muted: !t.muted })}>{t.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}</button>}
                    <button type="button" title={t.locked ? 'Unlock track' : 'Lock track'} className={t.locked ? 'off locked' : ''} onClick={() => updateTrack(t.id, { locked: !t.locked })}>{t.locked ? <Lock size={11} /> : <LockOpen size={12} />}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="tl-scroll" ref={scrollRef} onScroll={e => { const el = e.currentTarget; setScrollTop(el.scrollTop); }}>
          <div className="tl-content" ref={contentRef} style={{ width: contentW, height: Math.max(contentHeight, 120) }}>
            <div className="tl-ruler" style={{ height: H_RULER }} onPointerDown={startScrub}>
              <svg width={contentW} height={H_RULER} aria-hidden="true">
                {ticks.map((tk, i) => {
                  const x = Math.round(tk.sec * zoom) + 0.5;
                  return <g key={i}>{tk.major ? <><line x1={x} y1={9} x2={x} y2={H_RULER} stroke="#6b7482" strokeWidth="1" /><text x={x + 4} y={12} fill="#9aa3af" fontSize="9" fontFamily="IBM Plex Mono, monospace">{tk.label}</text></> : <line x1={x} y1={H_RULER - 5} x2={x} y2={H_RULER} stroke="#3d4550" strokeWidth="1" />}</g>;
                })}
                <line x1="0" y1={H_RULER - 0.5} x2={contentW} y2={H_RULER - 0.5} stroke="#2b313b" />
              </svg>
              {p.markers.map(m => (
                <button key={m.id} type="button" className={`tl-marker-dot m-${m.color}`} style={{ left: (m.time / fps) * zoom, background: MARKER_COLORS[m.color] || MARKER_COLORS.Orange }}
                  title={`${m.name} · ${timecode(m.time, fps)}${m.note ? `\n${m.note}` : ''}`}
                  onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); useStore.getState().setPlayhead(m.time); }} />
              ))}
            </div>
            {rangeShade && <div className="tl-range-shade" style={{ left: rangeShade.left, width: rangeShade.width, top: H_RULER, height: lanesHeight }} />}
            <div className="tl-lanes" style={{ top: H_RULER }}>
              {tracks.map(t => (
                <div key={t.id} className={`tl-lane ${t.kind} ${t.hidden ? 'hidden-lane' : ''}`} data-track-id={t.id} style={{ height: laneH(t) }}
                  onPointerDown={e => { if (e.target === e.currentTarget) { useStore.getState().selectClip(null); useStore.getState().setPlayhead(Math.max(0, Math.round(frameFromClientX(e.clientX)))); } }}
                  onDoubleClick={e => { if (e.target === e.currentTarget) useStore.getState().splitAtPlayhead(false); }}>
                  {tracksMode === 'audio' && t.kind === 'audio' && <div className="tl-lane-grid" style={{ backgroundSize: `${Math.max(24, zoom)}px 100%` }} />}
                  {p.clips.filter(c => c.trackId === t.id).map(clip => {
                    const media = clip.mediaId ? p.media.find(m => m.id === clip.mediaId) : undefined;
                    const left = (clip.start / fps) * zoom; const width = Math.max(2, (clip.duration / fps) * zoom);
                    const selected = selectedClipIds.includes(clip.id) || selectedClipId === clip.id;
                    const grade = combineGradeNodes(clip.gradeNodes); const graded = !gradeIsNeutral(grade);
                    const isShort = width < 58;
                    return (
                      <div key={clip.id} className={`tl-clip kind-${clip.kind} ${selected ? 'selected' : ''} ${t.hidden ? 'dimmed' : ''}`} data-clip-id={clip.id}
                        style={{ left, width, background: clip.kind === 'video' ? undefined : undefined, ['--clip-color' as string]: clip.color || CLIP_COLORS[0] }}
                        onPointerDown={e => commenceDrag(e, clip, useStore.getState().tool === 'slip' ? 'slip' : useStore.getState().tool === 'slide' ? 'slide' : 'move')}
                        onDoubleClick={e => { e.stopPropagation(); useStore.getState().selectClip(clip.id); useStore.getState().setPlayhead(clip.start + Math.min(Math.floor(clip.duration / 2), 12)); }}
                        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); useStore.getState().selectClip(clip.id); setCtxMenu({ x: e.clientX, y: e.clientY, clipId: clip.id }); }}
                        title={`${clip.name}\n${timecode(clip.start, fps)} → ${timecode(clipEnd(clip), fps)} · ${timecode(clip.duration, fps)}`}>
                        {clip.kind === 'video' && media && <div className="tl-clip-thumbs" style={{ backgroundImage: `url(${media.thumbUrl})` }} />}
                        {clip.kind === 'title' && <div className="tl-clip-title-bg"><span>T</span></div>}
                        {clip.kind === 'audio' && <div className="tl-clip-wavewrap"><Waveform seed={clip.id + clip.name} dense={tracksMode === 'audio'} /></div>}
                        <div className="tl-clip-top">
                          <span className="tl-clip-name">{clip.name}</span>
                          {!isShort && <span className="tl-clip-badges">
                            {clip.fusion?.nodes?.length ? <span className="cbadge fx" title="Fusion composition">fx</span> : null}
                            {graded ? <span className="cbadge grade" title={`Graded · ${grade.lut !== 'none' ? grade.lut : 'custom'}`} style={{ background: RESOLVE_ORANGE }} /> : null}
                            {clip.speed !== 1 ? <span className="cbadge speed" title="Speed">{clip.speed}×</span> : null}
                            {clip.linkGroup ? <Link2 size={9} className="cbadge-link" /> : null}
                          </span>}
                        </div>
                        {clip.kind === 'audio' && !isShort && <span className="tl-clip-volume">{clip.volume > 0 ? '+' : ''}{Number(clip.volume.toFixed(1))} dB</span>}
                        {clip.transitionIn && <span className="tl-xin" title={`${clip.transitionIn.type} · ${clip.transitionIn.duration} f`} />}
                        {clip.transitionOut && <span className="tl-xout" title={`${clip.transitionOut.type} · ${clip.transitionOut.duration} f`} />}
                        {clip.fadeIn > 0 && clip.kind === 'audio' && <span className="tl-fade-in" style={{ width: Math.min(width / 2, (clip.fadeIn / fps) * zoom) }} />}
                        {clip.fadeOut > 0 && clip.kind === 'audio' && <span className="tl-fade-out" style={{ width: Math.min(width / 2, (clip.fadeOut / fps) * zoom) }} />}
                        {selected && <>
                          <span className="trim-handle trim-left" title="Drag to trim / roll. Hold Alt to ripple trim." onPointerDown={e => commenceDrag(e, clip, useStore.getState().tool === 'roll' ? 'roll' : 'trim', 'left')} />
                          <span className="trim-handle trim-right" title="Drag to trim / roll. Hold Alt to ripple trim." onPointerDown={e => commenceDrag(e, clip, useStore.getState().tool === 'roll' ? 'roll' : 'trim', 'right')} />
                        </>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {inF !== null && <div className="tl-io-mark in" style={{ left: (inF / fps) * zoom, height: contentHeight }} title="In point" />}
            {outF !== null && <div className="tl-io-mark out" style={{ left: (outF / fps) * zoom, height: contentHeight }} title="Out point" />}
            {snapX !== null && <div className="tl-snap-line" style={{ left: snapX, height: contentHeight }} />}
            <PlayheadLine fps={fps} zoom={zoom} height={contentHeight} />
          </div>
        </div>
      </div>
      {dragInfo && <div className="tl-drag-tip">{dragInfo}</div>}
      {ctxClip && ctxMenu && (
        <div className="ctx-menu" style={{ left: Math.min(ctxMenu.x, window.innerWidth - 220), top: Math.min(ctxMenu.y, window.innerHeight - 300) }} onPointerDown={e => e.stopPropagation()}>
          <div className="ctx-title">{ctxClip.name}</div>
          <button type="button" onClick={() => { useStore.getState().setPlayhead(ctxClip.start + Math.min(10, Math.floor(ctxClip.duration / 2))); useStore.getState().splitAtPlayhead(true); setCtxMenu(null); }}><Scissors size={13} />Split at playhead<kbd>⌘K</kbd></button>
          <button type="button" onClick={() => { useStore.getState().duplicateSelected(); setCtxMenu(null); }}><Copy size={13} />Duplicate<kbd>⌘D</kbd></button>
          <button type="button" onClick={() => { useStore.getState().clearSelectedTransition('in'); useStore.getState().addTransitionToSelected('Cross Dissolve', 'in', 10); setCtxMenu(null); }}><Plus size={13} />Add Cross Dissolve at In</button>
          <div className="ctx-sep" />
          {ctxClip.kind !== 'audio' && <button type="button" onClick={() => { const id = ctxClip.id; setCtxMenu(null); useStore.getState().selectClip(id, { seek: true }); useStore.getState().setWorkspace('color'); }}><Palette size={13} />Open in Color</button>}
          {ctxClip.kind !== 'audio' && <button type="button" onClick={() => { const id = ctxClip.id; setCtxMenu(null); useStore.getState().selectClip(id, { seek: true }); useStore.getState().setWorkspace('fusion'); }}><Workflow size={13} />Open in Fusion</button>}
          {ctxClip.kind === 'audio' && <button type="button" onClick={() => { const id = ctxClip.id; setCtxMenu(null); useStore.getState().selectClip(id); useStore.getState().setWorkspace('fairlight'); }}><Sparkles size={13} />Open in Fairlight</button>}
          <div className="ctx-sep" />
          <button type="button" onClick={() => { useStore.getState().deleteSelected(false); setCtxMenu(null); }}><Trash2 size={13} />Lift (leave gap)<kbd>⌫</kbd></button>
          <button type="button" className="danger" onClick={() => { useStore.getState().deleteSelected(true); setCtxMenu(null); }}><Scissors size={13} />Ripple delete<kbd>⇧⌫</kbd></button>
        </div>
      )}
    </div>
  );
}

export function TimelineMeter() {
  return <div className="tl-meter-rail" title="Timeline playback headroom"><AudioMeter orientation="vertical" height={180} width={22} channels={2} showScale compact /></div>;
}
