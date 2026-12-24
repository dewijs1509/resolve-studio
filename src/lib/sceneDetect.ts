// Real scene-cut detection in the browser: samples frames and scores visual discontinuities.
import { useStore } from '../store';
import type { MediaItem } from '../types';

export interface SceneCut { time: number; score: number; }
export interface SceneDetectResult { cuts: SceneCut[]; sampled: number; duration: number; message: string; }

function waitSeek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false; const finish = () => { if (done) return; done = true; video.removeEventListener('seeked', finish); clearTimeout(timer); resolve(); };
    const timer = setTimeout(finish, 900);
    video.addEventListener('seeked', finish);
    try { video.currentTime = time; } catch { finish(); }
  });
}

export async function detectScenes(media: MediaItem, onProgress?: (pct: number) => void): Promise<SceneDetectResult> {
  if (typeof document === 'undefined') return { cuts: [], sampled: 0, duration: 0, message: 'Scene detection needs a browser window.' };
  if (media.kind !== 'video') return { cuts: [], sampled: 0, duration: 0, message: 'Scene detection works on video clips. Select a video clip or title first.' };
  const url = media.proxyUrl || media.url; const duration = media.duration;
  if (!duration || duration < 0.5) return { cuts: [], sampled: 0, duration, message: 'Clip is too short for scene detection.' };
  const video = document.createElement('video'); video.src = url; video.muted = true; video.playsInline = true; video.preload = 'auto'; video.crossOrigin = 'anonymous';
  video.style.cssText = 'position:fixed;left:-10000px;top:0;width:64px;height:36px;opacity:0;pointer-events:none;';
  document.body.appendChild(video);
  const cleanup = () => { try { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); } catch { /* ignore */ } };
  try {
    await new Promise<void>((resolve, reject) => {
      const ok = () => resolve(); const fail = () => reject(new Error('Could not decode this clip for scene detection.'));
      video.addEventListener('loadeddata', ok, { once: true }); video.addEventListener('error', fail, { once: true }); setTimeout(() => { if (video.readyState >= 2) resolve(); else reject(new Error('Timed out while loading video for scene detection.')); }, 8000);
    });
    const W = 160, H = 90; const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const ctx = canvas.getContext('2d', { willReadFrequently: true }); if (!ctx) throw new Error('Canvas 2D is unavailable.');
    const step = Math.max(0.2, Math.min(0.5, duration / 140));
    const times: number[] = []; for (let t = Math.min(0.25, duration * 0.1); t < duration - 0.08; t += step) times.push(t);
    let prev: Float32Array | null = null; const raw: Array<{ time: number; score: number }> = [];
    for (let i = 0; i < times.length; i++) {
      await waitSeek(video, times[i]);
      ctx.drawImage(video, 0, 0, W, H);
      const data = ctx.getImageData(0, 0, W, H).data; const luma = new Float32Array(W * H);
      for (let p = 0, j = 0; p < data.length; p += 4, j++) luma[j] = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]);
      if (prev) {
        let diff = 0; let chroma = 0;
        for (let j = 0; j < luma.length; j++) diff += Math.abs(luma[j] - prev[j]);
        for (let p = 0; p < data.length; p += 16) { chroma += Math.abs(data[p] - (prev[p / 4] || data[p])); }
        const mean = diff / luma.length; const score = Math.min(1, mean / 70);
        raw.push({ time: times[i], score });
      }
      prev = luma; onProgress?.(Math.round((i + 1) / times.length * 100));
    }
    // Adaptive threshold: a cut must stand well above the local baseline.
    const scores = raw.map(r => r.score); const cuts: SceneCut[] = [];
    for (let i = 2; i < raw.length - 1; i++) {
      const local = scores.slice(Math.max(0, i - 8), i + 5).filter((_, k) => k !== 2); const mean = local.reduce((a, b) => a + b, 0) / Math.max(1, local.length);
      const variance = local.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, local.length); const std = Math.sqrt(variance);
      const score = raw[i].score; const thresh = Math.max(0.115, mean + Math.max(0.07, 2.8 * std));
      const isPeak = score >= raw[i - 1].score && score >= raw[i + 1].score;
      if (score >= thresh && isPeak) {
        const last = cuts[cuts.length - 1]; const t = Math.max(0.1, raw[i].time - step * 0.5);
        if (!last || t - last.time > 0.6) cuts.push({ time: Math.round(t * 100) / 100, score: Math.round(score * 1000) / 1000 });
        else if (score > last.score) cuts[cuts.length - 1] = { time: last.time, score };
      }
    }
    return { cuts, sampled: raw.length, duration, message: cuts.length ? `${cuts.length} scene cut${cuts.length > 1 ? 's' : ''} detected across ${raw.length} sampled frames.` : `Analysed ${raw.length} sampled frames; no hard cuts were found in this clip.` };
  } finally { cleanup(); }
}

/** Runs detection on a timeline clip and writes markers into the shared project. */
export async function detectScenesForClip(clipId: string | null, onProgress?: (pct: number) => void): Promise<{ ok: boolean; detected: number; message: string; markers?: Array<{ time: number; frame: number; name: string; score: number }> }> {
  const st = useStore.getState(); const project = st.project; if (!project) return { ok: false, detected: 0, message: 'No project is open.' };
  const clip = (clipId ? project.clips.find(c => c.id === clipId) : null) || project.clips.find(c => c.id === st.selectedClipId) || project.clips.find(c => c.kind === 'video');
  if (!clip || clip.kind === 'title') return { ok: false, detected: 0, message: 'No video clip is available for scene detection. Select a video clip on the timeline.' };
  const media = project.media.find(m => m.id === clip.mediaId); if (!media) return { ok: false, detected: 0, message: 'The selected clip has no media.' };
  const res = await detectScenes(media, onProgress); const fps = project.settings.fps;
  const markers = res.cuts.map((cut, i) => {
    const timelineFrame = clip.start + Math.round(((cut.time * fps) - clip.sourceIn) / Math.max(clip.speed, 0.01));
    return { time: timelineFrame, frame: timelineFrame, name: `Scene ${i + 1} · auto`, score: cut.score };
  }).filter(m => m.frame > clip.start + 2 && m.frame < clip.start + clip.duration - 2);
  if (markers.length) {
    const clipStart = clip.start, clipEnd = clip.start + clip.duration;
    useStore.getState().mutate('Detect Scenes', p => ({
      ...p,
      markers: [...p.markers.filter(m => !(m.source === 'scene-detect' && m.time >= clipStart && m.time <= clipEnd)), ...markers.map(m => ({ id: `mk_scene_${m.frame}_${Math.random().toString(36).slice(2, 6)}`, time: m.frame, color: 'Cyan' as const, name: m.name, note: `Detected cut · score ${m.score} · clip ${clip.name}`, source: 'scene-detect' as const }))].sort((a, b) => a.time - b.time),
    }));
  }
  return { ok: true, detected: markers.length, message: res.message, markers };
}
