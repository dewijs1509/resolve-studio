import type { ClipTransition, MediaItem, Project, TimelineClip, TitleStyle, Track } from '../types';
import {
  CLIP_COLORS, DEFAULT_TRACKS, createGradeNode, defaultTransform, titleStylePreset,
} from './defaults';
import { MIN_CLIP_FRAMES, clamp, secToFrames, uid } from './time';

export const mediaFrames = (media: MediaItem, fps: number) => Math.max(1, Math.round(media.duration * fps));
export const clipEnd = (clip: TimelineClip) => clip.start + clip.duration;
export const getClip = (project: Project, id: string | null | undefined) => project.clips.find(c => c.id === id);
export const getMedia = (project: Project, id?: string | null) => project.media.find(m => m.id === id);
export const trackById = (project: Project, id: string) => project.tracks.find(t => t.id === id);
export const clipsOnTrack = (project: Project, trackId: string) => project.clips.filter(c => c.trackId === trackId).sort((a, b) => a.start - b.start);
export const timelineEnd = (project: Project) => project.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
export const clipAt = (clip: TimelineClip, frame: number) => frame >= clip.start && frame < clipEnd(clip);
export const activeClips = (project: Project, frame: number, kind?: 'video' | 'audio') =>
  project.clips.filter(c => clipAt(c, frame) && (!kind || (kind === 'audio' ? c.kind === 'audio' : c.kind !== 'audio')));

export function linkedIds(project: Project, clip: TimelineClip): string[] {
  if (!clip.linkGroup) return [clip.id];
  return project.clips.filter(c => c.linkGroup === clip.linkGroup).map(c => c.id);
}

export function sourceTotalFrames(project: Project, clip: TimelineClip): number {
  if (clip.kind === 'title') return Number.MAX_SAFE_INTEGER;
  const media = getMedia(project, clip.mediaId);
  if (!media) return Math.max(clip.sourceIn + clip.duration * clip.speed, 1);
  return Math.max(secToFrames(media.duration, project.settings.fps), 1);
}

export function clipSourceAvailability(project: Project, clip: TimelineClip): number {
  if (clip.kind === 'title') return Number.MAX_SAFE_INTEGER;
  const total = sourceTotalFrames(project, clip);
  return Math.max(0, Math.floor((total - clip.sourceIn) / Math.max(clip.speed, 0.01)));
}

/** Alpha at a timeline frame including fades and dissolve transitions. */
export function clipAlphaAt(clip: TimelineClip, frame: number): number {
  const local = frame - clip.start;
  if (local < 0 || local >= clip.duration) return 0;
  let a = (clip.opacity / 100) * (clip.transform.opacity / 100);
  if (clip.fadeIn > 0) a *= clamp(local / clip.fadeIn, 0, 1);
  if (clip.fadeOut > 0) a *= clamp((clip.duration - local) / clip.fadeOut, 0, 1);
  if (clip.transitionIn) { const d = Math.min(clip.transitionIn.duration, clip.duration / 2); a *= clamp(local / d, 0, 1); }
  if (clip.transitionOut) { const d = Math.min(clip.transitionOut.duration, clip.duration / 2); a *= clamp((clip.duration - local) / d, 0, 1); }
  return clamp(a, 0, 1);
}

export function snapFrame(project: Project, frame: number, thresholdFrames: number, playhead: number, excludeIds: string[] = []): { frame: number; snapped: boolean } {
  const candidates = new Set<number>([0, Math.round(playhead)]);
  for (const c of project.clips) { if (excludeIds.includes(c.id)) continue; candidates.add(c.start); candidates.add(clipEnd(c)); }
  for (const m of project.markers) candidates.add(m.time);
  let best = frame; let bestDist = thresholdFrames;
  for (const cand of candidates) {
    const d = Math.abs(cand - frame);
    if (d <= bestDist) { bestDist = d; best = cand; }
  }
  return { frame: best, snapped: best !== frame };
}

function overwriteTrack(clips: TimelineClip[], trackId: string, rangeStart: number, rangeEnd: number, excludeIds: string[]): TimelineClip[] {
  if (rangeEnd <= rangeStart) return clips;
  const out: TimelineClip[] = [];
  for (const c of clips) {
    if (c.trackId !== trackId || excludeIds.includes(c.id)) { out.push(c); continue; }
    const cs = c.start; const ce = clipEnd(c);
    if (ce <= rangeStart || cs >= rangeEnd) { out.push(c); continue; }
    // Fully covered → remove
    if (cs >= rangeStart && ce <= rangeEnd) continue;
    // Fully spans the overwritten range → split around it
    if (cs < rangeStart && ce > rangeEnd) {
      const leftDur = rangeStart - cs; const rightDur = ce - rangeEnd;
      const left: TimelineClip = { ...c, duration: leftDur, transitionOut: undefined };
      const right: TimelineClip = {
        ...structuredClone(c), id: uid('clip'), start: rangeEnd, duration: rightDur,
        sourceIn: c.sourceIn + Math.round((rangeEnd - cs) * c.speed), transitionIn: undefined, activeGradeNodeId: c.activeGradeNodeId,
      };
      // Rebind the active grade node id to the clone's copied node (same id in copy, so keep consistent).
      out.push(left, right); continue;
    }
    // Overlap on the right side → trim the end
    if (cs < rangeStart) { out.push({ ...c, duration: rangeStart - cs, transitionOut: undefined }); continue; }
    // Overlap on the left side → trim the start
    const shift = rangeEnd - cs;
    out.push({ ...c, start: rangeEnd, duration: ce - rangeEnd, sourceIn: c.sourceIn + Math.round(shift * c.speed), transitionIn: undefined });
  }
  return out;
}

export interface MoveResult { project: Project; clipIds: string[]; blocked?: string; }

export function placeNewClip(project: Project, clip: TimelineClip, overwrite = true, linkClips: TimelineClip[] = []): Project {
  const newIds = [clip.id, ...linkClips.map(c => c.id)];
  let clips = project.clips;
  for (const c of [clip, ...linkClips]) {
    if (overwrite) clips = overwriteTrack(clips, c.trackId, c.start, clipEnd(c), newIds);
  }
  return { ...project, clips: [...clips, clip, ...linkClips] };
}

export function moveClip(project: Project, clipId: string, targetTrackId: string, newStartRaw: number, overwrite = true, cascadeLinks = true): MoveResult {
  const clip = getClip(project, clipId);
  if (!clip) return { project, clipIds: [], blocked: 'Clip not found.' };
  const target = trackById(project, targetTrackId);
  if (!target) return { project, clipIds: [], blocked: 'Track not found.' };
  const clipIsAudio = clip.kind === 'audio';
  if ((target.kind === 'audio') !== clipIsAudio) return { project, clipIds: [], blocked: clipIsAudio ? 'Audio clips can only move to audio tracks.' : 'Video clips can only move to video tracks.' };
  if (clip.locked || target.locked) return { project, clipIds: [clipId], blocked: 'The clip or track is locked.' };
  const newStart = Math.max(0, Math.round(newStartRaw));
  const delta = newStart - clip.start;
  const movingIds = cascadeLinks ? linkedIds(project, clip) : [clipId];
  let clips = project.clips;
  if (overwrite) {
    clips = overwriteTrack(clips, target.id, newStart, newStart + clip.duration, movingIds);
    if (cascadeLinks) for (const other of project.clips) {
      if (other.id !== clipId && movingIds.includes(other.id)) {
        const ns = Math.max(0, other.start + delta);
        clips = overwriteTrack(clips, other.trackId, ns, ns + other.duration, movingIds);
      }
    }
  }
  clips = clips.map(c => {
    if (c.id === clipId) return { ...c, trackId: target.id, start: newStart };
    if (cascadeLinks && movingIds.includes(c.id)) return { ...c, start: Math.max(0, c.start + delta) };
    return c;
  });
  return { project: { ...project, clips }, clipIds: movingIds };
}

export function placeMediaOnTimeline(project: Project, media: MediaItem, opts: { atFrame?: number; append?: boolean; ripple?: boolean; linkAudio?: boolean; trackId?: string; sourceIn?: number; durationFrames?: number } = {}): { project: Project; clipIds: string[] } {
  const fps = project.settings.fps;
  const isAudio = media.kind === 'audio';
  const targetTrack = (opts.trackId && trackById(project, opts.trackId)) || project.tracks.find(t => t.name === (isAudio ? 'A1' : 'V1')) || project.tracks.find(t => t.kind === (isAudio ? 'audio' : 'video'));
  if (!targetTrack) return { project, clipIds: [] };
  const audioTrack = project.tracks.find(t => t.name === 'A1') || project.tracks.find(t => t.kind === 'audio');
  const fullDur = media.kind === 'image' ? secToFrames(5, fps) : Math.max(MIN_CLIP_FRAMES, secToFrames(media.duration, fps));
  const srcIn = Math.max(0, Math.round(opts.sourceIn ?? 0));
  const dur = Math.max(MIN_CLIP_FRAMES, Math.min(Math.round(opts.durationFrames ?? fullDur), Math.max(MIN_CLIP_FRAMES, fullDur - srcIn)));
  let start = opts.atFrame ?? 0;
  const linkAudio = !!opts.linkAudio && !isAudio && (media.kind === 'video') && !!media.hasAudio && !!audioTrack;
  const tracksToConsider = [targetTrack.id, ...(linkAudio && audioTrack ? [audioTrack.id] : [])];
  if (opts.append) {
    start = Math.max(0, ...project.clips.filter(c => tracksToConsider.includes(c.trackId)).map(clipEnd));
  }
  start = Math.max(0, Math.round(start));
  const color = CLIP_COLORS[Math.floor(Math.random() * 4)];
  const vClip: TimelineClip = {
    id: uid('clip'), name: media.name, kind: isAudio ? 'audio' : 'video', mediaId: media.id, trackId: targetTrack.id,
    start, duration: dur, sourceIn: srcIn, color: isAudio ? '#3d8f8a' : color, opacity: 100, volume: 0, fadeIn: 0, fadeOut: 0, speed: 1,
    includeAudio: false, transform: defaultTransform(), gradeNodes: [createGradeNode('Node 01', {}, 40, 330)],
  };
  vClip.activeGradeNodeId = vClip.gradeNodes[0].id;
  const linked: TimelineClip[] = [];
  if (linkAudio && audioTrack) {
    const lg = uid('link');
    vClip.linkGroup = lg;
    linked.push({
      id: uid('clip'), name: media.name, kind: 'audio', mediaId: media.id, trackId: audioTrack.id, start, duration: dur, sourceIn: srcIn,
      color: '#3d8f8a', opacity: 100, volume: 0, fadeIn: 4, fadeOut: 6, speed: 1, linkGroup: lg, includeAudio: false,
      transform: defaultTransform(), gradeNodes: [createGradeNode('Node 01', {}, 40, 330)],
    });
  }
  let p = project;
  if (opts.ripple) {
    const shift = dur;
    p = { ...p, clips: p.clips.map(c => (tracksToConsider.includes(c.trackId) && c.start >= start ? { ...c, start: c.start + shift } : c)) };
  }
  p = placeNewClip(p, vClip, !opts.ripple, linked);
  return { project: p, clipIds: [vClip.id, ...linked.map(c => c.id)] };
}

export function removeClips(project: Project, ids: string[], ripple: boolean): Project {
  const toRemove = new Set(ids);
  // Include linked partners.
  for (const c of project.clips) if (toRemove.has(c.id) && c.linkGroup) for (const l of project.clips) if (l.linkGroup === c.linkGroup) toRemove.add(l.id);
  if (!ripple) return { ...project, clips: project.clips.filter(c => !toRemove.has(c.id)) };
  // Ripple: close the removed duration on each track.
  const removedByTrack = new Map<string, Array<{ start: number; end: number }>>();
  for (const c of project.clips) if (toRemove.has(c.id)) {
    const arr = removedByTrack.get(c.trackId) || []; arr.push({ start: c.start, end: clipEnd(c) }); removedByTrack.set(c.trackId, arr);
  }
  const clips = project.clips.filter(c => !toRemove.has(c.id)).map(c => {
    const ranges = removedByTrack.get(c.trackId); if (!ranges) return c;
    let shift = 0;
    for (const r of ranges) if (r.end <= c.start) shift += r.end - r.start;
    return shift ? { ...c, start: c.start - shift } : c;
  });
  return { ...project, clips };
}

export function splitAtFrame(project: Project, frame: number, opts: { trackIds?: string[]; onlyClipIds?: string[]; linked?: boolean } = {}): Project {
  let targets = project.clips.filter(c => clipAt(c, frame) && frame - c.start >= MIN_CLIP_FRAMES && clipEnd(c) - frame >= MIN_CLIP_FRAMES);
  if (opts.trackIds?.length) targets = targets.filter(c => opts.trackIds!.includes(c.trackId));
  if (opts.onlyClipIds?.length) {
    const groups = new Set(project.clips.filter(c => opts.onlyClipIds!.includes(c.id)).map(c => c.linkGroup).filter(Boolean));
    targets = opts.linked === false
      ? targets.filter(c => opts.onlyClipIds!.includes(c.id))
      : targets.filter(c => opts.onlyClipIds!.includes(c.id) || (c.linkGroup && groups.has(c.linkGroup)));
  }
  if (!targets.length) return project;
  const byGroup = new Map<string, TimelineClip[]>();
  for (const c of targets) { const key = c.linkGroup || `solo:${c.id}`; const arr = byGroup.get(key) || []; arr.push(c); byGroup.set(key, arr); }
  let clips = [...project.clips];
  for (const [, group] of byGroup) {
    const leftLink = group.length > 1 ? uid('link') : undefined; const rightLink = group.length > 1 ? uid('link') : undefined;
    for (const c of group) {
      const idx = clips.findIndex(x => x.id === c.id); if (idx < 0) continue;
      const orig = clips[idx]; const leftDur = frame - orig.start; const rightDur = clipEnd(orig) - frame;
      const right: TimelineClip = {
        ...structuredClone(orig), id: uid('clip'), start: frame, duration: rightDur, sourceIn: orig.sourceIn + Math.round(leftDur * orig.speed),
        transitionIn: undefined, linkGroup: rightLink,
      };
      if (right.fusion?.activeNodeId) right.fusion = undefined; // keep compositing on the left half
      const left: TimelineClip = { ...orig, duration: leftDur, transitionOut: undefined, linkGroup: leftLink };
      clips.splice(idx, 1, left, right);
    }
  }
  return { ...project, clips };
}

export function trimEdge(project: Project, clipId: string, edge: 'left' | 'right', newFrameRaw: number, ripple = false): Project {
  const clip = getClip(project, clipId); if (!clip || clip.locked) return project;
  const fps = project.settings.fps; const end = clipEnd(clip); let newFrame = Math.round(newFrameRaw);
  if (edge === 'left') {
    const maxLeftShift = clip.kind === 'title' ? clip.start : Math.floor(clip.sourceIn / Math.max(clip.speed, 0.01));
    const minStart = Math.max(0, clip.start - maxLeftShift);
    const maxStart = end - MIN_CLIP_FRAMES;
    newFrame = clamp(newFrame, minStart, maxStart);
    const delta = newFrame - clip.start; if (delta === 0) return project;
    const srcDelta = Math.round(delta * clip.speed);
    let clips = project.clips.map(c => {
      if (c.id === clipId) {
        const dur = end - newFrame;
        return { ...c, start: newFrame, duration: dur, sourceIn: Math.max(0, c.sourceIn + srcDelta), transitionIn: c.transitionIn && c.transitionIn.duration > dur / 2 ? { ...c.transitionIn, duration: Math.floor(dur / 2) } : c.transitionIn };
      }
      if (ripple && c.trackId === clip.trackId && c.id !== clipId && c.start >= end) return { ...c, start: Math.max(newFrame + MIN_CLIP_FRAMES, c.start + delta) };
      return c;
    });
    // keep ordering invariant
    clips = clips.filter(c => c.duration >= 1);
    return { ...project, clips };
  }
  const avail = clipSourceAvailability(project, clip);
  const maxEnd = clip.kind === 'title' ? Number.MAX_SAFE_INTEGER : clip.start + avail;
  newFrame = clamp(newFrame, clip.start + MIN_CLIP_FRAMES, maxEnd);
  const delta = newFrame - end; if (delta === 0) return project;
  return {
    ...project,
    clips: project.clips.map(c => {
      if (c.id === clipId) {
        const dur = newFrame - c.start;
        return { ...c, duration: dur, transitionOut: c.transitionOut && c.transitionOut.duration > dur / 2 ? { ...c.transitionOut, duration: Math.floor(dur / 2) } : c.transitionOut };
      }
      if (ripple && c.trackId === clip.trackId && c.start >= end) return { ...c, start: Math.max(newFrame, c.start + delta) };
      return c;
    }),
  };
}

export function rollEdge(project: Project, clipId: string, side: 'left' | 'right', newBoundaryRaw: number): Project {
  const clip = getClip(project, clipId); if (!clip) return project;
  const sameTrack = clipsOnTrack(project, clip.trackId);
  const idx = sameTrack.findIndex(c => c.id === clipId); if (idx < 0) return project;
  if (side === 'left') {
    if (idx === 0) return project;
    const prev = sameTrack[idx - 1]; if (clipEnd(prev) !== clip.start) return project;
    const prevAvail = clipSourceAvailability(project, prev);
    const lo = Math.max(prev.start + MIN_CLIP_FRAMES, clip.start - Math.floor(clip.sourceIn / Math.max(clip.speed, 0.01)));
    const hi = Math.min(prev.start + prevAvail, clipEnd(clip) - MIN_CLIP_FRAMES);
    const boundary = clamp(Math.round(newBoundaryRaw), lo, hi); const delta = boundary - clip.start; if (!delta) return project;
    return { ...project, clips: project.clips.map(c => {
      if (c.id === prev.id) return { ...c, duration: prev.duration + delta, transitionOut: undefined };
      if (c.id === clip.id) return { ...c, start: boundary, duration: clip.duration - delta, sourceIn: Math.max(0, c.sourceIn + Math.round(delta * c.speed)), transitionIn: undefined };
      return c;
    }) };
  }
  if (idx === sameTrack.length - 1) return project;
  const next = sameTrack[idx + 1]; if (clipEnd(clip) !== next.start) return project;
  const clipAvail = clipSourceAvailability(project, clip);
  const lo = Math.max(clip.start + MIN_CLIP_FRAMES, clipEnd(clip) - Math.floor(next.sourceIn / Math.max(next.speed, 0.01)));
  const hi = Math.min(clip.start + clipAvail, clipEnd(next) - MIN_CLIP_FRAMES);
  const boundary = clamp(Math.round(newBoundaryRaw), lo, hi); const delta = boundary - clipEnd(clip); if (!delta) return project;
  return { ...project, clips: project.clips.map(c => {
    if (c.id === clip.id) return { ...c, duration: clip.duration + delta, transitionOut: undefined };
    if (c.id === next.id) return { ...c, start: boundary, duration: next.duration - delta, sourceIn: Math.max(0, c.sourceIn + Math.round(delta * c.speed)), transitionIn: undefined };
    return c;
  }) };
}

export function slipClip(project: Project, clipId: string, deltaOutputFrames: number): Project {
  const clip = getClip(project, clipId); if (!clip || clip.kind === 'title') return project;
  const total = sourceTotalFrames(project, clip);
  const srcDelta = Math.round(deltaOutputFrames * clip.speed);
  const maxSource = Math.max(0, total - Math.round(clip.duration * clip.speed));
  const nextSource = clamp(clip.sourceIn + srcDelta, 0, maxSource);
  if (nextSource === clip.sourceIn) return project;
  return { ...project, clips: project.clips.map(c => c.id === clipId ? { ...c, sourceIn: nextSource } : c) };
}

export function slideClip(project: Project, clipId: string, newStartRaw: number): Project {
  const clip = getClip(project, clipId); if (!clip) return project;
  const sameTrack = clipsOnTrack(project, clip.trackId); const idx = sameTrack.findIndex(c => c.id === clipId);
  const prev = idx > 0 && clipEnd(sameTrack[idx - 1]) === clip.start ? sameTrack[idx - 1] : null;
  const next = idx >= 0 && idx < sameTrack.length - 1 && clipEnd(clip) === sameTrack[idx + 1].start ? sameTrack[idx + 1] : null;
  const prevAvail = prev ? clipSourceAvailability(project, prev) : 0;
  const nextMaxIn = next ? Math.floor(next.sourceIn / Math.max(next.speed, 0.01)) : 0;
  const lo = Math.max(prev ? prev.start + MIN_CLIP_FRAMES : 0, next ? clip.start - nextMaxIn : 0);
  const hi = Math.min(prev ? prev.start + prevAvail : Number.MAX_SAFE_INTEGER, next ? clipEnd(next) - MIN_CLIP_FRAMES - clip.duration : Number.MAX_SAFE_INTEGER);
  const ns = clamp(Math.round(newStartRaw), lo, Math.max(lo, hi)); const delta = ns - clip.start; if (!delta) return project;
  return { ...project, clips: project.clips.map(c => {
    if (c.id === clip.id) return { ...c, start: ns };
    if (prev && c.id === prev.id) return { ...c, duration: prev.duration + delta };
    if (next && c.id === next.id) return { ...c, start: next.start + delta, duration: next.duration - delta, sourceIn: Math.max(0, next.sourceIn + Math.round(delta * next.speed)) };
    return c;
  }) };
}

export function addMarker(project: Project, time: number, color: Project['markers'][number]['color'] = 'Orange', name = '', note = '', source: Project['markers'][number]['source'] = 'user'): Project {
  const marker = { id: uid('marker'), time: Math.max(0, Math.round(time)), color, name: name || `Marker ${project.markers.length + 1}`, note, source };
  return { ...project, markers: [...project.markers, marker].sort((a, b) => a.time - b.time) };
}

export function removeMarker(project: Project, id: string): Project {
  return { ...project, markers: project.markers.filter(m => m.id !== id) };
}

export function addTitleClip(project: Project, opts: { text?: string; subtext?: string; styleId?: TitleStyle['styleId']; atFrame?: number; duration?: number; trackId?: string } = {}): { project: Project; clipId: string } {
  const fps = project.settings.fps;
  const track = (opts.trackId && trackById(project, opts.trackId)) || project.tracks.find(t => t.name === 'V2') || project.tracks.find(t => t.kind === 'video');
  if (!track) return { project, clipId: '' };
  const styleId = opts.styleId || 'cinematic';
  const title: TitleStyle = { ...titleStylePreset(styleId), text: opts.text ?? 'YOUR STORY STARTS HERE', subtext: opts.subtext ?? '' };
  const start = Math.max(0, Math.round(opts.atFrame ?? 0));
  const dur = Math.max(MIN_CLIP_FRAMES, Math.round(opts.duration ?? secToFrames(4, fps)));
  const clip: TimelineClip = {
    id: uid('title'), name: title.text.slice(0, 32) || 'Title', kind: 'title', trackId: track.id, start, duration: dur, sourceIn: 0,
    color: '#8b6ee8', opacity: 100, volume: 0, fadeIn: 6, fadeOut: 8, speed: 1, transform: defaultTransform(),
    gradeNodes: [createGradeNode('Node 01', {}, 40, 330)], title,
  };
  clip.activeGradeNodeId = clip.gradeNodes[0].id;
  return { project: placeNewClip(project, clip), clipId: clip.id };
}

export function addTransition(project: Project, clipId: string, type: ClipTransition['type'], placement: 'in' | 'out' = 'in', duration?: number): Project {
  const clip = getClip(project, clipId); if (!clip) return project;
  const dur = Math.max(4, Math.min(duration ?? Math.min(12, Math.floor(clip.duration / 2)), Math.floor(clip.duration / 2)));
  return { ...project, clips: project.clips.map(c => c.id === clipId ? { ...c, [placement === 'in' ? 'transitionIn' : 'transitionOut']: { type, duration: dur } } : c) };
}

export function validateTimeline(project: Project): string[] {
  const issues: string[] = [];
  const byTrack = new Map<string, TimelineClip[]>();
  for (const c of project.clips) { if (c.duration < 1 || c.start < 0) issues.push(`Invalid range: ${c.name}`); const arr = byTrack.get(c.trackId) || []; arr.push(c); byTrack.set(c.trackId, arr); }
  for (const [trackId, list] of byTrack) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) if (list[i].start < clipEnd(list[i - 1])) issues.push(`Overlap on ${trackId}: ${list[i - 1].name} / ${list[i].name}`);
  }
  return issues;
}

export function duplicateClip(project: Project, clipId: string): { project: Project; clipId?: string } {
  const clip = getClip(project, clipId); if (!clip) return { project };
  const copy: TimelineClip = { ...structuredClone(clip), id: uid('clip'), start: clipEnd(clip), linkGroup: undefined };
  return { project: placeNewClip(project, copy, true), clipId: copy.id };
}

export function ensureTracks(project: Project): Track[] {
  return project.tracks.length ? project.tracks : DEFAULT_TRACKS;
}
