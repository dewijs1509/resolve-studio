import React, { useMemo, useRef } from 'react';
import { ArrowDownToLine, ArrowRightToLine, ChevronLeft, ChevronRight, Film, Info, Layers, ListVideo, Play, Scissors, SkipBack, SkipForward, Sparkles, Trash2, TriangleAlert, Zap } from 'lucide-react';
import { useStore } from '../store';
import { MediaPool } from '../components/MediaPool';
import { ProgramMonitor, SourceMonitor, useCaptionsPref } from '../components/Viewer';
import { Timeline } from '../components/Timeline';
import { Button, Panel, Splitter } from '../components/UI';
import { clamp, timecode } from '../lib/time';
import { clipEnd, timelineEnd } from '../lib/edit';
import { executeEditorCommand } from '../lib/editorCommands';
import type { Project } from '../types';

function CutOverview({ project }: { project: Project }) {
  const playhead = useStore(s => s.playhead); const ref = useRef<HTMLDivElement | null>(null); const end = Math.max(1, timelineEnd(project));
  const tracks = project.tracks; const video = tracks.filter(t => t.kind === 'video'); const audio = tracks.filter(t => t.kind === 'audio');
  const seek = (clientX: number) => { const el = ref.current; if (!el) return; const r = el.getBoundingClientRect(); const ratio = clamp((clientX - r.left) / r.width, 0, 1); useStore.getState().setPlayhead(Math.round(ratio * end)); };
  return (
    <div className="cut-overview" ref={ref} title="Timeline overview — click or drag to move the playhead"
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); seek(e.clientX); }}
      onPointerMove={e => { if (e.buttons === 1) seek(e.clientX); }}>
      <div className="cut-ov-rows">
        {[...video, ...audio].map(t => (
          <div key={t.id} className={`cut-ov-row kind-${t.kind}`}>
            {project.clips.filter(c => c.trackId === t.id).map(c => {
              const left = (c.start / end) * 100; const width = Math.max(0.5, (c.duration / end) * 100);
              return <div key={c.id} className={`cut-ov-clip kind-${c.kind} ${t.kind === 'audio' ? 'audio' : ''}`} style={{ left: `${left}%`, width: `${width}%`, background: c.kind === 'title' ? '#6b4ea8' : t.kind === 'audio' ? '#2b6b55' : c.kind === 'video' ? '#345d86' : c.color }} title={`${c.name} · ${timecode(c.start, project.settings.fps)} → ${timecode(clipEnd(c), project.settings.fps)}`} />;
            })}
          </div>
        ))}
      </div>
      {project.markers.map(m => <span key={m.id} className="cut-ov-marker" style={{ left: `${(m.time / end) * 100}%` }} title={m.name} />)}
      <div className="cut-ov-playhead" style={{ left: `${(playhead / end) * 100}%` }}><i /></div>
    </div>
  );
}

export function CutWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout);
  const selectedMediaId = useStore(s => s.selectedMediaId); const sourceMediaId = useStore(s => s.sourceMediaId); const playhead = useStore(s => s.playhead); const selectedClipId = useStore(s => s.selectedClipId);
  const [caps, toggleCaps] = useCaptionsPref();
  const projectRef = useRef(project); projectRef.current = project;
  const tape = useMemo(() => project ? [...project.media].sort((a, b) => (a.kind === 'audio' ? 1 : 0) - (b.kind === 'audio' ? 1 : 0) || a.name.localeCompare(b.name)) : [], [project?.media]);
  if (!project) return null;
  const fps = project.settings.fps; const tapeIndex = tape.findIndex(m => m.id === sourceMediaId); const activeTapeId = tapeIndex >= 0 ? tape[tapeIndex].id : null;
  const stepTape = (dir: number) => { if (!tape.length) return; const next = tape[(Math.max(0, tapeIndex) + dir + tape.length) % tape.length]; useStore.getState().selectMedia(next.id, { showInSource: true }); };
  const mediaId = selectedMediaId || sourceMediaId;
  const quick = async (type: string, params: Record<string, unknown> = {}) => { const r = await executeEditorCommand(type, params); if (!r.ok) useStore.getState().toast(r.error || 'Command failed.', 'warning'); };
  const selectedMedia = project.media.find(m => m.id === mediaId);
  const hasClip = !!selectedClipId;

  return (
    <div className="workspace ws-cut">
      <div className="ws-cut-top">
        <div className="ws-cut-left" style={{ width: layout.cutLeft }}><MediaPool compact showEffectsTab={false} /></div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ cutLeft: clamp(layout.cutLeft + dx, 210, 430) })} />
        <div className="cut-center">
          <div className="cut-tape-bar">
            <div className="cut-tape-title"><ListVideo size={13} /><strong>Source Tape</strong><span>{tape.length ? `${Math.max(0, tapeIndex) + 1} / ${tape.length} · ${activeTapeId ? tape[Math.max(0, tapeIndex)].name : 'no clip'}` : 'No media'}</span></div>
            <div className="cut-tape-actions">
              <Button size="xs" variant="ghost" icon={<ChevronLeft size={13} />} disabled={!tape.length} onClick={() => stepTape(-1)}>Previous</Button>
              <Button size="xs" variant="ghost" disabled={!tape.length} onClick={() => stepTape(1)}>Next<ChevronRight size={13} /></Button>
            </div>
          </div>
          <div className="cut-viewers">
            <div className="cut-viewer-pane source"><SourceMonitor /></div>
            <div className="cut-viewer-pane program"><ProgramMonitor showCaptions={caps} onToggleCaptions={toggleCaps} guides={false} /></div>
          </div>
        </div>
        <div className="cut-right">
          <Panel title="Cut Tools" icon={<Zap size={13} />} className="cut-tools-panel">
            <div className="cut-tool-section">
              <div className="cut-tool-label">Edit selected media</div>
              <div className="cut-quick-grid">
                <Button size="sm" variant="primary" icon={<ArrowRightToLine size={13} />} disabled={!mediaId} onClick={() => { if (mediaId) void quick('timeline.add_media', { mediaId, mode: 'append' }); }} title="Append to the end of the timeline (F12)">Append</Button>
                <Button size="sm" icon={<ArrowDownToLine size={13} />} disabled={!mediaId} onClick={() => { if (mediaId) void quick('timeline.add_media', { mediaId, mode: 'insert', atSec: playhead / fps }); }} title="Insert at the playhead and ripple later clips (F9)">Insert</Button>
                <Button size="sm" icon={<Layers size={13} />} disabled={!mediaId} onClick={() => { if (mediaId) void quick('timeline.add_media', { mediaId, mode: 'overwrite', atSec: playhead / fps }); }} title="Overwrite at the playhead (F10)">Overwrite</Button>
                <Button size="sm" icon={<Scissors size={13} />} onClick={() => { void quick('timeline.split', { frames: playhead }); }} title="Split clips at the playhead (⌘K)">Split</Button>
              </div>
              {selectedMedia && <div className="cut-selected-media"><img src={selectedMedia.thumbUrl} alt="" /><div><strong>{selectedMedia.name}</strong><span>{selectedMedia.kind.toUpperCase()} · {selectedMedia.width ? `${selectedMedia.width}×${selectedMedia.height} · ` : ''}{selectedMedia.kind === 'audio' ? `${Math.round(selectedMedia.duration)} s` : timecode(Math.round(selectedMedia.duration * fps), fps)}</span></div></div>}
            </div>
            <div className="cut-tool-section">
              <div className="cut-tool-label">Selected timeline clip</div>
              <div className="cut-tool-row">
                <Button size="sm" variant="outline" icon={<Trash2 size={12} />} disabled={!hasClip} onClick={() => { void quick('timeline.delete_clip', { ripple: true }); }}>Ripple Delete</Button>
                <Button size="sm" variant="outline" icon={<SkipBack size={12} />} title="Go to previous cut" onClick={() => { const cuts = [...new Set(project.clips.filter(c => c.kind !== 'title').flatMap(c => [c.start, clipEnd(c)]))].sort((a, b) => a - b).filter(f => f < playhead - 1); if (cuts.length) useStore.getState().setPlayhead(cuts[cuts.length - 1]); }}>Prev Cut</Button>
                <Button size="sm" variant="outline" icon={<SkipForward size={12} />} title="Go to next cut" onClick={() => { const cuts = [...new Set(project.clips.filter(c => c.kind !== 'title').flatMap(c => [c.start, clipEnd(c)]))].sort((a, b) => a - b).find(f => f > playhead + 1); if (cuts !== undefined) useStore.getState().setPlayhead(cuts); }}>Next Cut</Button>
              </div>
            </div>
            <div className="cut-tool-section">
              <div className="cut-tool-label"><Sparkles size={11} />Fast Review</div>
              <p className="cut-note">Fast Review plays every clip at speed so you can judge coverage quickly. Automatic speed-ramped review is not implemented; use the overview below to click any moment and step shots with Prev / Next Cut.</p>
              <Button size="sm" variant="outline" icon={<Play size={12} />} onClick={() => { const active = useStore.getState().selectedClipId; const clip = project.clips.find(c => c.id === active); useStore.getState().setPlayhead(clip ? clip.start + 1 : 0); useStore.getState().play(); useStore.getState().toast('Playing from the start of the selected clip at normal speed.', 'info'); }}>Play From Selected Clip</Button>
            </div>
            <div className="cut-tool-section">
              <div className="cut-tool-label"><TriangleAlert size={11} />Multicam & Sync</div>
              <div className="cut-limitation"><Info size={13} /><span>Timecode multicam angle switching is not implemented in this build. The Source Tape steps through selects in bin order, and the dual timeline gives you a fit-to-window overview above the detailed Cut timeline.</span></div>
            </div>
          </Panel>
        </div>
      </div>
      <Splitter direction="horizontal" onDrag={dy => setLayout({ cutTimelineHeight: clamp(layout.cutTimelineHeight - dy, 230, 620) })} />
      <div className="cut-timeline" style={{ height: layout.cutTimelineHeight }}>
        <div className="cut-overview-wrap"><div className="cut-overview-head"><span>Timeline Overview · Dual Timeline</span><span className="cut-ov-tc">{timecode(playhead, fps)} / {timecode(timelineEnd(project), fps)}</span></div><CutOverview project={project} /></div>
        <div className="cut-timeline-main"><Timeline variant="cut" tracksMode="all" /></div>
      </div>
    </div>
  );
}
