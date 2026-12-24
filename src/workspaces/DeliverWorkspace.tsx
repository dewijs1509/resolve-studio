import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine, CircleCheck, CircleX, Clock, Cpu, Download, FileText, FileVideo, Film, HardDrive, Info, ListVideo, Loader2, Play, RefreshCw, Rocket, Settings, ShieldCheck, Square, Terminal, Trash2, TriangleAlert, X,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../lib/api';
import { ProgramMonitor, useCaptionsPref } from '../components/Viewer';
import { Badge, Button, Panel, Select, Splitter, Toggle } from '../components/UI';
import { EXPORT_PRESETS } from '../lib/defaults';
import { clamp, formatBytes, formatDate, timecode } from '../lib/time';
import { timelineEnd } from '../lib/edit';
import type { ExportSettings, RenderJob } from '../types';

type InterchangeKind = 'srt' | 'vtt' | 'edl' | 'fcpxml';

const FORMAT_META: Record<ExportSettings['format'], { label: string; codecs: Array<{ value: ExportSettings['codec']; label: string }>; audio: ExportSettings['audioCodec']; hint: string }> = {
  mp4: { label: 'MP4', codecs: [{ value: 'h264', label: 'H.264 / AVC' }, { value: 'h265', label: 'H.265 / HEVC' }, { value: 'av1', label: 'AV1 (libaom · software, slow)' }], audio: 'aac', hint: 'Widest compatibility · H.264, H.265 or AV1 video with AAC audio' },
  mov: { label: 'QuickTime MOV', codecs: [{ value: 'prores', label: 'Apple ProRes 422 HQ' }, { value: 'dnxhr', label: 'Avid DNxHR (10-bit 4:2:2)' }], audio: 'pcm', hint: 'Professional mastering intermediates · ProRes or DNxHR with PCM audio' },
  webm: { label: 'WebM', codecs: [{ value: 'vp9', label: 'VP9' }], audio: 'opus', hint: 'Open web delivery · VP9 video with Opus audio' },
  wav: { label: 'Wave WAV', codecs: [{ value: 'pcm', label: 'PCM' }], audio: 'pcm', hint: 'Audio-only master · PCM stereo WAV at the selected sample rate and bit depth' },
  mp3: { label: 'MP3', codecs: [{ value: 'mp3', label: 'MP3 (LAME)' }], audio: 'mp3', hint: 'Audio-only review · MP3 stereo' },
};

function statusTone(status: RenderJob['status']): 'default' | 'accent' | 'green' | 'blue' | 'yellow' | 'red' | 'purple' | 'teal' {
  return status === 'Completed' ? 'green' : status === 'Rendering' ? 'accent' : status === 'Queued' ? 'blue' : status === 'Failed' ? 'red' : 'default';
}
function jobIcon(job: RenderJob) {
  if (job.status === 'Rendering') return <Loader2 size={14} className="spin" />; if (job.status === 'Completed') return <CircleCheck size={14} />; if (job.status === 'Failed') return <CircleX size={14} />; if (job.status === 'Cancelled') return <X size={14} />; return <Clock size={14} />;
}

function downloadText(fileName: string, content: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function JobMonitor({ job, onCancel, onRemove, onRerender }: { job: RenderJob | null; onCancel: (id: string) => void; onRemove: (id: string) => void; onRerender: (job: RenderJob) => void }) {
  if (!job) return <div className="deliver-monitor-empty"><ListVideo size={22} /><strong>No render selected</strong><span>Queue a render on the left, or select a job in the Render Queue to inspect its progress, log and output file.</span></div>;
  const busy = job.status === 'Queued' || job.status === 'Rendering';
  const v = job.verification;
  return (
    <div className="deliver-monitor">
      <div className="deliver-job-head">
        <div className="deliver-job-title"><span className={`deliver-job-icon st-${job.status.toLowerCase()}`}>{jobIcon(job)}</span><div><strong>{job.fileName}</strong><span>{job.presetName} · {job.resolution} · {job.fps} fps · {job.format.toUpperCase()} / {job.codec.toUpperCase()}</span></div></div>
        <Badge tone={statusTone(job.status)}>{job.status}{busy ? ` · ${Math.round(job.progress)}%` : ''}</Badge>
      </div>
      <div className="deliver-progress"><div className={`deliver-progress-track st-${job.status.toLowerCase()}`}><i style={{ width: `${clamp(job.progress, 0, 100)}%` }} /></div><div className="deliver-progress-meta"><span>{job.status === 'Rendering' ? 'Encoding with FFmpeg…' : job.status === 'Queued' ? 'Waiting for the encoder…' : job.status === 'Completed' ? 'Render complete, output verified — ready to download' : job.status === 'Failed' ? 'Render failed' : 'Render cancelled'}</span><b>{Math.round(job.progress)}%</b></div></div>
      {job.error && <div className="deliver-error"><TriangleAlert size={13} /><span>{job.error}</span></div>}
      {v && (
        <div className={`deliver-verify ${v.ok ? 'ok' : 'bad'}`}>
          <div className="deliver-verify-head">{v.ok ? <ShieldCheck size={13} /> : <TriangleAlert size={13} />}<strong>{v.ok ? 'Output verified by ffprobe' : 'Verification problems'}</strong><span>{v.durationSec ? `${v.durationSec.toFixed(3)} s` : ''}</span></div>
          <div className="deliver-verify-grid">
            {v.video && <span><b>Video</b>{v.video.codec}{v.video.profile ? ` · ${v.video.profile}` : ''} · {v.video.width}×{v.video.height} · {v.video.fps} fps{v.video.pixFmt ? ` · ${v.video.pixFmt}` : ''}</span>}
            {v.audio && <span><b>Audio</b>{v.audio.codec} · {v.audio.sampleRate} Hz · {v.audio.channels} ch</span>}
            {typeof v.avDeltaSec === 'number' && <span><b>A/V delta</b>{v.avDeltaSec.toFixed(3)} s</span>}
            <span><b>Container</b>{v.format || '—'}{typeof v.size === 'number' ? ` · ${formatBytes(v.size)}` : ''}</span>
          </div>
          {v.problems.length > 0 && <ul className="deliver-verify-problems">{v.problems.map(p => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
      {job.logTail && <pre className="deliver-log">{job.logTail}</pre>}
      <div className="deliver-job-facts">
        <div><span>Job ID</span><b className="mono-sm">{job.id}</b></div><div><span>Created</span><b>{formatDate(job.createdAt)}</b></div>
        {job.startedAt && <div><span>Started</span><b>{formatDate(job.startedAt)}</b></div>}{job.completedAt && <div><span>Finished</span><b>{formatDate(job.completedAt)}</b></div>}
        {job.size && <div><span>File size</span><b>{formatBytes(job.size)}</b></div>}<div><span>Output path</span><b className="mono-sm">data/exports/{job.fileName}</b></div>
        {job.settings && <div><span>Range</span><b>{job.settings.rangeMode}{job.settings.burnSubtitles ? ' · Subtitles burned in' : ''}</b></div>}
      </div>
      <div className="deliver-job-actions">
        {job.status === 'Completed' && job.url && <a className="btn btn-primary btn-md deliver-download" href={job.url} download={job.fileName}><Download size={14} />Download {job.format.toUpperCase()}</a>}
        {job.status === 'Completed' && job.url && <a className="btn btn-outline btn-md" href={job.url} target="_blank" rel="noreferrer"><Play size={13} />Open Output</a>}
        <a className="btn btn-ghost btn-md" href={api.jobLogUrl(job.id)} target="_blank" rel="noreferrer"><FileText size={13} />Render Log</a>
        {busy && <Button variant="danger" icon={<Square size={12} />} onClick={() => onCancel(job.id)}>Cancel Render</Button>}
        {!busy && <Button variant="outline" icon={<RefreshCw size={12} />} onClick={() => onRerender(job)}>Render Again</Button>}
        {!busy && <Button variant="ghost" icon={<Trash2 size={12} />} onClick={() => onRemove(job.id)}>Remove from Queue</Button>}
      </div>
    </div>
  );
}

export function DeliverWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const settings = useStore(s => s.exportSettings); const queue = useStore(s => s.renderQueue);
  const inPoint = useStore(s => s.inPoint); const outPoint = useStore(s => s.outPoint); const [selectedJobId, setSelectedJobId] = useState<string | null>(queue[0]?.id || null); const [error, setError] = useState<string | null>(null); const [queuing, setQueuing] = useState(false);
  const [exportingKind, setExportingKind] = useState<InterchangeKind | null>(null);
  const [caps, toggleCaps] = useCaptionsPref();
  useEffect(() => { if (selectedJobId && queue.some(j => j.id === selectedJobId)) return; setSelectedJobId(queue[0]?.id || null); }, [queue]);
  if (!project) return null;
  const fps = project.settings.fps; const end = timelineEnd(project); const durationFrames = settings.rangeMode === 'In to Out' && inPoint !== null && outPoint !== null && outPoint > inPoint ? outPoint - inPoint : end; const durationSec = durationFrames / fps;
  const selectedJob = queue.find(j => j.id === selectedJobId) || null; const meta = FORMAT_META[settings.format];
  const audioOnly = settings.format === 'wav' || settings.format === 'mp3';
  const patch = (p: Partial<ExportSettings>) => useStore.getState().updateExportSettings(p);
  const changeFormat = (format: ExportSettings['format']) => { const m = FORMAT_META[format]; const audioOnlyNext = format === 'wav' || format === 'mp3'; patch({ format, codec: m.codecs[0].value, audioCodec: m.audio, exportVideo: !audioOnlyNext, exportAudio: true, burnSubtitles: audioOnlyNext ? false : settings.burnSubtitles, quality: format === 'mov' ? 'Master' : settings.quality, dnxProfile: 'dnxhr_hqx' }); };
  const changeResolution = (v: string) => { const [width, height] = v.split('x').map(Number); patch({ width, height }); };
  const estimatedMb = settings.bitrateKbps && settings.bitrateKbps > 0 ? (settings.bitrateKbps * 1000 * durationSec) / 8 / (1024 * 1024) : null;
  const activeCount = queue.filter(j => j.status === 'Rendering' || j.status === 'Queued').length;
  const nameFromProject = () => { const base = project.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'Timeline'; patch({ fileName: `${base}_v01` }); };
  const submitRender = async () => {
    setError(null); setQueuing(true);
    try {
      if (!settings.fileName.trim()) throw new Error('Enter an output file name.');
      if (settings.rangeMode === 'In to Out' && (inPoint === null || outPoint === null || outPoint <= inPoint)) throw new Error('Set both In and Out points on the timeline (I / O), or switch Range to Entire Timeline.');
      if (end <= 0) throw new Error('The timeline is empty. Add clips before rendering.');
      const job = await useStore.getState().queueRender({ presetName: settings.presetName || 'Custom Export' });
      setSelectedJobId(job.id); useStore.getState().toast(`Render queued: ${job.fileName}`, 'success');
    } catch (err) { const msg = (err as Error).message; setError(msg); useStore.getState().toast(msg, 'error'); } finally { setQueuing(false); }
  };
  const rerender = async (job: RenderJob) => { try { const nj = await useStore.getState().queueRender({ ...(job.settings || {}), fileName: job.fileName.replace(/\.[a-z0-9]+$/i, '') + '_r', presetName: job.presetName }, undefined); setSelectedJobId(nj.id); useStore.getState().toast(`Queued again: ${nj.fileName}`, 'success'); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } };
  const exportFile = async (kind: InterchangeKind) => {
    setExportingKind(kind);
    try {
      const out = await api.interchange(kind, useStore.getState().project || project);
      downloadText(out.fileName, out.content, out.mime);
      useStore.getState().toast(`Exported ${out.fileName}.`, 'success');
    } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setExportingKind(null); }
  };
  const activePreset = EXPORT_PRESETS.find(p => p.name === settings.presetName);
  const resValue = `${settings.width}x${settings.height}`;
  const resOptions = [
    { value: '1920x1080', label: '1920 × 1080 · HD 1080p' }, { value: '2048x1080', label: '2048 × 1080 · DCI 2K' },
    { value: '3840x2160', label: '3840 × 2160 · UHD 4K' }, { value: '4096x2160', label: '4096 × 2160 · DCI 4K' },
    { value: '1280x720', label: '1280 × 720 · HD 720p' }, { value: '1080x1920', label: '1080 × 1920 · Vertical 9:16' }, { value: '1080x1080', label: '1080 × 1080 · Square 1:1' },
  ];
  if (!resOptions.some(o => o.value === resValue) && settings.width > 0) resOptions.unshift({ value: resValue, label: `${settings.width} × ${settings.height} · Custom` });
  const pcmAudio = settings.audioCodec === 'pcm' || settings.format === 'mov' || settings.format === 'wav';

  return (
    <div className="workspace ws-deliver">
      <div className="ws-deliver-left" style={{ width: layout.deliverLeft }}>
        <Panel title="Render Settings" icon={<Settings size={13} />} className="deliver-settings-panel">
          <div className="deliver-settings-scroll">
            <div className="deliver-presets-head"><span className="section-label">Format Presets</span><span className="deliver-preset-current">{settings.presetName}</span></div>
            <div className="deliver-presets">
              {EXPORT_PRESETS.map(p => <button key={p.name} type="button" className={`deliver-preset ${settings.presetName === p.name ? 'active' : ''}`} onClick={() => { useStore.getState().applyExportPreset(p.name, p.settings); }} title={p.hint}><span className="deliver-preset-name">{p.name}</span><em>{p.hint}</em></button>)}
              {!activePreset && <div className="deliver-preset custom active"><span className="deliver-preset-name">Custom Render Settings</span><em>Modified from a preset</em></div>}
            </div>
            <div className="deliver-section-title"><FileVideo size={12} />File</div>
            <div className="deliver-field"><label>File name</label><div className="deliver-name-row"><input className="plain-input mono" value={settings.fileName} onChange={e => patch({ fileName: e.target.value.replace(/[\\/:*?"<>|]/g, '_') })} placeholder="Export name" /><Button size="xs" variant="outline" onClick={nameFromProject} title="Build a name from the project">Use project</Button></div><em className="deliver-ext">.{settings.format === 'mov' ? 'mov' : settings.format}</em></div>
            <div className="deliver-section-title"><Film size={12} />Video</div>
            <div className="deliver-grid">
              <div className="deliver-field"><label>Format</label><Select value={settings.format} onChange={v => changeFormat(v as ExportSettings['format'])} options={Object.entries(FORMAT_META).map(([id, m]) => ({ value: id, label: m.label }))} /></div>
              <div className="deliver-field"><label>Codec</label><Select value={settings.codec} onChange={v => patch({ codec: v as ExportSettings['codec'] })} options={meta.codecs.map(c => ({ value: c.value, label: c.label }))} disabled={meta.codecs.length === 1} /></div>
              {settings.codec === 'dnxhr' && <div className="deliver-field"><label>DNxHR profile</label><Select value={settings.dnxProfile || 'dnxhr_hqx'} onChange={v => patch({ dnxProfile: v as ExportSettings['dnxProfile'] })} options={[{ value: 'dnxhr_hqx', label: 'HQX · 10-bit 4:2:2' }, { value: 'dnxhr_hq', label: 'HQ · 8-bit 4:2:2' }, { value: 'dnxhr_sq', label: 'SQ · 8-bit 4:2:2' }]} /></div>}
              <div className="deliver-field"><label>Resolution</label><Select value={resValue} onChange={changeResolution} options={resOptions} /></div>
              <div className="deliver-field"><label>Frame rate</label><Select value={settings.fps} onChange={v => patch({ fps: Number(v) })} options={[fps, 23.976, 24, 25, 30, 50, 60].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b).map(v => ({ value: v, label: `${v} fps${v === fps ? ' · Project' : ''}` }))} /></div>
              <div className="deliver-field"><label>Quality</label><Select value={settings.quality} onChange={v => patch({ quality: v as ExportSettings['quality'] })} disabled={audioOnly} options={[{ value: 'Draft', label: 'Draft · fast' }, { value: 'Standard', label: 'Standard' }, { value: 'High', label: 'High' }, { value: 'Master', label: 'Master · best' }]} /></div>
              <div className="deliver-field"><label>Bitrate (kb/s, blank = CRF)</label><input className="plain-input mono" type="number" min={0} step={500} value={settings.bitrateKbps ?? 0} disabled={audioOnly || settings.codec === 'prores' || settings.codec === 'dnxhr'} onChange={e => patch({ bitrateKbps: Math.max(0, Number(e.target.value) || 0) || undefined })} placeholder="Auto (CRF)" /></div>
            </div>
            <div className="deliver-format-hint"><Info size={12} /><span>{meta.hint}.{settings.codec === 'av1' ? ' AV1 is software encoded and much slower than H.264; use Draft or Standard for tests.' : ''}{audioOnly ? '' : ' Output is verified with ffprobe when encoding finishes.'}</span></div>
            <div className="deliver-toggles">
              <div className="deliver-toggle-row"><div><strong>Export video</strong><span>{audioOnly ? 'Off for audio-only formats' : 'Encode picture, grades, Fusion and subtitles'}</span></div><Toggle checked={settings.exportVideo} onChange={v => patch({ exportVideo: v })} /></div>
              <div className="deliver-toggle-row"><div><strong>Export audio</strong><span>Full Fairlight mix with EQ, compression, limiter and master gain</span></div><Toggle checked={settings.exportAudio} onChange={v => patch({ exportAudio: v })} /></div>
              <div className="deliver-toggle-row"><div><strong>Burn in subtitles</strong><span>{project.captions.length} cue{project.captions.length === 1 ? '' : 's'} on the timeline{audioOnly ? ' · video only' : ''}</span></div><Toggle checked={settings.burnSubtitles} onChange={v => patch({ burnSubtitles: v })} /></div>
            </div>
            <div className="deliver-section-title"><Cpu size={12} />Audio & Range</div>
            <div className="deliver-grid">
              <div className="deliver-field"><label>Audio codec</label><Select value={settings.audioCodec} onChange={v => patch({ audioCodec: v as ExportSettings['audioCodec'] })} options={[{ value: 'aac', label: 'AAC' }, { value: 'pcm', label: 'PCM' }, { value: 'opus', label: 'Opus' }, { value: 'mp3', label: 'MP3' }]} /></div>
              <div className="deliver-field"><label>Audio bitrate (kb/s)</label><Select value={settings.audioBitrateKbps} onChange={v => patch({ audioBitrateKbps: Number(v) })} disabled={settings.audioCodec === 'pcm'} options={[128, 160, 192, 256, 320, 1536].map(v => ({ value: v, label: settings.audioCodec === 'pcm' ? 'PCM' : `${v} kb/s` }))} /></div>
              <div className="deliver-field"><label>Sample rate</label><Select value={settings.audioSampleRate || 48000} onChange={v => patch({ audioSampleRate: Number(v) as 44100 | 48000 })} options={[{ value: 48000, label: '48 000 Hz' }, { value: 44100, label: '44 100 Hz' }]} /></div>
              {pcmAudio && <div className="deliver-field"><label>PCM bit depth</label><Select value={settings.pcmBitDepth || 24} onChange={v => patch({ pcmBitDepth: Number(v) as 16 | 24 })} options={[{ value: 24, label: '24-bit PCM' }, { value: 16, label: '16-bit PCM' }]} /></div>}
              <div className="deliver-field"><label>Render range</label><Select value={settings.rangeMode} onChange={v => patch({ rangeMode: v as ExportSettings['rangeMode'] })} options={[{ value: 'Entire Timeline', label: 'Entire Timeline' }, { value: 'In to Out', label: 'In to Out' }]} /></div>
              <div className="deliver-field"><label>In / Out points</label><div className={`deliver-range-io ${inPoint !== null && outPoint !== null ? 'set' : ''}`}><span>IN {inPoint !== null ? timecode(inPoint, fps) : '— — —'}</span><span>OUT {outPoint !== null ? timecode(outPoint, fps) : '— — —'}</span></div></div>
            </div>
            <div className="deliver-summary">
              <div><span>Duration</span><b>{timecode(durationFrames, fps)}</b></div><div><span>Frames</span><b>{durationFrames} @ {settings.fps} fps</b></div><div><span>Est. size</span><b>{estimatedMb ? `~${estimatedMb.toFixed(1)} MB` : 'CRF quality'}</b></div><div><span>Encoder</span><b>FFmpeg · software</b></div>
            </div>
            <div className="deliver-accel-note"><Cpu size={12} /><span><b>Software encode only:</b> libx264, libx265, prores_ks, dnxhd (DNxHR), libvpx-vp9 and libaom-av1. Hardware encoders (Apple VideoToolbox, NVENC, Quick Sync) are not available in this Linux build.</span></div>
            {error && <div className="deliver-error"><TriangleAlert size={13} /><span>{error}</span></div>}
            <div className="deliver-queue-btn-row"><Button variant="primary" size="lg" icon={queuing ? <Loader2 size={15} className="spin" /> : <Rocket size={15} />} disabled={queuing} onClick={() => { void submitRender(); }} className="deliver-queue-btn">{queuing ? 'Submitting…' : 'Add to Render Queue'}</Button></div>
            <div className="deliver-section-title"><FileText size={12} />Subtitles & Interchange</div>
            <div className="deliver-interchange">
              <Button size="xs" variant="outline" disabled={exportingKind !== null} onClick={() => { void exportFile('srt'); }} title="SubRip subtitle file from the timeline captions">Subtitles · SRT</Button>
              <Button size="xs" variant="outline" disabled={exportingKind !== null} onClick={() => { void exportFile('vtt'); }} title="WebVTT subtitle file">Subtitles · VTT</Button>
              <Button size="xs" variant="outline" disabled={exportingKind !== null} onClick={() => { void exportFile('edl'); }} title="CMX3600 edit decision list">EDL · CMX3600</Button>
              <Button size="xs" variant="outline" disabled={exportingKind !== null} onClick={() => { void exportFile('fcpxml'); }} title="Basic Final Cut Pro XML 1.10 timeline">FCPXML 1.10</Button>
            </div>
            <div className="deliver-local-note"><HardDrive size={12} /><span>Renders are written to <code>data/exports/</code> on the studio server and download from the queue. Subtitles and edit lists download directly from the browser.</span></div>
          </div>
        </Panel>
      </div>
      <Splitter direction="vertical" onDrag={dx => setLayout({ deliverLeft: clamp(layout.deliverLeft + dx, 300, 500) })} />
      <div className="deliver-center">
        <div className="deliver-viewer"><ProgramMonitor showCaptions={settings.burnSubtitles || caps} onToggleCaptions={toggleCaps} guides={false} label="DELIVER · PREVIEW" overlay={<div className="deliver-ov-tag"><span>{settings.width}×{settings.height} · {settings.fps} fps · {meta.label}</span>{settings.burnSubtitles && <em>Subtitles burn-in</em>}</div>} /></div>
        <div className="deliver-monitor-wrap"><div className="deliver-monitor-head"><span className="section-label"><Terminal size={12} />Job Monitor</span><span className="deliver-monitor-hint">Queue status and ffprobe verification update live while the studio is open</span></div><div className="deliver-monitor-scroll"><JobMonitor job={selectedJob} onCancel={id => { void useStore.getState().cancelRender(id); }} onRemove={id => { useStore.getState().removeRender(id); if (selectedJobId === id) setSelectedJobId(null); }} onRerender={job => { void rerender(job); }} /></div></div>
      </div>
      <Splitter direction="vertical" onDrag={dx => setLayout({ deliverRight: clamp(layout.deliverRight - dx, 280, 520) })} />
      <div className="ws-deliver-right" style={{ width: layout.deliverRight }}>
        <Panel title="Render Queue" icon={<ListVideo size={13} />} className="deliver-queue-panel" actions={<div className="deliver-queue-head-actions"><Badge tone={activeCount ? 'accent' : 'default'}>{activeCount ? `${activeCount} active` : 'Idle'}</Badge><Button size="xs" variant="ghost" icon={<Trash2 size={11} />} disabled={!queue.some(j => !['Queued', 'Rendering'].includes(j.status))} onClick={() => { for (const j of queue.filter(x => !['Queued', 'Rendering'].includes(x.status))) useStore.getState().removeRender(j.id); }} title="Remove finished jobs">Clear Done</Button></div>}>
          <div className="deliver-queue-scroll">
            {queue.length === 0 && <div className="deliver-queue-empty"><ListVideo size={22} /><strong>Queue is empty</strong><span>Choose a preset and press “Add to Render Queue”. Completed files stay downloadable here.</span></div>}
            {queue.map(job => (
              <button key={job.id} type="button" className={`deliver-queue-item ${job.id === selectedJobId ? 'selected' : ''}`} onClick={() => setSelectedJobId(job.id)}>
                <div className="dqi-top"><span className={`dqi-icon st-${job.status.toLowerCase()}`}>{jobIcon(job)}</span><div className="dqi-title"><strong>{job.fileName}</strong><em>{job.presetName}</em></div><Badge tone={statusTone(job.status)}>{job.status}</Badge></div>
                <div className="dqi-meta"><span>{job.resolution}</span><span>{job.fps} fps</span><span>{job.format.toUpperCase()} · {job.codec.toUpperCase()}</span>{job.size ? <span>{formatBytes(job.size)}</span> : null}</div>
                <div className="dqi-progress"><i style={{ width: `${clamp(job.progress, 0, 100)}%` }} className={`st-${job.status.toLowerCase()}`} /></div>
                <div className="dqi-foot"><span>{formatDate(job.createdAt)}</span><span>{job.status === 'Completed' && job.url ? <a href={job.url} download={job.fileName} onClick={e => e.stopPropagation()} className="dqi-download" title="Download render"><ArrowDownToLine size={11} />Download</a> : `${Math.round(job.progress)}%`}</span></div>
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
