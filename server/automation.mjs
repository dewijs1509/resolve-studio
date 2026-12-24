// Command queue that connects external automation (MCP / HTTP scripts) to the open studio window.
import { loadSettings } from './settings.mjs';

export const COMMAND_CATALOG = [
  { type: 'project.get_state', description: 'Return a compact summary of the open project (name, fps, duration, tracks, clips, markers, selected clip).', params: {} },
  { type: 'project.rename', description: 'Rename the project.', params: { name: 'string' } },
  { type: 'project.save', description: 'Save the project to the Mylan Resolve Studio project store.', params: {} },
  { type: 'playback.set_playhead', description: 'Move the playhead. Accepts frames, seconds or timecode.', params: { frames: 'number?', seconds: 'number?', timecode: 'HH:MM:SS:FF?' } },
  { type: 'selection.select_clip', description: 'Select a timeline clip by id or name.', params: { clipId: 'string?', name: 'string?' } },
  { type: 'timeline.add_marker', description: 'Add a timeline marker.', params: { timeSec: 'number?', frames: 'number?', name: 'string?', color: 'string?', note: 'string?' } },
  { type: 'timeline.remove_marker', description: 'Remove a marker by id or name.', params: { id: 'string?', name: 'string?' } },
  { type: 'timeline.split', description: 'Split clips at the playhead or a given time.', params: { frames: 'number?', seconds: 'number?', selectedOnly: 'boolean?' } },
  { type: 'timeline.trim', description: 'Trim the selected (or named) clip edge. Positive frames extend, negative trim.', params: { clipId: 'string?', edge: 'left|right', frames: 'number', ripple: 'boolean?' } },
  { type: 'timeline.move_clip', description: 'Move a clip to a new start time and optional track.', params: { clipId: 'string?', startSec: 'number', trackId: 'string?' } },
  { type: 'timeline.delete_clip', description: 'Delete a clip. Set ripple=true to close the gap.', params: { clipId: 'string?', ripple: 'boolean?' } },
  { type: 'timeline.add_title', description: 'Add a title clip on V2.', params: { text: 'string', subtext: 'string?', styleId: 'cinematic|lowerThird|minimal|editorial|chapter?', atSec: 'number?', durationSec: 'number?' } },
  { type: 'timeline.add_media', description: 'Append or insert a media item onto the timeline.', params: { mediaId: 'string?', mediaName: 'string?', mode: 'append|insert|overwrite?', atSec: 'number?' } },
  { type: 'timeline.set_clip_grade', description: 'Set primary grade values on the selected or named clip (baked as one node).', params: { clipId: 'string?', grade: { temperature: 'number?', tint: 'number?', exposure: 'number?', contrast: 'number?', saturation: 'number?', highlights: 'number?', shadows: 'number?', lut: 'string?' } } },
  { type: 'timeline.add_transition', description: 'Add a dissolve or dip transition.', params: { clipId: 'string?', type: 'Cross Dissolve|Dip to Black|Dip to White|Film Dissolve|Wipe|Iris?', placement: 'in|out?', durationFrames: 'number?' } },
  { type: 'timeline.set_clip_audio', description: 'Set audio clip level (dB) and fade lengths in frames.', params: { clipId: 'string?', volume: 'number?', fadeInFrames: 'number?', fadeOutFrames: 'number?' } },
  { type: 'captions.generate', description: 'Generate timeline captions from transcripts.', params: { replace: 'boolean?' } },
  { type: 'markers.detect_scenes', description: 'Run local scene detection on the selected / first video clip and add markers.', params: { clipId: 'string?' } },
  { type: 'export.render', description: 'Queue a render with optional overrides and wait for it to finish.', params: { fileName: 'string?', format: 'mp4|mov|webm|wav|mp3?', codec: 'h264|h265|prores|vp9|pcm|mp3?', width: 'number?', height: 'number?', quality: 'Draft|Standard|High|Master?', rangeMode: 'Entire Timeline|In to Out?', burnSubtitles: 'boolean?' } },
  { type: 'workspace.open', description: 'Switch workspace.', params: { workspace: 'media|cut|edit|fusion|color|fairlight|deliver|ai|cinema' } },
  { type: 'batch', description: 'Run an array of commands sequentially.', params: { commands: '[{type, params}]' } },
];

const pending = new Map();

export function automationInfo() {
  const s = loadSettings();
  return { enabled: s.automation?.enabled !== false, pending: pending.size, tokenTail: (s.automation?.token || '').slice(-4) };
}

export function enqueueAutomation(command, source = 'api') {
  const settings = loadSettings();
  if (settings.automation?.enabled === false) { const e = new Error('Automation is disabled in settings.'); e.status = 403; throw e; }
  const id = command.id || `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(Object.assign(new Error('The Mylan Resolve Studio window did not respond within 90 seconds. Open the app in a browser tab and try again.'), { status: 504 })); }, 90000);
    pending.set(id, { id, type: command.type, params: command.params || {}, source, createdAt: Date.now(), delivered: false, resolve: (result) => { clearTimeout(timer); resolve(result); }, reject: (err) => { clearTimeout(timer); reject(err); } });
  });
}

export function pollAutomation() {
  const out = [];
  for (const cmd of pending.values()) {
    cmd.delivered = true; out.push({ id: cmd.id, type: cmd.type, params: cmd.params, source: cmd.source, createdAt: cmd.createdAt });
  }
  return out;
}

export function completeAutomation(result) {
  const cmd = pending.get(result.id); if (!cmd) return false;
  pending.delete(result.id);
  cmd.resolve({ id: result.id, ok: !!result.ok, result: result.result, error: result.error });
  return true;
}

export function checkAutomationToken(req) {
  const s = loadSettings(); const token = s.automation?.token;
  const header = String(req.headers.authorization || '');
  const supplied = header.startsWith('Bearer ') ? header.slice(7).trim() : String(req.query.token || req.headers['x-resolve-token'] || '');
  return !!token && supplied === token;
}
