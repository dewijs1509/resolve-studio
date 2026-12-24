export const MIN_CLIP_FRAMES = 6;

export function framesToSec(frames: number, fps: number): number {
  return frames / (fps || 24);
}

export function secToFrames(sec: number, fps: number): number {
  return Math.round(sec * (fps || 24));
}

export function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

/** SMPTE timecode HH:MM:SS:FF from integer frames. */
export function timecode(frames: number, fps: number, dropFrame = false): string {
  const f = Math.max(0, Math.round(frames));
  const rate = fps || 24;
  const base = Math.round(rate);
  const totalSeconds = Math.floor(f / rate);
  let ff = Math.floor(f - totalSeconds * rate);
  let ss = totalSeconds % 60;
  let mm = Math.floor(totalSeconds / 60) % 60;
  let hh = Math.floor(totalSeconds / 3600);
  if (rate === 23.976 || rate === 24) {
    const totalBase = Math.floor(f / rate * 24 + 1e-6);
    ff = totalBase % 24; ss = Math.floor(totalBase / 24) % 60; mm = Math.floor(totalBase / 1440) % 60; hh = Math.floor(totalBase / 86400);
  }
  if (Math.abs(rate - 23.976) < 0.02 && ff >= 24) ff = 23;
  void base; void dropFrame;
  return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}:${pad2(Math.min(Math.round(ff), Math.ceil(rate) - 1))}`;
}

export function secondsTimecode(sec: number, fps = 24): string {
  return timecode(Math.round(sec * fps), fps);
}

export function formatClock(sec: number): string {
  if (!Number.isFinite(sec)) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; let v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function uid(prefix = 'id'): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
}
