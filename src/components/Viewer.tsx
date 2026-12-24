import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions, ChevronLeft, ChevronRight, Image as ImageIcon, Maximize2, Music2, Pause, Play, Repeat2, SkipBack, SkipForward, Square,
} from 'lucide-react';
import { useStore } from '../store';
import { drawProgramFrame, ensureAudioContext, mediaUrlFor, registerProgramCanvas } from '../lib/playback';
import { timelineEnd, clipEnd } from '../lib/edit';
import { framesToSec, timecode } from '../lib/time';
import { IconButton, Select } from './UI';
import type { MediaItem } from '../types';

export function useCaptionsPref(): [boolean, () => void] {
  const [show, setShow] = useState<boolean>(() => { try { return localStorage.getItem('resolve.cc') !== '0'; } catch { return true; } });
  const toggle = useCallback(() => setShow(v => { const n = !v; try { localStorage.setItem('resolve.cc', n ? '1' : '0'); } catch { /* ignore */ } return n; }), []);
  return [show, toggle];
}

function HudTimecode({ fps, right }: { fps: number; right?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    let raf = 0; let last = 0;
    const tick = (now: number) => { raf = requestAnimationFrame(tick); if (now - last < 80) return; last = now; const s = useStore.getState(); if (ref.current) ref.current.textContent = timecode(s.playhead, s.project?.settings.fps || fps); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [fps]);
  return <span className="hud-tc"><span ref={ref}>00:00:00:00</span>{right && <em>{right}</em>}</span>;
}

export function ViewerTransport({ showCaptions, onToggleCaptions, onFullscreen, compact = false, showRange = true, onCapture }: {
  showCaptions?: boolean; onToggleCaptions?: () => void; onFullscreen?: () => void; compact?: boolean; showRange?: boolean; onCapture?: () => void;
}) {
  const project = useStore(s => s.project); const playhead = useStore(s => s.playhead); const isPlaying = useStore(s => s.isPlaying);
  const loop = useStore(s => s.loop); const rate = useStore(s => s.playbackRate); const inPoint = useStore(s => s.inPoint); const outPoint = useStore(s => s.outPoint);
  if (!project) return null; const fps = project.settings.fps; const end = timelineEnd(project);
  const onPlay = () => { ensureAudioContext(); useStore.getState().togglePlay(); };
  return (
    <div className={`transport ${compact ? 'compact' : ''}`}>
      <div className="transport-left">
        <span className="transport-title"><span className="dot-live" />Timeline 1</span>
        {!compact && <span className="transport-meta">{project.clips.length} clips · {framesToSec(end, fps).toFixed(2)} s</span>}
      </div>
      <div className="transport-center">
        <button type="button" className="t-btn" title="Go to In / Start (Home)" onClick={() => useStore.getState().setPlayhead(inPoint ?? 0)}><SkipBack size={14} /></button>
        <button type="button" className="t-btn" title="Previous frame (←)" onClick={() => useStore.getState().stepFrames(-1)}><ChevronLeft size={15} /></button>
        <button type="button" className="t-btn" title="Stop (K)" onClick={() => { useStore.getState().pause(); useStore.getState().setPlayhead(inPoint ?? 0); }}><Square size={11} fill="currentColor" /></button>
        <button type="button" className="t-btn t-play" title="Play / Pause (Space)" onClick={onPlay}>{isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>
        <button type="button" className="t-btn" title="Next frame (→)" onClick={() => useStore.getState().stepFrames(1)}><ChevronRight size={15} /></button>
        <button type="button" className="t-btn" title="Go to Out / End (End)" onClick={() => useStore.getState().setPlayhead(outPoint ?? end)}><SkipForward size={14} /></button>
        <button type="button" className={`t-btn ${loop ? 'active' : ''}`} title="Loop playback" onClick={() => useStore.getState().setLoop(!loop)}><Repeat2 size={13} /></button>
      </div>
      <div className="transport-right">
        {showRange && <>
          <button type="button" className={`t-chip ${inPoint !== null ? 'active' : ''}`} title="Mark In (I)" onClick={() => useStore.getState().setInPoint()}>IN<kbd>I</kbd></button>
          <button type="button" className={`t-chip ${outPoint !== null ? 'active' : ''}`} title="Mark Out (O)" onClick={() => useStore.getState().setOutPoint()}>OUT<kbd>O</kbd></button>
        </>}
        <span className="transport-tc">{timecode(playhead, fps)}</span>
        <span className="transport-dur" title="Duration">{timecode(end, fps)}</span>
        {!compact && <Select value={rate} onChange={v => useStore.getState().setPlaybackRate(Number(v))} options={[0.25, 0.5, 1, 1.5, 2, 4].map(r => ({ value: r, label: `${r}×` }))} className="rate-select" title="Playback speed" />}
        {onToggleCaptions && <IconButton title={showCaptions ? 'Hide subtitle preview' : 'Show subtitle preview'} active={showCaptions} onClick={onToggleCaptions} size="sm"><Captions size={14} /></IconButton>}
        {onCapture && <IconButton title="Grab still to Gallery" onClick={onCapture} size="sm"><ImageIcon size={13} /></IconButton>}
        {onFullscreen && <IconButton title="Fullscreen viewer" onClick={onFullscreen} size="sm"><Maximize2 size={13} /></IconButton>}
      </div>
    </div>
  );
}

export function ProgramMonitor({ showCaptions = false, guides = false, transport = true, compactTransport = false, overlay, label = 'PROGRAM', onToggleCaptions, showHud = true, className = '', frameOverlay, children }: {
  showCaptions?: boolean; guides?: boolean; transport?: boolean; compactTransport?: boolean; overlay?: React.ReactNode; label?: string; onToggleCaptions?: () => void; showHud?: boolean; className?: string; frameOverlay?: React.ReactNode; children?: React.ReactNode;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const project = useStore(s => s.project); const hasTimeline = useStore(s => !!s.project && s.project.clips.length > 0);
  const aspectW = project?.settings.width || 1920; const aspectH = project?.settings.height || 1080;
  const [box, setBox] = useState({ w: 0, h: 0 });
  const hasCanvas = box.w > 0;
  const displayAspect = aspectW / aspectH;

  useEffect(() => {
    const stage = stageRef.current; if (!stage) return;
    const resize = () => {
      const r = stage.getBoundingClientRect(); const pad = 0; const availW = Math.max(10, r.width - pad), availH = Math.max(10, r.height - pad);
      const scale = Math.min(availW / aspectW, availH / aspectH); setBox({ w: Math.floor(aspectW * scale), h: Math.floor(aspectH * scale) });
    };
    resize(); const ro = new ResizeObserver(resize); ro.observe(stage); return () => ro.disconnect();
  }, [aspectW, aspectH]);

  const internalW = displayAspect >= 1 ? 960 : Math.round(960 * displayAspect / 2) * 2;
  const internalH = displayAspect >= 1 ? Math.round(960 / displayAspect / 2) * 2 : 960;
  const guidesRef = useRef(guides); guidesRef.current = guides; const capsRef = useRef(showCaptions); capsRef.current = showCaptions;

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return; canvas.width = internalW; canvas.height = internalH;
    const ctx = canvas.getContext('2d', { alpha: false }); if (!ctx) return;
    const unregister = registerProgramCanvas(canvas);
    let raf = 0; let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick); if (now - last < 30) return; last = now;
      const st = useStore.getState(); if (!st.project) return;
      drawProgramFrame(ctx, internalW, internalH, st.project, st.playhead, { showCaptions: capsRef.current, guides: guidesRef.current });
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); unregister(); };
  }, [internalW, internalH, hasCanvas]);

  const onFullscreen = () => { const el = shellRef.current; if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {}); };
  const onClickStage = (e: React.MouseEvent) => { if ((e.target as HTMLElement).closest('.viewer-overlay-interactive')) return; ensureAudioContext(); useStore.getState().togglePlay(); };

  return (
    <div className={`monitor-shell ${className}`} ref={shellRef}>
      <div className="monitor-stage" ref={stageRef} onClick={onClickStage} title="Click to play / pause">
        {box.w > 0 && (
          <div className="monitor-frame" style={{ width: box.w, height: box.h }}>
            <canvas ref={canvasRef} width={internalW} height={internalH} className="program-canvas" />
            {showHud && (
              <>
                <div className="hud-top-left"><span className="hud-label">{label}</span><span className="hud-tc"><em>{(project?.settings.previewQuality === 'Full' ? 'Full' : project?.settings.previewQuality || 'Full')} · {project?.settings.colorScience || 'DaVinci YRGB'}</em></span></div>
                <div className="hud-top-right"><HudTimecode fps={project?.settings.fps || 24} right={`${aspectW}×${aspectH} · ${project?.settings.fps || 24} fps`} /></div>
              </>
            )}
            {!hasTimeline && <div className="viewer-empty"><span>NO SIGNAL</span><small>Add media or a title to Timeline 1</small></div>}
            {frameOverlay}
          </div>
        )}
        {overlay && box.w > 0 && <div className="viewer-overlay-interactive" style={{ width: box.w, height: box.h }} onClick={e => e.stopPropagation()}>{overlay}</div>}
      </div>
      {transport && <ViewerTransport showCaptions={showCaptions} onToggleCaptions={onToggleCaptions} onFullscreen={onFullscreen} compact={compactTransport} />}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Source viewer with its own transport and mark in/out controls
// ---------------------------------------------------------------------------
export function SourceMonitor({ className = '' }: { className?: string }) {
  const project = useStore(s => s.project); const sourceMediaId = useStore(s => s.sourceMediaId); const sourceIn = useStore(s => s.sourceIn); const sourceOut = useStore(s => s.sourceOut);
  const playhead = useStore(s => s.playhead);
  const media: MediaItem | undefined = project?.media.find(m => m.id === sourceMediaId) || project?.media.find(m => m.id === useStore.getState().selectedMediaId);
  const fps = project?.settings.fps || 24;
  const duration = media ? (media.kind === 'image' ? 5 : media.duration) : 0;
  const [time, setTime] = useState(0); const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null); const audioRef = useRef<HTMLAudioElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const inSec = sourceIn / fps; const outSec = sourceOut !== null ? sourceOut / fps : null;

  useEffect(() => { setPlaying(false); setTime(0); const v = videoRef.current; if (v) { try { v.currentTime = 0; } catch { /* ignore */ } } }, [media?.id]);
  useEffect(() => {
    if (!media) return;
    if (media.kind === 'image') {
      if (!playing) return; let raf = 0; let last = performance.now(); let cur = time;
      const tick = (now: number) => { const dt = (now - last) / 1000; last = now; cur += dt; const lim = outSec !== null ? Math.min(duration, outSec) : duration; if (cur >= lim) { cur = lim; setTime(cur); setPlaying(false); return; } setTime(cur); raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
    }
    const el = media.kind === 'audio' ? audioRef.current : videoRef.current; if (!el) return;
    if (playing) {
      if (outSec !== null && el.currentTime >= outSec - 0.02) el.currentTime = inSec;
      if (el.currentTime < 0.01 && inSec > 0.05) { try { el.currentTime = inSec; } catch { /* ignore */ } }
      void el.play().catch(() => setPlaying(false));
    } else el.pause();
    return;
  }, [playing, media?.id, media?.kind, inSec, outSec, duration]);
  useEffect(() => {
    if (!playing || !media || media.kind === 'image') return; let raf = 0;
    const tick = () => {
      const el = media.kind === 'audio' ? audioRef.current : videoRef.current; if (el) { const lim = outSec !== null ? Math.min(duration, outSec) : duration; if (outSec !== null && el.currentTime >= lim - 0.015) { el.pause(); setTime(lim); setPlaying(false); return; } setTime(el.currentTime); if (el.ended) { setTime(lim); setPlaying(false); return; } }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing, media?.kind, media?.id, outSec, duration]);
  useEffect(() => () => { const v = videoRef.current; v?.pause(); const a = audioRef.current; a?.pause(); }, []);

  const seek = (t: number) => { const nt = Math.max(0, Math.min(duration, t)); setTime(nt); const el = media?.kind === 'audio' ? audioRef.current : videoRef.current; if (el && media?.kind !== 'image') { try { el.currentTime = nt; } catch { /* ignore */ } } };
  const step = (frames: number) => { setPlaying(false); seek(time + frames / fps); };
  const onScrub = (e: React.MouseEvent) => { const r = barRef.current?.getBoundingClientRect(); if (!r || duration <= 0) return; seek(((e.clientX - r.left) / r.width) * duration); };
  const markIn = () => useStore.getState().markSourceIn(Math.round(time * fps));
  const markOut = () => useStore.getState().markSourceOut(Math.round(time * fps));
  const edit = (mode: 'insert' | 'overwrite' | 'append') => {
    if (!media) return; const st = useStore.getState();
    const durFrames = sourceOut !== null ? Math.max(6, sourceOut - sourceIn) : undefined;
    st.addMediaToTimeline(media.id, { mode, sourceIn, durationFrames: durFrames, atFrame: st.playhead });
  };
  const src = media ? (media.kind === 'video' && media.proxyUrl && project?.settings.proxyEnabled !== false ? media.proxyUrl : media.url) : '';

  return (
    <div className={`monitor-shell source-monitor ${className}`}>
      <div className="monitor-stage">
        <div className="source-stage-inner">
          {!media && <div className="viewer-empty"><FilmGlyph /><span>NO SOURCE</span><small>Select a clip in the Media Pool to view it here</small></div>}
          {media && media.kind === 'video' && (
            <div className="monitor-frame source-frame" style={{ aspectRatio: `${media.width || 16} / ${media.height || 9}` }}>
              <video key={media.id} ref={videoRef} src={src} poster={media.thumbUrl} playsInline preload="auto" className="source-media" onClick={() => setPlaying(p => !p)} onLoadedMetadata={e => { try { if (time > 0) e.currentTarget.currentTime = time; } catch { /* ignore */ } }} />
              <div className="hud-top-left"><span className="hud-label source">SOURCE</span><span className="hud-tc"><span className="source-name">{media.name}</span><em>{media.codec} · {media.width}×{media.height} · {Math.round(media.fps)} fps</em></span></div>
              <div className="hud-top-right"><span className="hud-tc"><span>{timecode(Math.round(time * fps), fps)}</span><em>{media.fps} fps</em></span></div>
            </div>
          )}
          {media && media.kind === 'image' && (
            <div className="monitor-frame source-frame" style={{ aspectRatio: `${media.width || 16} / ${media.height || 9}` }}>
              <img src={media.url} alt={media.name} className="source-media" />
              <div className="hud-top-left"><span className="hud-label source">SOURCE · STILL</span><span className="hud-tc"><span className="source-name">{media.name}</span><em>{media.width}×{media.height}</em></span></div>
            </div>
          )}
          {media && media.kind === 'audio' && (
            <div className="source-audio">
              <img src={media.thumbUrl} alt="" />
              <div className="source-audio-info"><Music2 size={18} /><div><strong>{media.name}</strong><span>{media.codec} · {media.sampleRate} Hz · {media.channels === 1 ? 'Mono' : 'Stereo'} · {media.duration.toFixed(2)} s</span></div></div>
              <audio key={media.id} ref={audioRef} src={src} preload="auto" />
            </div>
          )}
        </div>
      </div>
      <div className="source-scrub" ref={barRef} onClick={onScrub}>
        <div className="source-scrub-track">
          {media && duration > 0 && <div className="source-range" style={{ left: `${(inSec / duration) * 100}%`, width: `${Math.max(0, ((outSec ?? duration) - inSec) / duration * 100)}%` }} />}
          <div className="source-scrub-head" style={{ left: `${duration > 0 ? (time / duration) * 100 : 0}%` }} />
          {outSec !== null && duration > 0 && <span className="source-mark out" style={{ left: `${(outSec / duration) * 100}%` }} />}
          {media && <span className="source-mark in" style={{ left: `${(Math.min(inSec, duration) / duration) * 100}%` }} />}
        </div>
      </div>
      <div className="transport source-transport">
        <div className="transport-left">
          <span className="transport-title"><span className="dot-source" />Source</span>
          {media && <span className="transport-meta">{media.kind === 'audio' ? 'Audio' : media.kind === 'image' ? 'Still' : 'Video'} · {duration.toFixed(2)} s</span>}
        </div>
        <div className="transport-center">
          <button type="button" className="t-btn" title="Go to source start" onClick={() => { setPlaying(false); seek(inSec || 0); }}><SkipBack size={14} /></button>
          <button type="button" className="t-btn" title="Previous frame" onClick={() => step(-1)}><ChevronLeft size={15} /></button>
          <button type="button" className="t-btn t-play" title="Play / Pause source" disabled={!media} onClick={() => { if (!playing && time >= (outSec ?? duration) - 0.03) seek(inSec); setPlaying(p => !p); }}>{playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>
          <button type="button" className="t-btn" title="Next frame" onClick={() => step(1)}><ChevronRight size={15} /></button>
          <button type="button" className="t-btn" title="Go to source end" onClick={() => { setPlaying(false); seek(outSec ?? duration); }}><SkipForward size={14} /></button>
        </div>
        <div className="transport-right">
          <button type="button" className="t-chip" title="Mark Source In" onClick={markIn} disabled={!media}>IN<kbd>I</kbd></button>
          <button type="button" className="t-chip" title="Mark Source Out" onClick={markOut} disabled={!media}>OUT<kbd>O</kbd></button>
          <span className="transport-tc source">{media ? timecode(Math.round(time * fps), fps) : '00:00:00:00'}</span>
          <span className="transport-dur">{media ? timecode(Math.round(duration * fps), fps) : '00:00:00:00'}</span>
          <div className="source-edit-btns">
            <button type="button" className="btn btn-xs btn-default" title="Overwrite edit at the timeline playhead (F10)" disabled={!media} onClick={() => edit('overwrite')}>Overwrite</button>
            <button type="button" className="btn btn-xs btn-primary" title="Insert edit with ripple at the playhead (F9)" disabled={!media} onClick={() => edit('insert')}>Insert</button>
            <button type="button" className="btn btn-xs btn-default" title="Append to the end of the timeline (F12)" disabled={!media} onClick={() => edit('append')}>Append</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function FilmGlyph() { return <div className="film-glyph"><div /><div /><div /><div /></div>; }

/** Compact viewer used in workspaces that only need the composited picture with transport. */
export function MiniProgram({ showCaptions = false, showTransport = true, className = '', overlay, allowToggleCaptions = true }: { showCaptions?: boolean; showTransport?: boolean; className?: string; overlay?: React.ReactNode; allowToggleCaptions?: boolean }) {
  const [caps, toggleCaps] = useCaptionsPref();
  return <ProgramMonitor showCaptions={allowToggleCaptions ? (caps && showCaptions !== false) : showCaptions} onToggleCaptions={allowToggleCaptions ? toggleCaps : undefined} transport={showTransport} compactTransport className={className} overlay={overlay} />;
}

export { clipEnd };
