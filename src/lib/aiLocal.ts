// Local natural-language edit parser and rule-based editing suggestions. No provider required.
import { useStore } from '../store';
import { LUT_LOOKS, MARKER_COLORS } from './defaults';
import { clipEnd, timelineEnd } from './edit';
import { combineGradeNodes } from './grade';
import { executeEditorCommand } from './editorCommands';
import type { CommandResult, Marker, Project, TitleStyle, WorkspaceId } from '../types';

export interface SuggestionAction { type: string; params?: Record<string, unknown>; }
export interface Suggestion { id: string; severity: 'tip' | 'warning' | 'info'; title: string; detail: string; actionLabel?: string; action?: SuggestionAction; }
export interface NLResult { matched: boolean; ok: boolean; reply: string; actions: string[]; detail?: unknown; }

const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'clip', 'media', 'footage', 'onto', 'timeline', 'please', 'my', 'this', 'that', 'from', 'in', 'on', 'at', 'into']);

function secondsFromText(text: string, fps: number): number | null {
  const tc = text.match(/(\d+):(\d{1,2}):(\d{1,2})[:;](\d{1,2})/); if (tc) return Number(tc[1]) * 3600 + Number(tc[2]) * 60 + Number(tc[3]) + Number(tc[4]) / fps;
  const sec = text.match(/(\d+(?:\.\d+)?)\s*(?:s\b|secs?\b|seconds?\b)/i); if (sec) return Number(sec[1]);
  const fr = text.match(/(\d+)\s*frames?\b/i); if (fr) return Number(fr[1]) / fps;
  return null;
}
function extractQuoted(text: string): string | null {
  const m = text.match(/[“"']([^”"']{1,140})[”"']/); return m ? m[1].trim() : null;
}
function cleanPhrase(s: string): string { return s.replace(/^[\s"'“”]+|[\s"'“”.,!?]+$/g, '').replace(/^(?:the|a|an)\s+/i, '').trim(); }
function findMedia(project: Project, query: string) {
  const tokens = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).map(t => t.replace(/^(clip|media|footage)$/, '')).filter(t => t.length > 1 && !STOP.has(t));
  if (!tokens.length) return null;
  let best: { m: Project['media'][number] | null; score: number } = { m: null, score: 0 };
  for (const m of project.media) {
    const hay = `${m.name} ${m.originalName} ${m.tags.join(' ')} ${m.folderId}`.toLowerCase(); let score = 0;
    for (const t of tokens) { if (hay.includes(t)) score += t.length >= 4 ? 2 : 1; }
    if (m.name.toLowerCase().includes(query.toLowerCase().trim())) score += 4;
    if (score > best.score) best = { m, score };
  }
  return best.m;
}

export function getEditingSuggestions(project: Project): Suggestion[] {
  const out: Suggestion[] = []; const fps = project.settings.fps; const end = timelineEnd(project); const dur = end / fps;
  if (!project.clips.length) return [{ id: 'empty', severity: 'info', title: 'Start with selects', detail: 'The timeline is empty. Import media in the Media Pool, then use Source Viewer (F9/F10/F12) or ask the assistant to “add <clip name> to the timeline”.' }];
  const v1 = project.clips.filter(c => c.trackId === 'V1' && c.kind === 'video').sort((a, b) => a.start - b.start);
  const videoClips = project.clips.filter(c => c.kind === 'video');
  const audioClips = project.clips.filter(c => c.kind === 'audio');
  const titles = project.clips.filter(c => c.kind === 'title');
  if (v1.length >= 2) {
    const avg = v1.reduce((s, c) => s + c.duration, 0) / v1.length / fps;
    const longest = [...v1].sort((a, b) => b.duration - a.duration)[0]; const shortest = [...v1].sort((a, b) => a.duration - b.duration)[0];
    if (avg > 7.5) out.push({ id: 'long-takes', severity: 'tip', title: 'Tighten the long takes', detail: `Average V1 shot length is ${avg.toFixed(1)} s. In a ${dur.toFixed(0)} s cut, shots longer than ~8 s can lose momentum — trim handles, add cutaways from the media pool, or split early. Longest: “${longest.name}” (${(longest.duration / fps).toFixed(1)} s).`, actionLabel: 'Select longest shot', action: { type: 'selection.select_clip', params: { clipId: longest.id } } });
    if (avg < 2.2) out.push({ id: 'fast-cuts', severity: 'tip', title: 'Let the strongest shots breathe', detail: `Average shot length is only ${avg.toFixed(1)} s. Consider holding the best frames a little longer. Shortest: “${shortest.name}” (${(shortest.duration / fps).toFixed(2)} s).`, actionLabel: 'Select shortest shot', action: { type: 'selection.select_clip', params: { clipId: shortest.id } } });
    out.push({ id: 'pacing-stat', severity: 'info', title: 'Pacing overview', detail: `${v1.length} picture shots on V1 · ${dur.toFixed(1)} s total (${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')}) · average shot ${avg.toFixed(1)} s.` });
  }
  const neutral = videoClips.filter(c => combineGradeNodes(c.gradeNodes).lut === 'none' && !c.fusion);
  if (neutral.length && v1.length >= 2) out.push({ id: 'ungraded', severity: 'tip', title: 'Build a consistent look', detail: `${neutral.length} picture clip${neutral.length > 1 ? 's have' : ' has'} no grade or look yet (${neutral.slice(0, 3).map(c => `“${c.name}”`).join(', ')}). A single film look across shots makes cuts feel intentional.`, actionLabel: 'Apply Teal & Orange to one', action: { type: 'timeline.set_clip_grade', params: { clipId: neutral[0].id, grade: { lut: 'film-teal-orange' } } } });
  const transitions = project.clips.reduce((n, c) => n + (c.transitionIn ? 1 : 0) + (c.transitionOut ? 1 : 0), 0);
  if (v1.length >= 2 && transitions === 0) out.push({ id: 'no-transitions', severity: 'tip', title: 'Shape the chapter changes', detail: 'Every cut is currently a hard cut. Hard cuts suit most action, but one dip to black or dissolve can mark a change of place or time.', actionLabel: 'Add dip to black on first shot', action: { type: 'timeline.add_transition', params: { clipId: v1[0].id, type: 'Dip to Black', placement: 'out', durationFrames: Math.round(fps * 0.75) } } });
  if (!titles.length) out.push({ id: 'no-title', severity: 'tip', title: 'Open with a title card', detail: 'There are no title clips yet. A short main title over the first graded shot establishes tone before the first cut.', actionLabel: 'Add main title', action: { type: 'timeline.add_title', params: { text: project.name.replace(/\s+[—–-]\s+.*$/, '').toUpperCase(), subtext: 'A SHORT FILM', styleId: 'cinematic', atSec: Math.max(0.25, 8 / fps), durationSec: Math.min(4, Math.max(1.5, dur * 0.15)) } } });
  if (!project.markers.length && v1.length >= 2) { const cutFrame = v1[1].start; out.push({ id: 'no-markers', severity: 'tip', title: 'Name your chapter changes', detail: 'No timeline markers yet. Mark the first cut after the opening so the Color, Fairlight and AI pages can track story beats.', actionLabel: 'Mark act change', action: { type: 'timeline.add_marker', params: { frames: cutFrame, name: 'Act 2', color: 'Cyan', note: 'First chapter change after the opening shot' } } }); }
  if (!project.clips.some(c => c.kind === 'audio' && c.trackId === 'A1')) out.push({ id: 'no-dialogue', severity: 'warning', title: 'Dialogue track A1 is empty', detail: 'Nothing is on the Dialogue track. If this cut needs voice-over or synced speech, record or import it, then use automatic transcription in AI Studio to build subtitles.', actionLabel: 'Open AI Studio', action: { type: 'workspace.open', params: { workspace: 'ai' } } });
  const music = project.clips.filter(c => c.kind === 'audio' && c.trackId === 'A2').sort((a, b) => b.start - a.start)[0];
  if (music) {
    const mEnd = clipEnd(music);
    if (mEnd < end - Math.round(fps * 0.4)) out.push({ id: 'music-short', severity: 'warning', title: 'Music ends before picture', detail: `“${music.name}” finishes at ${(mEnd / fps).toFixed(1)} s but the timeline runs to ${dur.toFixed(1)} s. Extend the music or cover the tail with ambience.`, actionLabel: 'Extend music to picture end', action: { type: 'timeline.trim', params: { clipId: music.id, edge: 'right', frames: Math.round(end - mEnd) } } });
    else if (music.fadeOut < Math.round(fps * 0.5)) out.push({ id: 'music-fade', severity: 'tip', title: 'Fade the music out cleanly', detail: `“${music.name}” ends at full level. A short fade-out prevents an abrupt stop on the last frame.`, actionLabel: 'Add 1.5 s fade-out', action: { type: 'timeline.set_clip_audio', params: { clipId: music.id, fadeOutFrames: Math.round(fps * 1.5) } } });
  } else if (videoClips.length) out.push({ id: 'no-music', severity: 'tip', title: 'Add a music bed', detail: 'The Music track (A2) is empty. Drag a music file from the media pool or append one from the Audio bin.' });
  const amb = project.media.find(m => m.kind === 'audio' && /amb|atmo|wind|room/i.test(`${m.name} ${m.tags.join(' ')}`));
  if (amb && !project.clips.some(c => c.mediaId === amb.id)) out.push({ id: 'no-ambience', severity: 'tip', title: 'Lay in an ambience bed', detail: `“${amb.name}” is not on the timeline. Low-level ambience under the picture glues cuts together.`, actionLabel: 'Place ambience on A4', action: { type: 'timeline.add_media', params: { mediaId: amb.id, mode: 'overwrite', atSec: 0 } } });
  if (!project.clips.some(c => c.kind === 'audio' && c.trackId === 'A3')) { const sfx = project.media.find(m => m.kind === 'audio' && /sfx|riser|hit|whoosh/i.test(`${m.name} ${m.tags.join(' ')}`)); if (sfx && v1.length) out.push({ id: 'no-sfx', severity: 'tip', title: 'Add a sound-design accent', detail: `No effects clips on A3. “${sfx.name}” could accent a transition or title reveal.`, actionLabel: 'Place accent near first cut', action: { type: 'timeline.add_media', params: { mediaId: sfx.id, mode: 'overwrite', atSec: Math.max(0, ((v1[1]?.start ?? Math.round(fps * 4)) - Math.round(fps)) / fps) } } }); }
  const hasTranscript = Object.keys(project.transcripts).length > 0;
  if (hasTranscript && !project.captions.length) out.push({ id: 'no-captions', severity: 'warning', title: 'Turn the transcript into subtitles', detail: 'Transcript segments exist but no subtitle cues are on the timeline yet.', actionLabel: 'Generate subtitles', action: { type: 'captions.generate' } });
  const used = new Set(project.clips.map(c => c.mediaId).filter(Boolean));
  const unusedVideos = project.media.filter(m => m.kind === 'video' && !used.has(m.id));
  if (unusedVideos.length) out.push({ id: 'unused-media', severity: 'info', title: 'Unused selects are waiting', detail: `${unusedVideos.length} video clip${unusedVideos.length > 1 ? 's are' : ' is'} not on the timeline (${unusedVideos.slice(0, 3).map(m => `“${m.name}”`).join(', ')}${unusedVideos.length > 3 ? ', …' : ''}). Review them in the Source Viewer before locking the cut.`, actionLabel: 'Append an unused select', action: { type: 'timeline.add_media', params: { mediaId: unusedVideos[0].id, mode: 'append' } } });
  const scored = ['warning', 'tip', 'info'];
  return out.sort((a, b) => scored.indexOf(a.severity) - scored.indexOf(b.severity)).slice(0, 7);
}

async function run(type: string, params: Record<string, unknown> = {}): Promise<{ r: CommandResult; action: string }> {
  const r = await executeEditorCommand(type, params); return { r, action: r.ok ? `${type} → ok` : `${type} → failed: ${r.error}` };
}
function reply(r: CommandResult, fallback: string): NLResult { return { matched: true, ok: r.ok, reply: r.ok ? (r.message || fallback) : (r.error || fallback), actions: [], detail: r.result }; }

export async function runNaturalLanguage(input: string): Promise<NLResult> {
  const st = useStore.getState(); const project = st.project; if (!project) return { matched: false, ok: false, reply: 'Open a project first.', actions: [] };
  const text = input.trim(); const low = text.toLowerCase(); const fps = project.settings.fps;
  if (!text) return { matched: false, ok: false, reply: '', actions: [] };

  // Edit / workspace switching
  if (/^(save( the)? project|save)$/i.test(low)) { const { r, action } = await run('project.save'); return { ...reply(r, 'Project saved.'), actions: [action] }; }
  const renameM = text.match(/^rename (?:the )?project to (.+)$/i); if (renameM) { const { r, action } = await run('project.rename', { name: cleanPhrase(renameM[1]) }); return { ...reply(r, 'Project renamed.'), actions: [action] }; }
  const wsM = low.match(/^(?:open|go to|switch to|show)\s+(?:the\s+)?(media|cut|edit|fusion|colou?r|fairlight|deliver|ai(?:\s+studio)?|intelligence|cinematography|cinema)(?:\s+(?:page|workspace|tab))?[.!]?$/);
  if (wsM) { const raw = wsM[1]; const ws: WorkspaceId = raw.startsWith('colou') ? 'color' : raw.startsWith('cinema') ? 'cinema' : raw.startsWith('ai') || raw === 'intelligence' ? 'ai' : raw as WorkspaceId; const { r, action } = await run('workspace.open', { workspace: ws }); return { ...reply(r, `Opened ${ws}.`), actions: [action] }; }

  // Marker create / remove
  if (/\bmarker\b/.test(low) && /\b(add|place|put|create|drop|set|mark|remove|delete)\b/.test(low)) {
    if (/\b(remove|delete)\b/.test(low)) { const nameM = text.match(/(?:named|called|label(?:l)?ed)\s+["“']?([^"”']+?)["”']?(?:\s+at\s+|$)/i); const t = secondsFromText(low, fps); const { r, action } = await run('timeline.remove_marker', nameM ? { name: cleanPhrase(nameM[1]) } : t !== null ? {} : {}); if (!r.ok && t !== null) { const mk = project.markers.reduce<Marker | null>((best, m) => { if (!best) return m; return Math.abs(m.time - t * fps) < Math.abs(best.time - t * fps) ? m : best; }, null); if (mk && Math.abs(mk.time - t * fps) < fps * 1.5) { const { r: r2, action: a2 } = await run('timeline.remove_marker', { id: mk.id }); return { ...reply(r2, 'Marker removed.'), actions: [action, a2] }; } } return { ...reply(r, 'Marker removed.'), actions: [action] }; }
    const colorWord = low.match(/\b(red|orange|yellow|green|cyan|blue|purple|pink|white)\b/)?.[1]; const t = secondsFromText(text, fps);
    const nameM = text.match(/(?:named|called|label(?:l)?ed)\s+["“']?([^"”']+?)["”']?(?=$|\s+at\s+|\s+in\s+|\s+for\s+)/i); let name = nameM ? cleanPhrase(nameM[1]) : undefined;
    if (!name) { const q = extractQuoted(text); if (q) name = q; }
    const params: Record<string, unknown> = {}; if (name) params.name = name; if (t !== null) params.timeSec = t; if (colorWord) params.color = colorWord.charAt(0).toUpperCase() + colorWord.slice(1);
    const { r, action } = await run('timeline.add_marker', params); return { ...reply(r, 'Marker added.'), actions: [action] };
  }

  // Trim
  if (/\b(trim|shorten|lengthen|extend)\b/.test(low) && (/\bclip\b/.test(low) || /\b(left|right|start|end|in|out)\b/.test(low)) && !/\bmarker\b/.test(low)) {
    const edge: 'left' | 'right' = /\b(start|left|head|beginning|in point|\bin)\b/.test(low) ? 'left' : 'right'; let frames = Math.round(Math.abs(secondsFromText(low, fps) ?? 0) * fps);
    if (!frames) { const fM = low.match(/by\s+(\d+)\b/); if (fM) frames = Number(fM[1]); }
    if (!frames) return { matched: true, ok: false, reply: 'Tell me how much to trim, for example: “trim the selected clip by 1 second from the end” or “… by 12 frames from the start”.', actions: [] };
    const positive = /\b(lengthen|extend)\b/.test(low); const { r, action } = await run('timeline.trim', { edge, frames: positive ? frames : -frames, ripple: /\bripple\b/.test(low) }); return { ...reply(r, 'Clip trimmed.'), actions: [action] };
  }

  // Split
  if ((/\b(split|blade|razor)\b/.test(low) || (/\bcut\b/.test(low) && /\b(at|playhead|selected)\b/.test(low))) && /\b(clip|clips|timeline|selected|playhead|at)\b/.test(low)) {
    const t = secondsFromText(low, fps); const params: Record<string, unknown> = {}; if (t !== null) params.seconds = t; if (/\bselected\b/.test(low)) params.selectedOnly = true;
    const { r, action } = await run('timeline.split', params); return { ...reply(r, 'Split done.'), actions: [action] };
  }

  // Delete
  if (/\b(delete|remove|lift)\b/.test(low) && /\bclip\b/.test(low)) { const { r, action } = await run('timeline.delete_clip', { ripple: /\bripple\b/.test(low) }); return { ...reply(r, 'Clip deleted.'), actions: [action] }; }

  // Add title / text
  if (/^(add|create|insert|place|make)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:title(?:\s+card)?|lower[\s-]?third|text(?:\s+card)?|chapter(?:\s+card)?|graphic)\b/i.test(low) || /\b(add|insert|create)\s+(?:a\s+)?title\b/.test(low)) {
    const styleId: TitleStyle['styleId'] = /lower.?third/.test(low) ? 'lowerThird' : /chapter/.test(low) ? 'chapter' : /editorial|statement/.test(low) ? 'editorial' : /minimal|clean/.test(low) ? 'minimal' : 'cinematic';
    let titleText = extractQuoted(text); let subtext = '';
    if (!titleText) { const m = text.match(/(?:saying|that says|reading|with (?:the )?text|text:?)\s+(.+?)(?=\s+(?:at|for)\s+(?:\d|the\s+playhead)|\s*$)/i); if (m) titleText = cleanPhrase(m[1]); }
    if (!titleText) titleText = styleId === 'lowerThird' ? 'ALEX MORGAN' : styleId === 'chapter' ? 'CHAPTER ONE' : styleId === 'editorial' ? 'A STORY BY YOU' : styleId === 'minimal' ? 'TITLE' : 'YOUR TITLE HERE';
    if (styleId === 'lowerThird' && !subtext) subtext = 'DIRECTOR OF PHOTOGRAPHY';
    const atM = low.match(/\bat\s+(?:the\s+playhead|playhead)\b/) ? null : low.match(/\bat\s+((?:\d+:)?\d+(?::\d+)*(?:[:;]\d+)?\s*(?:s|secs?|seconds?|frames?)?)/); let atSec: number | undefined; if (atM) { const parsed = secondsFromText(atM[1], fps); if (parsed !== null) atSec = parsed; } else if (!/playhead/.test(low)) { const s = secondsFromText(low.replace(/\bfor\s+\d+(?:\.\d+)?\s*(?:s|secs?|seconds?)\b/, ''), fps); if (s !== null) atSec = s; }
    const forM = low.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?|frames?)\b/); const durationSec = forM ? (secondsFromText(forM[0], fps) ?? undefined) : undefined;
    const params: Record<string, unknown> = { text: titleText, subtext, styleId }; if (atSec !== undefined) params.atSec = atSec; if (durationSec !== undefined) params.durationSec = durationSec;
    const { r, action } = await run('timeline.add_title', params); return { ...reply(r, 'Title added.'), actions: [action] };
  }

  // Transitions
  if (/\b(add|apply|put|insert)\b/.test(low) && /\b(cross dissolve|dissolve|dip to black|dip to white|film dissolve|wipe|iris)\b/.test(low)) {
    const type = /dip to black/.test(low) ? 'Dip to Black' : /dip to white/.test(low) ? 'Dip to White' : /film dissolve/.test(low) ? 'Film Dissolve' : /iris/.test(low) ? 'Iris' : /wipe/.test(low) ? 'Wipe' : 'Cross Dissolve';
    const clip = project.clips.find(c => c.id === st.selectedClipId) || project.clips.find(c => c.trackId === 'V1' && c.kind === 'video');
    const { r, action } = await run('timeline.add_transition', { clipId: clip?.id, type, placement: /\b(out|end)\b/.test(low) ? 'out' : 'in' }); return { ...reply(r, 'Transition added.'), actions: [action] };
  }

  // Grade / looks
  const selected = project.clips.find(c => c.id === st.selectedClipId) || null;
  const resetM = /\b(reset|clear|neutrali[sz]e)\b.*\b(grade|color|colour|look)\b/.test(low);
  if (resetM) { if (!selected) return { matched: true, ok: false, reply: 'Select a clip on the timeline first, then ask me to reset its grade.', actions: [] }; const gnode = selected.gradeNodes.find(n => n.id === useStore.getState().activeGradeNode) || selected.gradeNodes.find(n => n.id === selected.activeGradeNodeId) || selected.gradeNodes[0]; if (!gnode) return { matched: true, ok: false, reply: 'That clip has no color node to reset.', actions: [] }; useStore.getState().resetGradeNode(selected.id, gnode.id); return { matched: true, ok: true, reply: `Grade reset to neutral on “${selected.name}” (${gnode.name}).`, actions: ['resetGradeNode → ok'], detail: { clipId: selected.id, nodeId: gnode.id } }; }
  const numM = low.match(/\b(temperature|temp|tint|exposure|contrast|saturation|highlights|shadows|vibrance|hue)\s+(?:to\s+)?(-?\d+(?:\.\d+)?)/);
  const qualM = low.match(/\b(warmer|cooler|brighter|darker|more contrast|less contrast|more saturated|more vivid|less saturated|muted|desaturated|black and white|black & white|monochrome|teal and orange|teal & orange|cinematic|night|golden hour|faded|vintage)\b/);
  const applyLook = low.match(/\b(?:apply|use|set|try)\s+(?:the\s+)?(?:look\s+|lut\s+)?([a-z0-9 &-]+?)(?:\s+look|\s+lut)?\s+(?:to|on)\b/) || low.match(/\bapply\s+(?:the\s+)?([a-z0-9 &-]+?)(?:\s+look|\s+lut)?[.!]?$/);
  const wantsGrade = /\b(apply|set|make|turn|grade|look|lut|warmer|cooler|brighter|darker|exposure|temperature|saturation|contrast|monochrome|cinematic)\b/.test(low);
  if ((numM || qualM || applyLook) && wantsGrade) {
    const grade: Record<string, unknown> = {}; let note = '';
    if (numM) { const key = numM[1] === 'temp' ? 'temperature' : numM[1]; let v = Number(numM[2]); if (key === 'exposure' && v > 5) v = v / 10; grade[key] = v; note = `${key} → ${v}`; }
    if (qualM) {
      const q = qualM[1];
      if (q === 'warmer') { grade.temperature = 20; note = 'temperature +20'; } else if (q === 'cooler') { grade.temperature = -20; note = 'temperature −20'; }
      else if (q === 'brighter') { grade.exposure = 0.5; note = 'exposure +0.5'; } else if (q === 'darker') { grade.exposure = -0.5; note = 'exposure −0.5'; }
      else if (q === 'more contrast') { grade.contrast = 20; note = 'contrast +20'; } else if (q === 'less contrast') { grade.contrast = -20; note = 'contrast −20'; }
      else if (q === 'more saturated' || q === 'more vivid') { grade.saturation = 20; note = 'saturation +20'; } else if (q === 'less saturated' || q === 'muted' || q === 'desaturated') { grade.saturation = -28; note = 'saturation −28'; }
      else if (q === 'black and white' || q === 'black & white' || q === 'monochrome') { grade.lut = 'mono-contrast'; note = 'look Mono Contrast'; }
      else if (q === 'teal and orange' || q === 'teal & orange' || q === 'cinematic') { grade.lut = 'film-teal-orange'; note = 'look Teal & Orange'; }
      else if (q === 'night') { grade.lut = 'nightfall'; note = 'look Nightfall'; } else if (q === 'golden hour') { grade.lut = 'cine-warm'; note = 'look Cine Warm'; }
      else if (q === 'faded' || q === 'vintage') { grade.lut = 'faded-film'; note = 'look Faded Film'; }
    }
    if (applyLook && !Object.keys(grade).length) {
      const query = applyLook[1].trim().toLowerCase().replace(/\s+(look|lut)$/, '');
      const look = LUT_LOOKS.find(l => l.id === query.replace(/\s+/g, '-') || l.name.toLowerCase() === query || l.name.toLowerCase().includes(query));
      if (look) { grade.lut = look.id; note = `look ${look.name}`; }
    }
    if (!Object.keys(grade).length) return { matched: true, ok: false, reply: `I don’t know that look. Available looks: ${LUT_LOOKS.map(l => l.name).join(', ')}.`, actions: [] };
    const { r, action } = await run('timeline.set_clip_grade', { grade }); return { ...reply(r, `Grade updated${note ? ` (${note})` : ''}.`), actions: [action] };
  }

  // Playhead navigation
  if (/^(go to|jump to|move (?:the )?playhead to|set (?:the )?playhead to)\b/.test(low) || /^go to (the )?(start|beginning|end)\b/.test(low)) {
    let params: Record<string, unknown> | null = null;
    if (/\b(the )?(end|out)\b/.test(low) && !/\d/.test(low)) params = { seconds: timelineEnd(project) / fps }; else if (/\b(start|beginning|zero|top)\b/.test(low) && !/\d/.test(low)) params = { frames: 0 };
    const t = secondsFromText(low.replace(/^.*?to\s+/, ''), fps); if (t !== null) params = { seconds: t };
    if (params) { const { r, action } = await run('playback.set_playhead', params); return { ...reply(r, 'Playhead moved.'), actions: [action] }; }
    const target = cleanPhrase(low.replace(/^(go to|jump to|move (?:the )?playhead to)\s+/, '').replace(/\bclip\b/g, '')); const clip = project.clips.find(c => c.name.toLowerCase().includes(target)) || project.clips.find(c => c.id === target) || project.media.find(m => m.name.toLowerCase().includes(target));
    if (clip) { const tc = project.clips.find(c => c.name.toLowerCase().includes(target)); if (tc) { const { r, action } = await run('selection.select_clip', { clipId: tc.id }); return { ...reply(r, `Moved to “${tc.name}”.`), actions: [action] }; } }
    return { matched: true, ok: false, reply: 'I could not find that time or clip. Try “go to 12 seconds” or “go to the ocean clip”.', actions: [] };
  }

  // Select clip
  const selM = text.match(/^(?:select|choose|pick)\s+(?:the\s+)?(?:clip\s+)?(.+)$/i);
  if (selM && !/\btool\b/i.test(low)) { const q = cleanPhrase(selM[1]).replace(/\bclip\b/gi, '').trim(); const clip = project.clips.find(c => c.name.toLowerCase().includes(q.toLowerCase())) || project.clips.find(c => c.id === q); const { r, action } = await run('selection.select_clip', clip ? { clipId: clip.id } : { name: q }); return { ...reply(r, 'Clip selected.'), actions: [action] }; }

  // Add media to timeline
  const addM = text.match(/^(?:add|append|insert|place|put)\s+(?:the\s+)?(.+?)\s+(?:to|onto|at the end of)\s+(?:the\s+)?timeline[.!]?$/i);
  if (addM) {
    const media = findMedia(project, addM[1]); if (!media) return { matched: true, ok: false, reply: `I could not find media matching “${cleanPhrase(addM[1])}”. Try a word from a clip name, for example “ridge”, “neon”, “ocean”, “desert” or “music”.`, actions: [] };
    const mode = /\bappend\b/.test(low) || /at the end/.test(low) ? 'append' : /\binsert\b/.test(low) ? 'insert' : /\boverwrite\b/.test(low) ? 'overwrite' : 'append';
    const { r, action } = await run('timeline.add_media', { mediaId: media.id, mode }); return { ...reply(r, `Placed ${media.name}.`), actions: [action] };
  }

  // Scene detection
  if (/\b(detect|find|scan)\b.*\b(scenes?|cuts?)\b/.test(low) || /\bscene detection\b/.test(low)) {
    const videoClip = project.clips.find(c => c.id === st.selectedClipId && c.kind === 'video') || project.clips.find(c => c.kind === 'video'); if (!videoClip) return { matched: true, ok: false, reply: 'There are no video clips on the timeline to analyse.', actions: [] };
    useStore.getState().toast('Detecting scene cuts in the selected picture clip…', 'info'); const { r, action } = await run('markers.detect_scenes', { clipId: videoClip.id }); return { ...reply(r, 'Scene detection complete.'), actions: [action] };
  }

  // Captions
  if (/\b(generate|create|make|add|build|write)\b.*\b(subtitles?|captions?)\b/.test(low)) { const { r, action } = await run('captions.generate'); return { ...reply(r, 'Subtitles generated.'), actions: [action] }; }

  // Export
  if (/\b(export|render|deliver)\b/.test(low)) {
    const params: Record<string, unknown> = { wait: false };
    if (/\bprores\b/.test(low)) { params.format = 'mov'; params.codec = 'prores'; } else if (/\b(hevc|h\.?265)\b/.test(low)) { params.format = 'mp4'; params.codec = 'h265'; } else if (/\b(webm|vp9)\b/.test(low)) { params.format = 'webm'; params.codec = 'vp9'; } else if (/\bwav\b/.test(low) || /audio only/.test(low)) { params.format = 'wav'; params.codec = 'pcm_s24le'; } else if (/\bmp3\b/.test(low)) { params.format = 'mp3'; params.codec = 'mp3'; } else if (/\b(h\.?264|mp4)\b/.test(low)) { params.format = 'mp4'; params.codec = 'h264'; }
    if (/\b4k\b|\buhd\b/.test(low)) { params.width = 3840; params.height = 2160; } if (/\b1080p\b|\bfull hd\b/.test(low)) { params.width = 1920; params.height = 1080; } if (/\b720p\b/.test(low)) { params.width = 1280; params.height = 720; }
    if (/\b(burn|with|include)\b.*\b(subtitles?|captions?)\b/.test(low)) params.burnSubtitles = true; if (/\bhigh quality\b|\bbest\b/.test(low)) params.quality = 'High'; if (/\bweb\b|\bsmall\b/.test(low)) params.quality = 'Web';
    if (/\b(cancel|stop)\b/.test(low)) return { matched: true, ok: false, reply: 'To cancel renders, use the Deliver page queue or a target command.', actions: [] };
    const { r, action } = await run('export.render', params); return { ...reply(r, 'Render queued.'), actions: [action] };
  }

  // Mute / unmute track
  const muteM = low.match(/^(mute|unmute|hide|show)\s+(?:track\s+)?([av])\.?(\d)$/); if (muteM) {
    const trackId = `${muteM[2].toUpperCase()}${muteM[3]}`; const track = project.tracks.find(t => t.id === trackId); if (!track) return { matched: true, ok: false, reply: `Track ${trackId} does not exist in this project.`, actions: [] };
    const off = muteM[1] === 'mute' || muteM[1] === 'hide'; useStore.getState().mutate(`${off ? 'Mute' : 'Unmute'} ${trackId}`, p => ({ ...p, tracks: p.tracks.map(t => t.id === trackId ? (t.kind === 'audio' ? { ...t, muted: off } : { ...t, hidden: off }) : t) }), `track-${trackId}`);
    return { matched: true, ok: true, reply: `${trackId} ${off ? (track.kind === 'audio' ? 'muted' : 'hidden') : 'enabled'}.`, actions: [`track.update → ok`], detail: { trackId, off } };
  }

  // Suggestions
  if (/\b(suggest|suggestions|what should i (fix|improve|change)|give me (ideas|feedback|notes)|review (?:the |my )?(edit|timeline|cut)|how can i improve)\b/.test(low)) {
    const list = getEditingSuggestions(project); return { matched: true, ok: true, reply: list.slice(0, 5).map((s, i) => `${i + 1}. ${s.title} — ${s.detail}`).join('\n'), actions: [], detail: list };
  }

  return { matched: false, ok: false, reply: '', actions: [] };
}

export const NL_EXAMPLES = [
  'Add marker at 12 seconds named “Title reveal” in cyan',
  'Trim the selected clip by 1 second from the end',
  'Split at 8 seconds',
  'Add a lower third saying “Maya Chen” at 6 seconds for 3 seconds',
  'Add a dip to black at the end of the selected clip',
  'Make the selected clip warmer',
  'Apply Nightfall to the selected clip',
  'Go to 14 seconds',
  'Ripple delete the selected clip',
  'Append the forest clip to the timeline',
  'Detect scenes in the selected clip',
  'Generate subtitles',
  'Export in 1080p high quality with subtitles',
  'What should I improve?',
];

export { MARKER_COLORS };
