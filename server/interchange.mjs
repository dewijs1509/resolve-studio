// Timeline interchange and subtitle exporters. Pure functions over the shared project document.
// Formats: SRT, WebVTT, CMX3600 EDL, Final Cut Pro XML (FCPXML 1.10, basic).

const pad = (n, w = 2) => String(Math.max(0, Math.floor(n))).padStart(w, '0');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function framesToClock(frames, fps, sep = ':') {
  const f = Math.max(0, Math.round(frames));
  const whole = Math.floor(f / fps);
  const ff = f % fps;
  const s = whole % 60; const m = Math.floor(whole / 60) % 60; const h = Math.floor(whole / 3600);
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ff)}`;
}
function framesToSrtTime(frames, fps) {
  const totalMs = Math.round(frames / fps * 1000);
  const ms = totalMs % 1000; const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60; const m = Math.floor(totalSec / 60) % 60; const h = Math.floor(totalSec / 3600);
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}
function framesToVttTime(frames, fps) { return framesToSrtTime(frames, fps).replace(',', '.'); }
function cleanText(text) { return String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim(); }
function endFrameOf(clip) { return clip.start + clip.duration; }
function timelineEndOf(project) { const fps = project.settings?.fps || 24; const end = (project.clips || []).reduce((m, c) => Math.max(m, c.start + c.duration), 0); return { fps, end }; }

function enabledCaptions(project) {
  const { fps } = timelineEndOf(project);
  return (project.captions || []).filter(c => c.enabled !== false && cleanText(c.text) && c.end > c.start)
    .map(c => ({ ...c, start: Math.max(0, Math.round(c.start)), end: Math.max(0, Math.round(c.end)) }))
    .sort((a, b) => a.start - b.start || a.end - b.end).map(c => ({ ...c, fps }));
}

export function buildSRT(project) {
  const cues = enabledCaptions(project);
  return cues.map((c, i) => `${i + 1}\n${framesToSrtTime(c.start, c.fps)} --> ${framesToSrtTime(c.end, c.fps)}\n${cleanText(c.text)}\n`).join('\n');
}

export function buildVTT(project) {
  const cues = enabledCaptions(project);
  return 'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${framesToVttTime(c.start, c.fps)} --> ${framesToVttTime(c.end, c.fps)}\n${cleanText(c.text)}\n`).join('\n');
}

const mediaOf = (project, clip) => (project.media || []).find(m => m.id === clip.mediaId);
const safeReel = (s) => (String(s || 'AX').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 8) || 'AX').padEnd(8, ' ');
const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** CMX3600 EDL. Video events use channel V, audio events use A / A2 and titles use BL (black generator). */
export function buildEDL(project) {
  const { fps } = timelineEndOf(project);
  const lines = [];
  lines.push(`TITLE: ${cleanName(project.name || 'Untitled')}`);
  lines.push('FCM: NON-DROP FRAME');
  lines.push('');
  const events = [];
  const trackOrder = new Map((project.tracks || []).map((t, i) => [t.id, i]));
  const audioTracks = (project.tracks || []).filter(t => t.kind === 'audio').map(t => t.name);
  for (const clip of project.clips || []) {
    const srcIn = clip.kind === 'title' ? 0 : (clip.sourceIn || 0);
    const recIn = clip.start; const recOut = clip.start + clip.duration;
    const srcOut = srcIn + clip.duration;
    const media = mediaOf(project, clip);
    const track = (project.tracks || []).find(t => t.id === clip.trackId);
    let channel = 'V'; let reel = 'AX';
    if (clip.kind === 'audio') {
      const idx = audioTracks.indexOf(track?.name || clip.trackId);
      channel = idx <= 0 ? 'A' : 'A2'; reel = 'AX';
    } else if (clip.kind === 'title') { channel = 'V'; reel = 'BL'; }
    else { channel = 'V'; reel = safeReel(media?.reel || (media?.fileName || '').replace(/\.[^.]+$/, '').slice(-8) || 'AX'); }
    events.push({
      sort: [recIn, track?.kind === 'audio' ? 1 : 0, trackOrder.get(clip.trackId) ?? 99, srcIn],
      clip, media, srcIn, srcOut, recIn, recOut, channel, reel, trackName: track?.name || clip.trackId,
    });
  }
  events.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2] || a.sort[3] - b.sort[3]);
  let n = 0;
  for (const ev of events) {
    const num = pad(++n, 3);
    const rec = `${framesToClock(ev.recIn, fps)} ${framesToClock(ev.recOut, fps)}`;
    const src = `${framesToClock(ev.srcIn, fps)} ${framesToClock(ev.srcOut, fps)}`;
    lines.push(`${num}  ${ev.reel} ${ev.channel.padEnd(5, ' ')} C        ${src} ${rec}`);
    lines.push(`* FROM CLIP NAME: ${cleanName(ev.clip.name).toUpperCase()}`);
    if (ev.trackName) lines.push(`* TRACK: ${ev.trackName}`);
    if (ev.media?.fileName) lines.push(`* SOURCE FILE: ${ev.media.fileName}`);
    if (ev.channel === 'V' && ev.clip.kind !== 'title' && (ev.clip.fadeIn > 0 || ev.clip.transitionIn)) lines.push(`* EFFECT: ${ev.clip.transitionIn?.type || 'Fade'} (${ev.clip.transitionIn?.duration || ev.clip.fadeIn} FRAMES)`);
    lines.push('');
  }
  for (const m of project.markers || []) lines.push(`* MARKER ${framesToClock(m.time, fps)} ${m.color.toUpperCase()} ${cleanName(m.name)}${m.note ? ' — ' + cleanName(m.note) : ''}`);
  return lines.join('\n').replace(/\n+$/, '\n');
}

const xmlEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const rat = (frames, fps) => `${Math.round(frames)}/${Math.round(fps)}s`;
const FCP_FMT = (_w, h, fps) => `FFVideoFormat${h}p${Math.round(fps)}`;

/** Basic FCPXML 1.10: sequence format, video/audio asset clips, titles and markers. */
export function buildFCPXML(project) {
  const fps = project.settings?.fps || 24;
  const W = project.settings?.width || 1920; const H = project.settings?.height || 1080;
  const { end } = timelineEndOf(project);
  const media = project.media || [];
  const resources = [`    <format id="r1" name="${xmlEsc(FCP_FMT(W, H, fps))}" frameDuration="${rat(1, fps)}" width="${W}" height="${H}" colorSpace="1-1-1 (Rec. 709)"/>`];
  const assetIds = new Map();
  let rIdx = 2;
  for (const m of media) {
    if (!m.fileName) continue;
    const id = `r${rIdx++}`; assetIds.set(m.id, id);
    const isAudio = m.kind === 'audio';
    const dur = Math.max(1, Math.round((m.duration || 0) * fps));
    resources.push(`    <asset id="${id}" name="${xmlEsc(m.name || m.fileName)}" start="0s" duration="${rat(dur, fps)}" hasVideo="${isAudio ? 0 : 1}" hasAudio="${m.hasAudio || isAudio ? 1 : 0}" format="r1" videoSources="1">`);
    resources.push(`      <media-rep kind="original-media" src="${xmlEsc('file://media/' + encodeURIComponent(m.fileName))}"/>`);
    resources.push('    </asset>');
  }
  resources.push(`    <effect id="r_title" name="Basic Title" uid=".../Titles.localized/Basic Title.localized/Basic Title.moti"/>`);

  const clips = [...(project.clips || [])].filter(c => c.kind !== 'audio' && c.mediaId && assetIds.has(c.mediaId)).sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  const lines = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<!DOCTYPE fcpxml>');
  lines.push('<fcpxml version="1.10">');
  lines.push('  <resources>');
  lines.push(...resources);
  lines.push('  </resources>');
  lines.push('  <library>');
  lines.push(`    <event name="${xmlEsc(project.name || 'Mylan Resolve Studio Event')}">`);
  lines.push(`      <project name="${xmlEsc(project.name || 'Untitled')}">`);
  lines.push(`        <sequence format="r1" duration="${rat(end, fps)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`);
  lines.push('          <spine>');
  for (const c of clips) {
    const aRef = assetIds.get(c.mediaId);
    const startF = Math.max(0, c.sourceIn || 0); const durF = c.duration;
    const lane = c.trackId === 'V1' ? '' : ` lane="${c.trackId === 'V2' ? 1 : 2}"`;
    lines.push(`            <asset-clip ref="${aRef}"${lane} offset="${rat(c.start, fps)}" name="${xmlEsc(c.name)}" start="${rat(startF, fps)}" duration="${rat(durF, fps)}" tcFormat="NDF"/>`);
  }
  for (const t of (project.clips || []).filter(c => c.kind === 'title' && c.title).sort((a, b) => a.start - b.start)) {
    lines.push(`            <title ref="r_title" lane="3" offset="${rat(t.start, fps)}" name="${xmlEsc(t.name)}" start="${rat(0, fps)}" duration="${rat(t.duration, fps)}">`);
    lines.push(`              <text><text-style ref="ts1">${xmlEsc(t.title.text)}</text-style></text>`);
    lines.push('              <text-style-def id="ts1"><text-style font="Inter" fontSize="64" fontFace="Bold" fontColor="1 1 1 1"/></text-style-def>');
    lines.push('            </title>');
  }
  for (const c of (project.clips || []).filter(c => c.kind === 'audio' && c.mediaId && assetIds.has(c.mediaId)).sort((a, b) => a.start - b.start)) {
    const aRef = assetIds.get(c.mediaId);
    lines.push(`            <asset-clip ref="${aRef}" lane="-1" offset="${rat(c.start, fps)}" name="${xmlEsc(c.name)}" start="${rat(c.sourceIn || 0, fps)}" duration="${rat(c.duration, fps)}" tcFormat="NDF" audioRole="dialogue"/>`);
  }
  if (!clips.length && !(project.clips || []).some(c => c.kind === 'title' || c.kind === 'audio')) lines.push('            <gap offset="0s" duration="1s" name="Empty Timeline"/>');
  lines.push('          </spine>');
  lines.push('        </sequence>');
  lines.push('      </project>');
  lines.push('    </event>');
  lines.push('  </library>');
  lines.push('</fcpxml>');
  return lines.join('\n') + '\n';
}

export function buildInterchange(kind, project) {
  const base = (project.name || 'Timeline').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'Timeline';
  switch (kind) {
    case 'srt': return { fileName: `${base}.srt`, mime: 'application/x-subrip', content: buildSRT(project) };
    case 'vtt': return { fileName: `${base}.vtt`, mime: 'text/vtt', content: buildVTT(project) };
    case 'edl': return { fileName: `${base}.edl`, mime: 'text/plain', content: buildEDL(project) };
    case 'fcpxml': return { fileName: `${base}.fcpxml`, mime: 'application/xml', content: buildFCPXML(project) };
    default: throw Object.assign(new Error('Unknown interchange format. Use srt, vtt, edl or fcpxml.'), { status: 400 });
  }
}

// Exported helpers for tests and other server modules.
export const _internals = { framesToClock, framesToSrtTime, framesToVttTime, clamp };
