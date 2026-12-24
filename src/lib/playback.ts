// Shared playback engine: hidden media pool, Web Audio mixer, master clock and canvas renderer.
import type { FusionComp, Grade, MediaItem, MixerState, Project, TimelineClip, TitleStyle } from '../types';
import { useStore } from '../store';
import { clipAlphaAt, clipEnd, timelineEnd } from './edit';
import { combineGradeNodes, gradeCss, gradeOverlays } from './grade';
import { evalFusionComp, type FxFilters, type FxLayer, type FxPlan } from './fusion';
import { clamp } from './time';
import { applyLutToCanvas, getLut, lutIdFromRef } from './luts';

// ---------------------------------------------------------------------------
// Media element pool
// ---------------------------------------------------------------------------
const mediaPool = new Map<string, HTMLMediaElement>();
const poolTrack = new Map<string, { trackId: string; kind: 'audio' | 'video' }>();
const activeThisTick = new Set<string>();
let container: HTMLDivElement | null = null;

function ensureContainer() {
  if (container || typeof document === 'undefined') return;
  container = document.createElement('div');
  container.id = 'resolve-media-pool';
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = 'position:fixed;left:-10000px;top:0;width:4px;height:4px;overflow:hidden;opacity:0;pointer-events:none;';
  document.body.appendChild(container);
}

export function mediaUrlFor(media: MediaItem, project: Project, audioOnly = false): string {
  if (!audioOnly && media.kind === 'video' && media.proxyUrl && project.settings.proxyEnabled !== false) return media.proxyUrl;
  return media.url;
}

function getOrCreateElement(clipId: string, kind: 'audio' | 'video', url: string): HTMLMediaElement {
  ensureContainer();
  let el = mediaPool.get(clipId);
  const wantTag = kind === 'audio' ? 'AUDIO' : 'VIDEO';
  if (el && el.tagName !== wantTag) { el.pause(); el.remove(); mediaPool.delete(clipId); poolTrack.delete(clipId); el = undefined; }
  if (!el) {
    el = document.createElement(kind === 'audio' ? 'audio' : 'video') as HTMLMediaElement;
    el.preload = 'auto';
    el.setAttribute('playsinline', 'true');
    if (kind === 'video') { (el as HTMLVideoElement).muted = true; el.setAttribute('muted', ''); }
    el.style.cssText = 'width:2px;height:2px;';
    el.src = url;
    container!.appendChild(el);
    mediaPool.set(clipId, el);
  } else if (el.src && !el.src.endsWith(url)) {
    el.src = url;
  }
  return el;
}

export function getPoolElement(clipId: string): HTMLMediaElement | null { return mediaPool.get(clipId) || null; }

function removePoolEntry(clipId: string) {
  const el = mediaPool.get(clipId); if (!el) return;
  try { el.pause(); (el as HTMLVideoElement).removeAttribute('src'); el.load(); el.remove(); } catch { /* ignore */ }
  mediaPool.delete(clipId); poolTrack.delete(clipId); audioEngine.detach(clipId);
}

// ---------------------------------------------------------------------------
// Web Audio mixer
// ---------------------------------------------------------------------------
interface TrackAudio { input: GainNode; low: BiquadFilterNode; eq1: BiquadFilterNode; eq2: BiquadFilterNode; high: BiquadFilterNode; comp: DynamicsCompressorNode; panner: StereoPannerNode; fader: GainNode; split: ChannelSplitterNode; anL: AnalyserNode; anR: AnalyserNode; }
interface MeterPair { anL: AnalyserNode; anR: AnalyserNode; }

class AudioEngine {
  ctx: AudioContext | null = null;
  private sources = new Map<string, MediaElementAudioSourceNode>();
  private sourceEls = new Map<string, HTMLMediaElement>();
  private tracks = new Map<string, TrackAudio>();
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterMeter: MeterPair | null = null;
  private bufL = new Float32Array(1024); private bufR = new Float32Array(1024);
  private lastMixer: MixerState | null = null;

  ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC({ sampleRate: 48000 }); } catch { try { this.ctx = new AC(); } catch { return null; } }
      this.buildMaster();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  get active(): boolean { return !!this.ctx; }

  private buildMaster() {
    const ctx = this.ctx!;
    this.masterGain = ctx.createGain(); this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3; this.limiter.knee.value = 2; this.limiter.ratio.value = 16; this.limiter.attack.value = 0.003; this.limiter.release.value = 0.08;
    const split = ctx.createChannelSplitter(2); const anL = ctx.createAnalyser(); const anR = ctx.createAnalyser();
    anL.fftSize = 2048; anR.fftSize = 2048; anL.smoothingTimeConstant = 0.3; anR.smoothingTimeConstant = 0.3;
    this.masterGain.connect(split); split.connect(anL, 0); split.connect(anR, 1);
    this.masterGain.connect(this.limiter); this.limiter.connect(ctx.destination);
    this.masterMeter = { anL, anR };
  }
  private getTrack(trackId: string): TrackAudio {
    let t = this.tracks.get(trackId); if (t) return t;
    const ctx = this.ctx!;
    const input = ctx.createGain();
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 100;
    const eq1 = ctx.createBiquadFilter(); eq1.type = 'peaking'; eq1.frequency.value = 800; eq1.Q.value = 1;
    const eq2 = ctx.createBiquadFilter(); eq2.type = 'peaking'; eq2.frequency.value = 3500; eq2.Q.value = 1.2;
    const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor(); comp.ratio.value = 1; comp.threshold.value = 0; comp.attack.value = 0.01; comp.release.value = 0.16;
    const panner = ctx.createStereoPanner(); const fader = ctx.createGain();
    const split = ctx.createChannelSplitter(2); const anL = ctx.createAnalyser(); const anR = ctx.createAnalyser();
    anL.fftSize = 2048; anR.fftSize = 2048; anL.smoothingTimeConstant = 0.72; anR.smoothingTimeConstant = 0.72;
    input.connect(low); low.connect(eq1); eq1.connect(eq2); eq2.connect(high); high.connect(comp); comp.connect(panner); panner.connect(fader);
    fader.connect(split); split.connect(anL, 0); split.connect(anR, 1);
    if (this.masterGain) fader.connect(this.masterGain);
    t = { input, low, eq1, eq2, high, comp, panner, fader, split, anL, anR }; this.tracks.set(trackId, t); return t;
  }
  attach(clipId: string, el: HTMLMediaElement, trackId: string): void {
    const ctx = this.ensure(); if (!ctx) return;
    if (this.sources.has(clipId)) {
      if (this.sourceEls.get(clipId) === el) return;
      try { this.sources.get(clipId)!.disconnect(); } catch { /* ignore */ }
      this.sources.delete(clipId); this.sourceEls.delete(clipId);
    }
    try {
      const src = ctx.createMediaElementSource(el);
      const track = this.getTrack(trackId);
      src.connect(track.input);
      this.sources.set(clipId, src); this.sourceEls.set(clipId, el);
      el.volume = 1;
    } catch { /* element may already be connected */ }
  }
  detach(clipId: string): void {
    const src = this.sources.get(clipId); if (src) { try { src.disconnect(); } catch { /* ignore */ } }
    this.sources.delete(clipId); this.sourceEls.delete(clipId);
  }
  updateMixer(mixer: MixerState | undefined): void {
    if (!this.ctx || !mixer || !this.masterGain) return;
    if (this.lastMixer === mixer) return; this.lastMixer = mixer;
    const now = this.ctx.currentTime; const anySolo = mixer.strips.some(s => s.solo);
    for (const [trackId, t] of this.tracks) {
      const strip = mixer.strips.find(s => s.trackId === trackId);
      const audible = !strip ? true : (!strip.muted && (!anySolo || strip.solo));
      const gain = audible ? Math.pow(10, (strip?.faderDb ?? 0) / 20) : 0;
      t.fader.gain.setTargetAtTime(gain, now, 0.015);
      if (strip) {
        t.panner.pan.setTargetAtTime(clamp(strip.pan, -1, 1), now, 0.02);
        const enabled = strip.eqEnabled;
        const [b0, b1, b2, b3] = strip.eqBands || [];
        t.low.gain.setTargetAtTime(enabled ? (b0?.gain ?? 0) : 0, now, 0.02); if (b0) t.low.frequency.setTargetAtTime(b0.freq, now, 0.02); else t.low.frequency.value = 100;
        t.eq1.gain.setTargetAtTime(enabled ? (b1?.gain ?? 0) : 0, now, 0.02); if (b1) { t.eq1.frequency.setTargetAtTime(b1.freq, now, 0.02); t.eq1.Q.setTargetAtTime(b1.q || 1, now, 0.02); }
        t.eq2.gain.setTargetAtTime(enabled ? (b2?.gain ?? 0) : 0, now, 0.02); if (b2) { t.eq2.frequency.setTargetAtTime(b2.freq, now, 0.02); t.eq2.Q.setTargetAtTime(b2.q || 1, now, 0.02); }
        t.high.gain.setTargetAtTime(enabled ? (b3?.gain ?? 0) : 0, now, 0.02); if (b3) t.high.frequency.setTargetAtTime(b3.freq, now, 0.02); else t.high.frequency.value = 10000;
        if (strip.compEnabled) {
          t.comp.threshold.setTargetAtTime(strip.threshold, now, 0.02); t.comp.ratio.setTargetAtTime(strip.ratio, now, 0.02);
          t.comp.attack.setTargetAtTime(Math.max(0.001, strip.attack / 1000), now, 0.02); t.comp.release.setTargetAtTime(Math.max(0.01, strip.release / 1000), now, 0.02);
        } else { t.comp.threshold.setTargetAtTime(0, now, 0.02); t.comp.ratio.setTargetAtTime(1, now, 0.02); }
      }
    }
    const m = mixer.master || { faderDb: 0, muted: false, limiter: true };
    this.masterGain.gain.setTargetAtTime(m.muted ? 0 : Math.pow(10, (m.faderDb ?? 0) / 20), now, 0.02);
    if (this.limiter) { this.limiter.ratio.setTargetAtTime(m.limiter === false ? 1 : 16, now, 0.02); this.limiter.threshold.setTargetAtTime(m.limiter === false ? 0 : -3, now, 0.02); }
  }
  private rms(an: AnalyserNode, buf: Float32Array): number {
    an.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>); let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / buf.length);
  }
  meters(): { main: [number, number]; tracks: Record<string, [number, number]> } {
    const out: Record<string, [number, number]> = {};
    if (!this.ctx || !this.masterMeter) return { main: [0, 0], tracks: out };
    const linToDb = (v: number) => v <= 1e-6 ? -Infinity : 20 * Math.log10(v);
    const main: [number, number] = [linToDb(this.rms(this.masterMeter.anL, this.bufL)), linToDb(this.rms(this.masterMeter.anR, this.bufR))];
    for (const [id, t] of this.tracks) out[id] = [linToDb(this.rms(t.anL, this.bufL)), linToDb(this.rms(t.anR, this.bufR))];
    return { main, tracks: out };
  }
}
export const audioEngine = new AudioEngine();

export function ensureAudioContext(): void {
  const ctx = audioEngine.ensure(); if (!ctx) return;
  // Route any pooled audio elements that existed before the context was created.
  for (const [clipId, meta] of poolTrack) {
    const el = mediaPool.get(clipId); if (el && meta.kind === 'audio') { audioEngine.attach(clipId, el, meta.trackId); el.volume = 1; }
  }
}

// ---------------------------------------------------------------------------
// Sync pooled media elements to the timeline clock
// ---------------------------------------------------------------------------
export function syncPlayback(project: Project, playhead: number, isPlaying: boolean, rate: number): void {
  const fps = project.settings.fps; activeThisTick.clear();
  const hasCtx = audioEngine.active;
  for (const clip of project.clips) {
    if (clip.kind === 'title') continue;
    const track = project.tracks.find(t => t.id === clip.trackId);
    if (track?.hidden && clip.kind !== 'audio') continue;
    const active = playhead >= clip.start && playhead < clipEnd(clip);
    const media = project.media.find(m => m.id === clip.mediaId);
    if (clip.kind === 'audio') {
      if (clip.kind === 'audio' && track?.muted) { /* still sync element; audio graph mutes */ }
      if (!active || !media) { const el = mediaPool.get(clip.id); if (el && !el.paused) el.pause(); continue; }
      activeThisTick.add(clip.id);
      const url = mediaUrlFor(media, project, true);
      const el = getOrCreateElement(clip.id, 'audio', url) as HTMLAudioElement;
      poolTrack.set(clip.id, { trackId: clip.trackId, kind: 'audio' });
      el.muted = !!track?.muted;
      if (hasCtx) audioEngine.attach(clip.id, el, clip.trackId); else { el.volume = clamp(Math.pow(10, ((clip.volume || 0) + (project.mixer?.master?.faderDb || 0)) / 20), 0, 1); }
      const srcTime = Math.max(0, (clip.sourceIn + (playhead - clip.start) * (clip.speed || 1)) / fps);
      const wantRate = clamp((clip.speed || 1) * rate, 0.0625, 16);
      if (isPlaying) {
        if (Math.abs(el.playbackRate - wantRate) > 0.01) el.playbackRate = wantRate;
        if (Math.abs(el.currentTime - srcTime) > 0.18) { try { el.currentTime = srcTime; } catch { /* ignore */ } }
        if (el.paused) void el.play().catch(() => {});
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - srcTime) > 0.025) { try { el.currentTime = srcTime; } catch { /* ignore */ } }
      }
      continue;
    }
    // Video (picture only; timeline sound comes from audio clips).
    if (!active || !media || media.kind !== 'video') { const el = mediaPool.get(clip.id); if (el && !el.paused) el.pause(); continue; }
    activeThisTick.add(clip.id);
    const url = mediaUrlFor(media, project, false);
    const el = getOrCreateElement(clip.id, 'video', url) as HTMLVideoElement;
    poolTrack.set(clip.id, { trackId: clip.trackId, kind: 'video' });
    el.muted = true;
    const srcTime = Math.max(0, (clip.sourceIn + (playhead - clip.start) * (clip.speed || 1)) / fps);
    const wantRate = clamp((clip.speed || 1) * rate, 0.0625, 16);
    if (isPlaying) {
      if (Math.abs(el.playbackRate - wantRate) > 0.01) el.playbackRate = wantRate;
      if (Math.abs(el.currentTime - srcTime) > 0.18) { try { el.currentTime = srcTime; } catch { /* ignore */ } }
      if (el.paused) void el.play().catch(() => {});
    } else {
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - srcTime) > 0.025) { try { el.currentTime = srcTime; } catch { /* ignore */ } }
    }
  }
  // Remove elements for clips that became inactive or were deleted.
  for (const id of [...mediaPool.keys()]) if (!activeThisTick.has(id)) removePoolEntry(id);
  audioEngine.updateMixer(project.mixer);
}

// ---------------------------------------------------------------------------
// Master clock
// ---------------------------------------------------------------------------
let clockStarted = false;
export function startPlaybackClock(): () => void {
  if (clockStarted) return () => {};
  clockStarted = true; let last = performance.now(); let raf = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    let st = useStore.getState();
    if (st.project) {
      if (st.isPlaying) {
        const end = timelineEnd(st.project); const fps = st.project.settings.fps; const delta = dt * fps * (st.playbackRate || 1);
        let next = st.playhead + delta;
        if (next >= end) {
          if (st.loop && end > 1) {
            const useRange = st.inPoint !== null && st.outPoint !== null && st.outPoint > st.inPoint + 1;
            const a = useRange ? st.inPoint! : 0; const b = useRange ? st.outPoint! : end;
            next = a + ((next - a) % Math.max(1, b - a)); if (next >= b) next = a;
          } else { useStore.setState({ playhead: Math.max(0, end), isPlaying: false }); next = end; }
        }
        useStore.setState({ playhead: Math.max(0, next) });
        st = useStore.getState();
      }
      if (st.project) syncPlayback(st.project, st.playhead, st.isPlaying, st.playbackRate || 1);
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); clockStarted = false; };
}

// ---------------------------------------------------------------------------
// Program canvas rendering
// ---------------------------------------------------------------------------
const imageCache = new Map<string, { img: HTMLImageElement; loaded: boolean }>();
function getImage(url: string): HTMLImageElement | null {
  let entry = imageCache.get(url);
  if (!entry) {
    const img = new Image(); const e = { img, loaded: false }; img.onload = () => { e.loaded = true; }; img.onerror = () => { e.loaded = false; };
    img.src = url; imageCache.set(url, e); entry = e;
  }
  return entry.loaded ? entry.img : null;
}

let layerA: HTMLCanvasElement | null = null; let layerACtx: CanvasRenderingContext2D | null = null;
let layerB: HTMLCanvasElement | null = null; let layerBCtx: CanvasRenderingContext2D | null = null;
function getBuffers(W: number, H: number) {
  if (!layerA || layerA.width !== W || layerA.height !== H) { layerA = document.createElement('canvas'); layerA.width = W; layerA.height = H; layerACtx = layerA.getContext('2d'); layerB = document.createElement('canvas'); layerB.width = W; layerB.height = H; layerBCtx = layerB.getContext('2d'); }
  return { a: layerA!, actx: layerACtx!, b: layerB!, bctx: layerBCtx! };
}

function fxFilterString(f: FxFilters, W: number): string {
  const s = W / 1280;
  const parts: string[] = [];
  if (f.blur > 0.05) parts.push(`blur(${(f.blur * s).toFixed(2)}px)`);
  const brightness = Math.pow(2, f.exposure * 0.65) * (1 + f.temperature * 0.0012);
  if (Math.abs(brightness - 1) > 0.004) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(f.contrast) > 0.4) parts.push(`contrast(${(1 + f.contrast / 100 * 0.7).toFixed(3)})`);
  if (Math.abs(f.saturation) > 0.4) parts.push(`saturate(${(1 + f.saturation / 100 * 0.85).toFixed(3)})`);
  if (Math.abs(f.temperature) > 0.5) parts.push(`sepia(${clamp(Math.abs(f.temperature) / 220, 0, 0.5).toFixed(3)})`);
  return parts.join(' ');
}

function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, W: number, H: number): void {
  if (!sw || !sh) return;
  const s = Math.max(W / sw, H / sh); const dw = sw * s, dh = sh * s;
  // Callers translate the context to the frame centre first, so draw around the origin.
  ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
}

function applyWindowMask(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, b: HTMLCanvasElement, bctx: CanvasRenderingContext2D, W: number, H: number, g: Grade): void {
  const w = g.window; bctx.clearRect(0, 0, W, H); bctx.save();
  if (!w.invert) { bctx.drawImage(layer, 0, 0); bctx.globalCompositeOperation = 'destination-in'; }
  else { bctx.drawImage(layer, 0, 0); bctx.globalCompositeOperation = 'destination-out'; }
  const cx = w.x * W, cy = w.y * H; const rx = Math.max(4, w.w * W / 2), ry = Math.max(4, w.h * H / 2);
  const feather = clamp(w.feather, 0, 0.98);
  if (w.shape === 'ellipse') {
    bctx.translate(cx, cy); bctx.scale(rx, ry);
    const grad = bctx.createRadialGradient(0, 0, Math.max(0, 1 - feather), 0, 0, 1);
    grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.75, `rgba(0,0,0,${(0.7 + 0.25 * (1 - feather)).toFixed(2)})`); grad.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = grad; bctx.beginPath(); bctx.arc(0, 0, 1, 0, Math.PI * 2); bctx.fill();
  } else {
    const x0 = cx - rx, y0 = cy - ry, rw = rx * 2, rh = ry * 2; const pad = Math.max(0, feather * Math.min(rx, ry) * 0.6);
    bctx.filter = pad > 0.5 ? `blur(${pad.toFixed(1)}px)` : 'none';
    bctx.fillStyle = '#000'; bctx.fillRect(x0 + pad * 0.3, y0 + pad * 0.3, rw - pad * 0.6, rh - pad * 0.6);
  }
  bctx.restore(); ctx.clearRect(0, 0, W, H); ctx.drawImage(b, 0, 0);
}

function currentFxFilter(grade: Grade, plan: FxPlan, W: number): string {
  return [gradeCss(grade), fxFilterString(plan.baseFilters, W)].filter(Boolean).join(' ');
}

/** Applies a linked imported LUT ('user:<id>') pixel-by-pixel to the layer canvas. Missing/unloaded LUTs are skipped here; export fails clearly instead. */
function applyLinkedLut(actx: CanvasRenderingContext2D, W: number, H: number, grade: Grade): void {
  const id = lutIdFromRef(grade.lut); if (!id) return;
  const table = getLut(id); if (!table) return;
  applyLutToCanvas(actx, W, H, table);
}

function drawMediaLayer(
  ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, W: number, H: number,
  grade: Grade, filters: FxFilters, filters2: string, opacity: number, tx: { scale: number; x: number; y: number; angle: number }, windowMask: Grade['window'] | null,
  buffers: { a: HTMLCanvasElement; actx: CanvasRenderingContext2D; b: HTMLCanvasElement; bctx: CanvasRenderingContext2D },
): void {
  const { a, actx, b, bctx } = buffers;
  actx.save(); actx.setTransform(1, 0, 0, 1, 0, 0); actx.globalCompositeOperation = 'source-over'; actx.globalAlpha = 1; actx.filter = 'none';
  actx.clearRect(0, 0, W, H);
  actx.filter = [filters2, fxFilterString(filters, W)].filter(Boolean).join(' ') || 'none';
  const angleRad = tx.angle * Math.PI / 180;
  actx.translate(W / 2 + tx.x, H / 2 + tx.y);
  if (Math.abs(angleRad) > 0.0001) actx.rotate(angleRad);
  if (Math.abs(tx.scale - 1) > 0.0001) actx.scale(tx.scale, tx.scale);
  drawCover(actx, src, sw, sh, W, H);
  actx.restore();
  // Grade colour washes
  actx.save(); actx.setTransform(1, 0, 0, 1, 0, 0);
  for (const ov of gradeOverlays(grade)) {
    actx.globalCompositeOperation = ov.mode; actx.globalAlpha = ov.alpha; actx.fillStyle = ov.color; actx.fillRect(0, 0, W, H);
  }
  actx.restore();
  applyLinkedLut(actx, W, H, grade);
  const w = windowMask && windowMask.enabled ? windowMask : grade.window && grade.window.enabled ? grade.window : null;
  if (w) { applyWindowMask(actx, a, b, bctx, W, H, { ...grade, window: w }); }
  ctx.save(); ctx.globalAlpha *= clamp(opacity, 0, 1); ctx.drawImage(a, 0, 0); ctx.restore();
}

function drawTextWithSpacing(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacingPx: number, align: CanvasTextAlign = 'center'): void {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  const supports = 'letterSpacing' in ctx;
  if (supports) (c.letterSpacing as string) = `${spacingPx.toFixed(2)}px`;
  ctx.textAlign = align; ctx.fillText(text, x, y);
  if (supports) (c.letterSpacing as string) = '0px';
}

function drawTitle(ctx: CanvasRenderingContext2D, title: TitleStyle, W: number, H: number, alpha: number): void {
  const S = H / 1080; const style = title.styleId || 'cinematic'; const accent = title.accent || '#f0a24b'; const color = title.color || '#ffffff';
  const align = title.align || 'center'; const x = (title.x ?? 0.5) * W; const y = (title.y ?? 0.46) * H;
  const mainPx = (title.size === 'large' ? 112 : title.size === 'medium' ? 70 : 40) * S * (style === 'cinematic' ? 1.08 : 1);
  const subPx = Math.max(15 * S, mainPx * 0.24);
  ctx.save(); ctx.globalAlpha = alpha;
  // Scrim / decorations
  if (style === 'cinematic') {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(0.35, 'rgba(0,0,0,0.05)'); g.addColorStop(0.62, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (style === 'editorial') {
    const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.7, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.textBaseline = 'middle';
  const fontFamily = '"Inter", "Helvetica Neue", Arial, sans-serif';
  const lines = String(title.text || '').split('\n');
  const lineH = mainPx * 1.08; const totalH = lines.length * lineH; const startY = y - (title.subtext ? totalH / 2 : totalH / 2);
  ctx.fillStyle = color; ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 14 * S; ctx.shadowOffsetY = 3 * S;
  ctx.font = `${style === 'editorial' ? 800 : 700} ${mainPx.toFixed(1)}px ${fontFamily}`;
  const spacing = style === 'cinematic' ? mainPx * 0.085 : style === 'editorial' ? 0 : mainPx * 0.035;
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  const setSpacing = (v: number) => { if ('letterSpacing' in ctx) c.letterSpacing = `${v.toFixed(2)}px`; };
  lines.forEach((line, i) => {
    setSpacing(spacing); ctx.textAlign = align; ctx.fillText(line, x, startY + lineH * (i + 0.5) - (title.subtext ? subPx * 0.25 : 0));
  });
  setSpacing(0);
  // Measure width for decorations and panels.
  let maxLineW = 0; for (const l of lines) { ctx.font = `700 ${mainPx.toFixed(1)}px ${fontFamily}`; const w = ctx.measureText(l).width; maxLineW = Math.max(maxLineW, w); }
  const decoAlpha = 1;
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  const leftX = align === 'center' ? x - maxLineW / 2 : align === 'right' ? x - maxLineW : x;
  if (style === 'lowerThird') {
    const pw = Math.min(W * 0.62, maxLineW + 150 * S); const ph = mainPx + (title.subtext ? 96 : 60) * S;
    const g = ctx.createLinearGradient(leftX - 34 * S, 0, leftX - 34 * S + pw + 70 * S, 0); g.addColorStop(0, 'rgba(5,8,13,0.84)'); g.addColorStop(0.8, 'rgba(5,8,13,0.58)'); g.addColorStop(1, 'rgba(5,8,13,0)');
    ctx.fillStyle = g; ctx.fillRect(leftX - 38 * S, startY - 32 * S, pw + 80 * S, ph);
    ctx.fillStyle = accent; ctx.fillRect(leftX - 38 * S, startY - 32 * S, 5 * S, ph);
  } else if (style === 'editorial' || style === 'chapter' || style === 'minimal') {
    ctx.fillStyle = accent; ctx.fillRect(leftX, startY - 36 * S, (style === 'minimal' ? 34 : 54) * S, Math.max(3, 4 * S));
  } else if (style === 'cinematic') {
    ctx.fillStyle = accent; ctx.fillRect(W / 2 - 26 * S, startY - 44 * S, 52 * S, Math.max(2, 3 * S));
  }
  ctx.globalAlpha = alpha;
  if (title.subtext) {
    ctx.font = `600 ${subPx.toFixed(1)}px ${fontFamily}`; ctx.fillStyle = style === 'cinematic' ? 'rgba(255,255,255,0.84)' : accent; ctx.textAlign = align;
    setSpacing(style === 'cinematic' ? subPx * 0.28 : subPx * 0.2);
    const subY = startY + totalH + (style === 'cinematic' ? 30 * S : 22 * S);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8 * S;
    ctx.fillText(title.subtext, x, subY); setSpacing(0);
  }
  ctx.restore();
}

function drawCaption(ctx: CanvasRenderingContext2D, text: string, W: number, H: number): void {
  const S = H / 1080; const px = Math.max(12, 39 * S * 0.84);
  const family = '"Inter", "Helvetica Neue", Arial, sans-serif';
  ctx.save(); ctx.font = `600 ${px}px ${family}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const maxW = W * 0.76; const words = text.split(/\s+/); const lines: string[] = []; let cur = '';
  for (const w of words) { const test = cur ? `${cur} ${w}` : w; if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test; } if (cur) lines.push(cur);
  const lineH = px * 1.3; const boxH = lines.length * lineH + px * 0.55; const tw = Math.min(maxW, Math.max(...lines.map(l => ctx.measureText(l).width)));
  const boxW = tw + px * 1.3; const bx = (W - boxW) / 2, by = H * 0.9 - boxH / 2;
  ctx.fillStyle = 'rgba(5,7,11,0.74)'; ctx.beginPath(); const r = 5 * (W / 960); ctx.roundRect(bx, by, boxW, boxH, r); ctx.fill();
  ctx.fillStyle = '#e8612c'; ctx.fillRect(bx, by, 3 * (W / 960), boxH);
  ctx.fillStyle = '#ffffff';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, by + px * 0.34 + lineH * (i + 0.5)));
  ctx.restore();
}

function drawFxLayerText(ctx: CanvasRenderingContext2D, layer: FxLayer, W: number, H: number, baseAlpha: number): void {
  if (!layer.text) return; const S = H / 1080; const t = layer.text; const px = Math.max(10, t.size * S * 1.35);
  ctx.save(); ctx.globalAlpha *= clamp((layer.opacity ?? 1) * baseAlpha, 0, 1);
  ctx.font = `700 ${px.toFixed(1)}px "Inter", "Helvetica Neue", Arial, sans-serif`; ctx.fillStyle = t.color || '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 10 * (W / 1920) + 4; ctx.shadowOffsetY = 2;
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }; if ('letterSpacing' in ctx) c.letterSpacing = `${(t.tracking || 0) * (W / 1920)}px`;
  ctx.fillText(t.text || '', clamp(t.x, 0, 1) * W, clamp(t.y, 0, 1) * H);
  if ('letterSpacing' in ctx) c.letterSpacing = '0px';
  ctx.restore();
}

export function drawProgramFrame(ctx: CanvasRenderingContext2D, W: number, H: number, project: Project, frame: number, opts: { showCaptions?: boolean; guides?: boolean; showWindow?: boolean } = {}): void {
  const fps = project.settings.fps;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const buffers = getBuffers(W, H);
  const videoTracks = project.tracks.filter(t => t.kind === 'video').map(t => t.id).reverse(); // bottom → top
  for (const trackId of videoTracks) {
    const track = project.tracks.find(t => t.id === trackId); if (track?.hidden) continue;
    const clips = project.clips.filter(c => c.trackId === trackId && frame >= c.start && frame < clipEnd(c)).sort((a, b) => a.start - b.start);
    for (const clip of clips) {
      const alpha = clipAlphaAt(clip, frame); if (alpha <= 0.001) continue;
      if (clip.kind === 'title') { if (clip.title) drawTitle(ctx, clip.title, W, H, alpha); continue; }
      const media = project.media.find(m => m.id === clip.mediaId); if (!media || media.kind === 'audio') continue;
      let source: CanvasImageSource | null = null; let sw = 0, sh = 0;
      if (media.kind === 'image') { const img = getImage(media.url); if (img) { source = img; sw = img.naturalWidth; sh = img.naturalHeight; } }
      else {
        const el = mediaPool.get(clip.id) as HTMLVideoElement | undefined;
        if (el && el.readyState >= 2 && el.videoWidth) { source = el; sw = el.videoWidth; sh = el.videoHeight; }
      }
      if (!source || !sw || !sh) continue;
      const grade = combineGradeNodes(clip.gradeNodes);
      const plan = evalFusionComp(clip.fusion);
      const baseOpacity = clipAlphaAt(clip, frame) * (plan.baseOpacity ?? 1);
      const tx = {
        scale: ((clip.transform?.scale ?? 100) / 100) * ((plan.baseTransform?.scale ?? 100) / 100),
        x: ((clip.transform?.positionX || 0) + (plan.baseTransform?.x || 0)) * W / 100,
        y: ((clip.transform?.positionY || 0) + (plan.baseTransform?.y || 0)) * H / 100,
        angle: (clip.transform?.rotation || 0) + (plan.baseTransform?.angle || 0),
      };
      drawMediaLayer(ctx, source, sw, sh, W, H, grade, { blur: 0, exposure: 0, contrast: 0, saturation: 0, temperature: 0 }, currentFxFilter(grade, plan, W), baseOpacity, tx, null, buffers);
      // Fusion foreground layers
      for (const layer of plan.layers || []) {
        const lAlpha = clamp((layer.opacity ?? 1) * clipAlphaAt(clip, frame), 0, 1); if (lAlpha <= 0.002) continue;
        if (layer.kind === 'source') {
          const lt = layer.transform || { scale: 100, x: 0, y: 0, angle: 0 };
          drawMediaLayer(ctx, source, sw, sh, W, H, grade, layer.filters || { blur: 0, exposure: 0, contrast: 0, saturation: 0, temperature: 0 }, '', lAlpha,
            { scale: tx.scale * (lt.scale / 100), x: tx.x + lt.x * W / 100, y: tx.y + lt.y * H / 100, angle: tx.angle + (lt.angle || 0) },
            null, buffers);
        } else if (layer.kind === 'solid') {
          ctx.save(); ctx.globalAlpha *= lAlpha; ctx.fillStyle = layer.color || '#000'; ctx.fillRect(0, 0, W, H); ctx.restore();
        } else if (layer.kind === 'text') drawFxLayerText(ctx, layer, W, H, clipAlphaAt(clip, frame));
      }
    }
  }
  // Burned-in caption preview
  if (opts.showCaptions) {
    const cue = project.captions.find(c => c.enabled !== false && frame >= c.start && frame < c.end);
    if (cue) drawCaption(ctx, cue.text, W, H);
  }
  // Safe-area guides
  if (opts.guides) {
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.setLineDash([5, 5]);
    ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9); ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
    ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}

// Active program canvas registry, used by video scopes and gallery capture.
let activeProgramCanvas: HTMLCanvasElement | null = null;
const programCanvasSubs = new Set<(c: HTMLCanvasElement | null) => void>();
export function registerProgramCanvas(canvas: HTMLCanvasElement | null): () => void {
  activeProgramCanvas = canvas; programCanvasSubs.forEach(fn => fn(canvas));
  return () => { if (activeProgramCanvas === canvas) { activeProgramCanvas = null; programCanvasSubs.forEach(fn => fn(null)); } };
}
export function getProgramCanvas(): HTMLCanvasElement | null { return activeProgramCanvas; }
export function onProgramCanvas(fn: (c: HTMLCanvasElement | null) => void): () => void { programCanvasSubs.add(fn); return () => { programCanvasSubs.delete(fn); }; }

export function seekSourceTime(clip: TimelineClip, frame: number, fps: number): number {
  return Math.max(0, (clip.sourceIn + (frame - clip.start) * (clip.speed || 1)) / fps);
}
