// Scriptable editing command layer. Used by the AI assistant, automation panel and MCP bridge.
import { useStore } from '../store';
import { api } from './api';
import type { ClipTransition, CommandResult, Marker, Project, TitleStyle, WorkspaceId } from '../types';
import { LUT_LOOKS, MARKER_COLORS, bakeLut, defaultGrade } from './defaults';
import { clipEnd, timelineEnd } from './edit';
import { combineGradeNodes } from './grade';
import { detectScenesForClip } from './sceneDetect';
import { clamp, timecode } from './time';

export type { CommandResult };

function parseTimecode(tc: string, fps: number): number | null {
  const m = String(tc).trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[:;](\d{1,2})$/); if (!m) return null;
  return (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * fps + Number(m[4]);
}
function fail(error: string): CommandResult { return { ok: false, error }; }
function ok(result: unknown, message?: string): CommandResult { return { ok: true, result, message }; }
function resolveClip(params: Record<string, unknown>, project: Project) {
  const st = useStore.getState(); const id = typeof params.clipId === 'string' ? params.clipId : null; const name = typeof params.name === 'string' ? params.name.toLowerCase() : typeof params.clipName === 'string' ? params.clipName.toLowerCase() : null;
  if (id) return project.clips.find(c => c.id === id) || null;
  if (name) return project.clips.find(c => c.name.toLowerCase().includes(name)) || project.clips.find(c => c.id.toLowerCase() === name) || null;
  return (st.selectedClipId ? project.clips.find(c => c.id === st.selectedClipId) : null) || null;
}
function summarize(p: Project) {
  const st = useStore.getState(); const fps = p.settings.fps; const end = timelineEnd(p);
  return {
    id: p.id, name: p.name, fps, resolution: `${p.settings.width}x${p.settings.height}`, durationFrames: end, durationSeconds: Number((end / fps).toFixed(3)), durationTimecode: timecode(end, fps),
    playheadFrames: Math.round(st.playhead), playheadSeconds: Number((st.playhead / fps).toFixed(3)), inPoint: st.inPoint, outPoint: st.outPoint, selectedClipId: st.selectedClipId,
    tracks: p.tracks.map(t => ({ id: t.id, kind: t.kind, label: t.label, hidden: !!t.hidden, muted: !!t.muted, locked: !!t.locked })),
    clips: p.clips.map(c => ({ id: c.id, name: c.name, kind: c.kind, trackId: c.trackId, mediaId: c.mediaId, startFrames: c.start, durationFrames: c.duration, startSec: Number((c.start / fps).toFixed(3)), durationSec: Number((c.duration / fps).toFixed(3)), gradeLabel: combineGradeNodes(c.gradeNodes).lut, hasFusion: !!c.fusion?.nodes?.length, linked: !!c.linkGroup })),
    markers: p.markers.map(m => ({ id: m.id, timeFrames: m.time, timeSec: Number((m.time / fps).toFixed(2)), name: m.name, color: m.color, note: m.note })),
    media: p.media.map(m => ({ id: m.id, name: m.name, kind: m.kind, durationSec: m.duration, folderId: m.folderId, tags: m.tags })),
    captions: p.captions.length, transcriptMediaIds: Object.keys(p.transcripts), bins: p.bins.map(b => ({ id: b.id, name: b.name })),
  };
}

export async function awaitRenderJob(jobId: string, timeoutMs = 300000): Promise<CommandResult> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const { job } = await api.getJob(jobId);
      if (job.status === 'Completed') return ok({ jobId, status: job.status, url: job.url, fileName: job.fileName, size: job.size, progress: 100 }, `Render complete: ${job.fileName}`);
      if (job.status === 'Failed' || job.status === 'Cancelled') return fail(job.error || `Render ${job.status.toLowerCase()}.`);
    } catch (err) { return fail((err as Error).message); }
    await new Promise(r => setTimeout(r, 800));
  }
  return fail('Render is still running after 5 minutes. Check the Deliver page for progress.');
}

export async function executeEditorCommand(type: string, params: Record<string, unknown> = {}, depth = 0): Promise<CommandResult> {
  const st = useStore.getState(); const project = st.project;
  if (type === 'batch') {
    if (depth > 0) return fail('Nested batch commands are not allowed.');
    const list = Array.isArray(params.commands) ? params.commands as Array<{ type: string; params?: Record<string, unknown> }> : [];
    if (!list.length) return fail('The batch has no commands.');
    const results: Array<{ type: string; ok: boolean; result?: unknown; error?: string; message?: string }> = [];
    for (const cmd of list) { const r = await executeEditorCommand(cmd.type, cmd.params || {}, depth + 1); results.push({ type: cmd.type, ...r }); }
    const failed = results.filter(r => !r.ok);
    return { ok: failed.length === 0, result: results, error: failed.length ? `${failed.length} of ${results.length} commands failed.` : undefined, message: `${results.length - failed.length} of ${results.length} commands completed.` };
  }
  if (!project && !['workspace.open'].includes(type)) return fail('No project is open.');
  try {
    switch (type) {
      case 'project.get_state': return ok(summarize(project!));
      case 'project.rename': { const name = String(params.name || '').trim(); if (!name) return fail('Name is required.'); useStore.getState().renameProject(name); return ok({ name }, `Project renamed to “${name}”.`); }
      case 'project.save': { await useStore.getState().saveNow(); const s = useStore.getState(); if (s.saveState === 'error') return fail(s.saveError || 'Save failed.'); return ok({ savedAt: s.lastSavedAt }, 'Project saved.'); }
      case 'playback.set_playhead': {
        const fps = project!.settings.fps; let frame: number | null = null;
        if (typeof params.frames === 'number') frame = params.frames; else if (typeof params.seconds === 'number') frame = Math.round(params.seconds * fps); else if (typeof params.timecode === 'string') frame = parseTimecode(params.timecode, fps);
        if (frame === null || !Number.isFinite(frame)) return fail('Provide frames, seconds or timecode (HH:MM:SS:FF).');
        frame = clamp(Math.round(frame), 0, timelineEnd(project!)); useStore.getState().setPlayhead(frame);
        return ok({ frame, seconds: Number((frame / fps).toFixed(3)), timecode: timecode(frame, fps) }, `Playhead moved to ${timecode(frame, fps)}.`);
      }
      case 'selection.select_clip': { const clip = resolveClip(params, project!); if (!clip) return fail('Clip not found. Pass clipId or name.'); useStore.getState().selectClip(clip.id, { seek: true }); return ok({ clipId: clip.id, name: clip.name }, `Selected “${clip.name}”.`); }
      case 'timeline.add_marker': {
        const fps = project!.settings.fps; let frame = useStore.getState().playhead;
        if (typeof params.frames === 'number') frame = params.frames; else if (typeof params.timeSec === 'number') frame = Math.round(params.timeSec * fps); else if (typeof params.seconds === 'number') frame = Math.round(params.seconds * fps);
        frame = Math.max(0, Math.round(frame));
        const rawColor = typeof params.color === 'string' ? params.color : 'Orange'; const color = (Object.keys(MARKER_COLORS).find(k => k.toLowerCase() === rawColor.toLowerCase()) || 'Orange') as Marker['color'];
        const name = typeof params.name === 'string' && params.name.trim() ? params.name.trim() : `Marker ${project!.markers.length + 1}`; const note = typeof params.note === 'string' ? params.note : '';
        useStore.getState().addMarkerAt(frame, color, name, note); const mk = useStore.getState().project!.markers.find(m => m.name === name && m.time === frame);
        return ok({ marker: mk, id: mk?.id, frames: frame, timecode: timecode(frame, fps) }, `Marker “${name}” added at ${timecode(frame, fps)}.`);
      }
      case 'timeline.remove_marker': {
        const id = typeof params.id === 'string' ? params.id : null; const name = typeof params.name === 'string' ? params.name.toLowerCase() : null;
        const marker = project!.markers.find(m => (id && m.id === id) || (name && m.name.toLowerCase().includes(name)));
        if (!marker) return fail('Marker not found. Pass its id or name.'); useStore.getState().removeMarkerById(marker.id); return ok({ removed: marker.name }, `Removed marker “${marker.name}”.`);
      }
      case 'timeline.split': {
        const fps = project!.settings.fps;
        if (typeof params.frames === 'number') useStore.getState().setPlayhead(params.frames); else if (typeof params.seconds === 'number') useStore.getState().setPlayhead(Math.round(params.seconds * fps));
        const before = useStore.getState().project!.clips.length; const playhead = useStore.getState().playhead;
        useStore.getState().splitAtPlayhead(!!params.selectedOnly); const after = useStore.getState().project!.clips.length;
        if (after === before) return fail('No clip could be split at the playhead. Move the playhead inside a clip, away from its edges.');
        return ok({ clipsBefore: before, clipsAfter: after, splitCount: after - before, frames: playhead, timecode: timecode(playhead, fps) }, `Split ${after - before} clip${after - before > 1 ? 's' : ''} at ${timecode(playhead, fps)}.`);
      }
      case 'timeline.trim': {
        const clip = resolveClip(params, project!); if (!clip) return fail('Select a clip or pass clipId / name.');
        const edge = params.edge === 'left' ? 'left' : params.edge === 'right' ? 'right' : null; if (!edge) return fail('edge must be "left" or "right".');
        const frames = Number(params.frames); if (!Number.isFinite(frames) || frames === 0) return fail('frames must be a non-zero number. Positive extends; negative trims.');
        const newFrame = edge === 'left' ? clip.start - frames : clipEnd(clip) + frames; const before = { start: clip.start, duration: clip.duration, sourceIn: clip.sourceIn };
        useStore.getState().selectClip(clip.id); useStore.getState().trimClip(clip.id, edge, newFrame, !!params.ripple);
        const after = useStore.getState().project!.clips.find(c => c.id === clip.id); if (!after) return fail('Clip no longer exists.');
        if (after.start === before.start && after.duration === before.duration && after.sourceIn === before.sourceIn) return fail('The trim had no effect. The clip may already be at its source or minimum-length limit.');
        const delta = after.duration - before.duration;
        return ok({ clipId: clip.id, edge, changedFrames: delta, start: after.start, duration: after.duration, timecode: timecode(after.duration, project!.settings.fps) }, `Trimmed ${edge} edge of “${after.name}” by ${delta > 0 ? '+' : ''}${delta} frames (${timecode(after.duration, project!.settings.fps)}).`);
      }
      case 'timeline.move_clip': {
        const clip = resolveClip(params, project!); if (!clip) return fail('Select a clip or pass clipId / name.');
        const fps = project!.settings.fps; const startSec = Number(params.startSec); if (!Number.isFinite(startSec)) return fail('startSec is required.');
        const trackId = typeof params.trackId === 'string' ? params.trackId : clip.trackId; const before = { start: clip.start, trackId: clip.trackId };
        useStore.getState().moveClipTo(clip.id, trackId, Math.round(startSec * fps)); const after = useStore.getState().project!.clips.find(c => c.id === clip.id);
        if (!after) return fail('Clip no longer exists.');
        if (after.start === before.start && after.trackId === before.trackId) return fail('The clip could not be moved. It may be locked or already at that position.');
        return ok({ clipId: clip.id, startFrames: after.start, startSec: Number((after.start / fps).toFixed(3)), trackId: after.trackId }, `Moved “${after.name}” to ${timecode(after.start, fps)} on ${after.trackId}.`);
      }
      case 'timeline.delete_clip': {
        const clip = resolveClip(params, project!); if (!clip) return fail('Select a clip or pass clipId / name.');
        useStore.getState().selectClip(clip.id); const ripple = params.ripple === true || params.ripple === 'true'; useStore.getState().deleteSelected(ripple);
        const still = useStore.getState().project!.clips.some(c => c.id === clip.id); if (still) return fail('Clip was not deleted. It may be locked.');
        return ok({ deletedClipId: clip.id, name: clip.name, ripple }, `${ripple ? 'Ripple deleted' : 'Lifted'} “${clip.name}”.`);
      }
      case 'timeline.add_title': {
        const text = String(params.text || '').trim(); if (!text) return fail('Title text is required.');
        const fps = project!.settings.fps; const validStyles: TitleStyle['styleId'][] = ['cinematic', 'lowerThird', 'minimal', 'editorial', 'chapter'];
        const styleId = validStyles.includes(params.styleId as TitleStyle['styleId']) ? params.styleId as TitleStyle['styleId'] : /lower.?third/i.test(text) ? 'lowerThird' : 'cinematic';
        const atFrame = typeof params.atSec === 'number' ? Math.round(params.atSec * fps) : useStore.getState().playhead;
        const duration = typeof params.durationSec === 'number' ? Math.max(6, Math.round(params.durationSec * fps)) : undefined;
        useStore.getState().addTitle({ text, subtext: typeof params.subtext === 'string' ? params.subtext : '', styleId, atFrame, duration });
        const id = useStore.getState().selectedClipId; const clip = getStateClip(id);
        return ok({ clipId: id, text, styleId, atFrame, durationFrames: clip?.duration }, `Title clip “${text.slice(0, 40)}” added on ${clip?.trackId || 'V2'} at ${timecode(atFrame, fps)}.`);
      }
      case 'timeline.add_media': {
        const media = project!.media.find(m => (typeof params.mediaId === 'string' && m.id === params.mediaId) || (typeof params.mediaName === 'string' && m.name.toLowerCase().includes(params.mediaName.toLowerCase())));
        if (!media) return fail('Media not found. Pass mediaId or mediaName.');
        const mode = ['append', 'insert', 'overwrite'].includes(String(params.mode)) ? params.mode as 'append' | 'insert' | 'overwrite' : 'append';
        const atFrame = typeof params.atSec === 'number' ? Math.round(params.atSec * project!.settings.fps) : undefined;
        const before = new Set(useStore.getState().project!.clips.map(c => c.id));
        useStore.getState().addMediaToTimeline(media.id, { mode, ...(atFrame !== undefined ? { atFrame } : {}) });
        const added = useStore.getState().project!.clips.filter(c => !before.has(c.id));
        if (!added.length) return fail('The media could not be placed on the timeline.');
        return ok({ mediaId: media.id, clips: added.map(c => ({ id: c.id, trackId: c.trackId, start: c.start, duration: c.duration })) }, `${media.name} placed on ${added.map(c => c.trackId).join(' / ')} (${mode}).`);
      }
      case 'timeline.set_clip_grade': {
        const clip = resolveClip(params, project!); if (!clip) return fail('Select a clip or pass clipId / name.');
        const g = (params.grade || {}) as Record<string, unknown>; const active = useStore.getState().activeGradeNode; const node = clip.gradeNodes.find(n => n.id === active) || clip.gradeNodes.find(n => n.id === clip.activeGradeNodeId) || clip.gradeNodes[0]; if (!node) return fail('Clip has no color node.');
        const patch: Record<string, unknown> = {}; const numericKeys = ['temperature', 'tint', 'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation', 'vibrance', 'hue'];
        for (const k of numericKeys) if (typeof g[k] === 'number') patch[k] = g[k];
        let lutId = typeof g.lut === 'string' ? g.lut : null;
        useStore.getState().selectClip(clip.id);
        if (lutId) {
          const look = LUT_LOOKS.find(l => l.id === lutId || l.name.toLowerCase() === lutId!.toLowerCase());
          if (!look) return fail(`Unknown LUT look “${lutId}”. Available: ${LUT_LOOKS.map(l => l.id).join(', ')}.`);
          const baked = bakeLut(defaultGrade(), look.id); useStore.getState().updateClipGrade(clip.id, node.id, { ...baked, ...patch } as Partial<typeof node.grade>);
          lutId = look.id;
        } else {
          if (!Object.keys(patch).length) return fail('Pass at least one grade value or a lut id.');
          useStore.getState().updateClipGrade(clip.id, node.id, patch);
        }
        return ok({ clipId: clip.id, nodeId: node.id, lut: lutId, patch }, `Grade updated on “${clip.name}” (${node.name}).`);
      }
      case 'timeline.add_transition': {
        const clip = resolveClip(params, project!); if (!clip) return fail('Select a clip or pass clipId / name.');
        const types: ClipTransition['type'][] = ['Cross Dissolve', 'Dip to Black', 'Dip to White', 'Film Dissolve', 'Wipe', 'Edge Wipe', 'Iris'];
        const tr = types.includes(params.type as ClipTransition['type']) ? params.type as ClipTransition['type'] : 'Cross Dissolve'; const placement = params.placement === 'out' ? 'out' : 'in'; const dur = typeof params.durationFrames === 'number' ? params.durationFrames : undefined;
        useStore.getState().selectClip(clip.id); useStore.getState().addTransitionToSelected(tr, placement, dur);
        return ok({ clipId: clip.id, type: tr, placement }, `${tr} added at ${placement} of “${clip.name}”.`);
      }
      case 'timeline.set_clip_audio': {
        const clip = resolveClip(params, project!); if (!clip) return fail('Select a clip or pass clipId / name.');
        const patch: Record<string, unknown> = {};
        if (typeof params.volume === 'number') patch.volume = clamp(params.volume, -60, 12);
        if (typeof params.fadeInFrames === 'number') patch.fadeIn = clamp(Math.round(params.fadeInFrames), 0, clip.duration);
        if (typeof params.fadeOutFrames === 'number') patch.fadeOut = clamp(Math.round(params.fadeOutFrames), 0, clip.duration);
        if (!Object.keys(patch).length) return fail('Pass volume (dB), fadeInFrames or fadeOutFrames.');
        useStore.getState().updateClip(clip.id, patch, 'Clip Audio');
        const after = useStore.getState().project!.clips.find(c => c.id === clip.id);
        return ok({ clipId: clip.id, volume: after?.volume, fadeIn: after?.fadeIn, fadeOut: after?.fadeOut }, `Audio updated on “${clip.name}”.`);
      }
      case 'captions.generate': { const n = useStore.getState().generateCaptions(true); if (!n) return fail('No transcript segments cover video clips on the timeline.'); return ok({ captions: n }, `${n} caption cues generated.`); }
      case 'markers.detect_scenes': { const clipId = typeof params.clipId === 'string' ? params.clipId : (useStore.getState().selectedClipId || null); const r = await detectScenesForClip(clipId); if (!r.ok) return fail(r.message); return ok({ detected: r.detected, markers: r.markers, message: r.message }, r.message); }
      case 'export.render': {
        const overrides: Record<string, unknown> = {}; const keys = ['fileName', 'format', 'codec', 'width', 'height', 'fps', 'quality', 'bitrateKbps', 'exportVideo', 'exportAudio', 'audioCodec', 'audioBitrateKbps', 'rangeMode', 'burnSubtitles', 'presetName'];
        for (const k of keys) if (params[k] !== undefined) overrides[k] = params[k];
        let job;
        try { job = await useStore.getState().queueRender(overrides); } catch (err) { return fail((err as Error).message); }
        if (params.wait === false) return ok({ jobId: job.id, status: job.status, preset: job.presetName }, `Render queued: ${job.presetName}. Follow progress on the Deliver page.`);
        return await awaitRenderJob(job.id);
      }
      case 'workspace.open': { const valid: WorkspaceId[] = ['media', 'cut', 'edit', 'fusion', 'color', 'fairlight', 'deliver', 'ai', 'cinema']; const ws = String(params.workspace || '') as WorkspaceId; if (!valid.includes(ws)) return fail(`Unknown workspace. Use one of: ${valid.join(', ')}.`); useStore.getState().setWorkspace(ws); return ok({ workspace: ws }, `Opened ${ws} workspace.`); }
      default: return fail(`Unknown command type “${type}”.`);
    }
  } catch (err) { return fail((err as Error).message || 'Command failed.'); }
}

function getStateClip(id: string | null) { const p = useStore.getState().project; return id && p ? p.clips.find(c => c.id === id) || null : null; }
