import React, { useState } from 'react';
import {
  AudioLines, Clapperboard, ExternalLink, Film, Info, Link2, Music2, Palette, RotateCcw, SlidersHorizontal, Sparkles, Type, Volume2, Workflow, Move, Layers,
} from 'lucide-react';
import { useStore } from '../store';
import type { ClipTransition, Grade, TimelineClip, TitleStyle } from '../types';
import { LUT_LOOKS, RESOLVE_ORANGE, titleStylePreset } from '../lib/defaults';
import { clipEnd } from '../lib/edit';
import { combineGradeNodes, gradeIsNeutral, gradeShortLabel } from '../lib/grade';
import { formatBytes, timecode } from '../lib/time';
import { Badge, Button, FieldRow, Select, Slider, Tabs, TextInput, Toggle } from './UI';

type InspTab = 'video' | 'audio' | 'color' | 'info';

function TitleEditor({ clip }: { clip: TimelineClip }) {
  const title = clip.title; if (!title) return null; const store = useStore.getState(); void store;
  const setTitle = (patch: Partial<TitleStyle>, coalesce: string) => useStore.getState().updateClip(clip.id, { title: { ...title, ...patch } }, `title:${clip.id}:${coalesce}`);
  const changeStyle = (styleId: TitleStyle['styleId']) => {
    const preset = titleStylePreset(styleId); useStore.getState().updateClip(clip.id, { title: { ...title, ...preset } });
  };
  return (
    <>
      <div className="insp-section">
        <div className="insp-section-title"><Type size={12} />Title<span className="spacer" /><Badge tone="purple">Generator</Badge></div>
        <TextInput label="Text" value={title.text} multiline rows={2} onChange={v => setTitle({ text: v }, 'text')} placeholder="Title text" />
        <TextInput label="Subtitle" value={title.subtext || ''} onChange={v => setTitle({ subtext: v }, 'subtext')} placeholder="Optional subtitle or credit" />
        <FieldRow label="Style"><Select value={title.styleId} onChange={v => changeStyle(v as TitleStyle['styleId'])} options={[{ value: 'cinematic', label: 'Cinematic Main Title' }, { value: 'editorial', label: 'Editorial Statement' }, { value: 'lowerThird', label: 'Lower Third' }, { value: 'chapter', label: 'Chapter Card' }, { value: 'minimal', label: 'Minimal Caption' }]} /></FieldRow>
        <FieldRow label="Size"><div className="seg-inline">{([['small', 'S'], ['medium', 'M'], ['large', 'L']] as Array<[TitleStyle['size'], string]>).map(([v, l]) => <button key={v} type="button" className={title.size === v ? 'active' : ''} onClick={() => setTitle({ size: v }, 'size')}>{l}</button>)}</div></FieldRow>
        <FieldRow label="Align"><div className="seg-inline three">{([['left', 'Left'], ['center', 'Center'], ['right', 'Right']] as Array<[TitleStyle['align'], string]>).map(([v, l]) => <button key={v} type="button" className={title.align === v ? 'active' : ''} onClick={() => setTitle({ align: v }, 'align')}>{l}</button>)}</div></FieldRow>
        <Slider label="Position X" value={Math.round(title.x * 100)} min={0} max={100} step={1} unit="%" onChange={v => setTitle({ x: v / 100 }, 'x')} />
        <Slider label="Position Y" value={Math.round(title.y * 100)} min={0} max={100} step={1} unit="%" onChange={v => setTitle({ y: v / 100 }, 'y')} />
        <div className="insp-colors">
          <label className="color-field"><span>Text</span><input type="color" value={title.color} onChange={e => setTitle({ color: e.target.value }, 'color')} /></label>
          <label className="color-field"><span>Accent</span><input type="color" value={title.accent || '#f0a24b'} onChange={e => setTitle({ accent: e.target.value }, 'accent')} /></label>
        </div>
      </div>
      <div className="insp-note">Title clips render in the viewer and in FFmpeg exports with fades. Use Fusion for animated motion graphics.</div>
    </>
  );
}

function TransformEditor({ clip }: { clip: TimelineClip }) {
  const t = clip.transform;
  const set = (patch: Partial<typeof t>, key: string) => useStore.getState().updateClip(clip.id, { transform: { ...t, ...patch } }, `transform:${clip.id}:${key}`);
  return (
    <div className="insp-section">
      <div className="insp-section-title"><Move size={12} />Transform<span className="spacer" /><button type="button" className="text-btn" onClick={() => useStore.getState().updateClip(clip.id, { transform: { scale: 100, positionX: 0, positionY: 0, rotation: 0, opacity: 100 } })}><RotateCcw size={11} />Reset</button></div>
      <Slider label="Scale" value={Math.round(t.scale)} min={20} max={300} step={1} unit="%" defaultValue={100} onChange={v => set({ scale: v }, 'scale')} />
      <Slider label="Position X" value={t.positionX} min={-100} max={100} step={0.5} unit="%" defaultValue={0} onChange={v => set({ positionX: v }, 'px')} digits={1} />
      <Slider label="Position Y" value={t.positionY} min={-100} max={100} step={0.5} unit="%" defaultValue={0} onChange={v => set({ positionY: v }, 'py')} digits={1} />
      <Slider label="Rotation" value={t.rotation} min={-180} max={180} step={0.5} unit="°" defaultValue={0} onChange={v => set({ rotation: v }, 'rot')} digits={1} />
      <Slider label="Opacity" value={Math.round(t.opacity)} min={0} max={100} step={1} unit="%" defaultValue={100} onChange={v => set({ opacity: v }, 'op')} />
      <div className="insp-note">Full-frame clips use cover scaling, matching Resolve&apos;s default Fill. Scale below 100% reveals the tracks below.</div>
    </div>
  );
}

function TransitionEditor({ clip }: { clip: TimelineClip }) {
  const maxDur = Math.max(4, Math.floor(clip.duration / 2));
  const types: Array<ClipTransition['type']> = ['Cross Dissolve', 'Dip to Black', 'Dip to White', 'Film Dissolve', 'Wipe', 'Edge Wipe', 'Iris'];
  const setTr = (placement: 'in' | 'out', value: string) => {
    const key = placement === 'in' ? 'transitionIn' : 'transitionOut'; const cur = placement === 'in' ? clip.transitionIn : clip.transitionOut;
    if (value === 'none') useStore.getState().updateClip(clip.id, { [key]: undefined });
    else useStore.getState().updateClip(clip.id, { [key]: { type: value as ClipTransition['type'], duration: Math.min(cur?.duration || 10, maxDur) } }, `trtype:${clip.id}:${placement}`);
  };
  const setDur = (placement: 'in' | 'out', dur: number) => {
    const key = placement === 'in' ? 'transitionIn' : 'transitionOut'; const cur = placement === 'in' ? clip.transitionIn : clip.transitionOut; if (!cur) return;
    useStore.getState().updateClip(clip.id, { [key]: { ...cur, duration: dur } }, `trdur:${clip.id}:${placement}`);
  };
  return (
    <div className="insp-section">
      <div className="insp-section-title"><Layers size={12} />Transitions</div>
      <FieldRow label="Transition In"><Select value={clip.transitionIn?.type || 'none'} onChange={v => setTr('in', v)} options={[{ value: 'none', label: 'None' }, ...types.map(t => ({ value: t, label: t }))]} /></FieldRow>
      {clip.transitionIn && <Slider label="Duration" value={clip.transitionIn.duration} min={4} max={maxDur} step={1} unit="f" onChange={v => setDur('in', v)} />}
      <FieldRow label="Transition Out"><Select value={clip.transitionOut?.type || 'none'} onChange={v => setTr('out', v)} options={[{ value: 'none', label: 'None' }, ...types.map(t => ({ value: t, label: t }))]} /></FieldRow>
      {clip.transitionOut && <Slider label="Duration" value={clip.transitionOut.duration} min={4} max={maxDur} step={1} unit="f" onChange={v => setDur('out', v)} />}
    </div>
  );
}

function AudioEditor({ clip }: { clip: TimelineClip }) {
  const project = useStore(s => s.project)!;
  const linkedAudio = clip.linkGroup ? project.clips.find(c => c.linkGroup === clip.linkGroup && c.kind === 'audio' && c.id !== clip.id) : undefined;
  if (clip.kind !== 'audio') {
    return (
      <div className="insp-section">
        <div className="insp-section-title"><Volume2 size={12} />Audio</div>
        <div className="insp-note big"><Film size={16} />This picture clip is muted in the timeline mix. Video files with sound get a linked audio clip on A1 when added. Title clips have no audio.</div>
        {linkedAudio && <div className="insp-linked"><Music2 size={14} /><div><strong>Linked audio: {linkedAudio.name}</strong><span>Track {linkedAudio.trackId} · {linkedAudio.volume} dB</span></div><Button size="xs" onClick={() => useStore.getState().selectClip(linkedAudio.id)}>Select</Button></div>}
        <div className="insp-note">Levels, EQ, compression and pan live in the Fairlight mixer.</div>
        <Button size="sm" variant="outline" icon={<AudioLines size={13} />} onClick={() => useStore.getState().setWorkspace('fairlight')}>Open in Fairlight</Button>
      </div>
    );
  }
  const set = (patch: Partial<TimelineClip>, key: string) => useStore.getState().updateClip(clip.id, patch, `audio:${clip.id}:${key}`);
  const maxFade = Math.max(4, Math.floor(clip.duration / 2));
  const strip = project.mixer.strips.find(s => s.trackId === clip.trackId);
  return (
    <>
      <div className="insp-section">
        <div className="insp-section-title"><Volume2 size={12} />Clip Audio<span className="spacer" /><Badge tone="green">Track {clip.trackId}</Badge></div>
        <Slider label="Level" value={clip.volume} min={-48} max={12} step={0.5} unit="dB" defaultValue={0} onChange={v => set({ volume: v }, 'vol')} digits={1} />
        <Slider label="Fade In" value={clip.fadeIn} min={0} max={maxFade} step={1} unit="f" defaultValue={0} onChange={v => set({ fadeIn: v }, 'fi')} />
        <Slider label="Fade Out" value={clip.fadeOut} min={0} max={maxFade} step={1} unit="f" defaultValue={0} onChange={v => set({ fadeOut: v }, 'fo')} />
        <div className="insp-kv"><span>Fade In</span><b>{(clip.fadeIn / project.settings.fps).toFixed(2)} s</b><span>Fade Out</span><b>{(clip.fadeOut / project.settings.fps).toFixed(2)} s</b><span>Track strip</span><b>{strip ? `${strip.name} · ${strip.faderDb} dB` : '—'}</b></div>
      </div>
      <div className="insp-note">Clip fades and levels render into exports. Track EQ, dynamics, pan and master limiting are set in Fairlight.</div>
      <Button size="sm" variant="outline" icon={<AudioLines size={13} />} onClick={() => { useStore.getState().setWorkspace('fairlight'); }}>Open Mixer in Fairlight</Button>
    </>
  );
}

function QuickColor({ clip }: { clip: TimelineClip }) {
  const activeGradeNode = useStore(s => s.activeGradeNode);
  const node = clip.gradeNodes.find(n => n.id === activeGradeNode) || clip.gradeNodes.find(n => n.id === clip.activeGradeNodeId) || clip.gradeNodes[0];
  const grade = node.grade;
  const set = (patch: Partial<Grade>, key: string) => useStore.getState().updateClipGrade(clip.id, node.id, patch, `inspgrade:${clip.id}:${node.id}:${key}`);
  const effective = combineGradeNodes(clip.gradeNodes);
  return (
    <>
      <div className="insp-section">
        <div className="insp-section-title"><Palette size={12} />Color · {node.name}<span className="spacer" /><Badge tone={gradeIsNeutral(effective) ? 'default' : 'accent'}>{gradeShortLabel(effective)}</Badge></div>
        <FieldRow label="Look"><Select value={grade.lut || 'none'} onChange={v => { if (v === 'none') set({ lut: 'none' }, 'lut'); else useStore.getState().applyLutToActive(v); }} options={[{ value: 'none', label: 'None (manual grade)' }, ...LUT_LOOKS.map(l => ({ value: l.id, label: l.name }))]} /></FieldRow>
        <Slider label="Temperature" value={grade.temperature} min={-100} max={100} step={1} defaultValue={0} onChange={v => set({ temperature: v }, 'temp')} />
        <Slider label="Tint" value={grade.tint} min={-100} max={100} step={1} defaultValue={0} onChange={v => set({ tint: v }, 'tint')} />
        <Slider label="Exposure" value={grade.exposure} min={-3} max={3} step={0.05} digits={2} defaultValue={0} onChange={v => set({ exposure: v }, 'exp')} />
        <Slider label="Contrast" value={grade.contrast} min={-100} max={100} step={1} defaultValue={0} onChange={v => set({ contrast: v }, 'con')} />
        <Slider label="Saturation" value={grade.saturation} min={-100} max={100} step={1} defaultValue={0} onChange={v => set({ saturation: v }, 'sat')} />
        <Slider label="Highlights" value={grade.highlights} min={-100} max={100} step={1} defaultValue={0} onChange={v => set({ highlights: v }, 'hi')} />
        <Slider label="Shadows" value={grade.shadows} min={-100} max={100} step={1} defaultValue={0} onChange={v => set({ shadows: v }, 'sh')} />
        <div className="insp-btn-row">
          <Button size="sm" variant="outline" icon={<Palette size={13} />} onClick={() => { useStore.getState().selectClip(clip.id, { seek: true }); useStore.getState().setWorkspace('color'); }}>Open Color Page</Button>
          <Button size="sm" variant="ghost" icon={<RotateCcw size={12} />} onClick={() => useStore.getState().resetGradeNode(clip.id, node.id)}>Reset Node</Button>
        </div>
      </div>
      <div className="insp-note">Quick grade edits the active node. Use the Color workspace for wheels, curves, qualifiers, windows and node graphs.</div>
    </>
  );
}

export function Inspector({ className = '', defaultTab = 'video', showTabs = true }: { className?: string; defaultTab?: InspTab; showTabs?: boolean }) {
  const project = useStore(s => s.project); const selectedClipId = useStore(s => s.selectedClipId); const selectedClipIds = useStore(s => s.selectedClipIds); const playhead = useStore(s => s.playhead);
  const [tab, setTab] = useState<InspTab>(defaultTab);
  const [showGuides, setShowGuides] = useState(false);
  void setShowGuides;
  if (!project) return null;
  const clip = project.clips.find(c => c.id === selectedClipId) || project.clips.find(c => selectedClipIds.includes(c.id)) || null;
  const fps = project.settings.fps; const effective = clip ? combineGradeNodes(clip.gradeNodes) : null;

  if (!clip) {
    const active = project.clips.filter(c => playhead >= c.start && playhead < clipEnd(c));
    return (
      <div className={`inspector ${className}`}>
        <div className="insp-head"><SlidersHorizontal size={13} /><span>Inspector</span></div>
        <div className="insp-body">
          <div className="insp-empty">
            <Clapperboard size={24} />
            <strong>Nothing selected</strong>
            <p>Select a clip on the timeline to edit its transform, audio, title and colour. Select media to view its technical metadata.</p>
            <div className="insp-summary">
              <div><span>Project</span><b>{project.name}</b></div>
              <div><span>Timeline</span><b>{project.settings.fps} fps · {project.settings.width}×{project.settings.height}</b></div>
              <div><span>Clips</span><b>{project.clips.length}</b></div>
              <div><span>At playhead</span><b>{active.length ? active.map(c => c.name).join(', ').slice(0, 42) : 'No clips'}</b></div>
              <div><span>Markers</span><b>{project.markers.length}</b></div>
              <div><span>Captions</span><b>{project.captions.length}</b></div>
            </div>
          </div>
        </div>
      </div>
    );
  }
  const media = clip.mediaId ? project.media.find(m => m.id === clip.mediaId) : undefined;
  const kindLabel = clip.kind === 'video' ? 'Video Clip' : clip.kind === 'title' ? 'Title Generator' : 'Audio Clip';
  return (
    <div className={`inspector ${className}`}>
      <div className="insp-head"><SlidersHorizontal size={13} /><span>Inspector</span><span className="spacer" /><Badge tone={clip.kind === 'audio' ? 'green' : clip.kind === 'title' ? 'purple' : 'blue'}>{kindLabel}</Badge></div>
      <div className="insp-clip-title">
        <span className="insp-clip-dot" style={{ background: clip.kind === 'title' ? '#8b6ee8' : clip.color || '#3b82b8' }} />
        <div><strong title={clip.name}>{clip.name}</strong><span>{timecode(clip.start, fps)} – {timecode(clipEnd(clip), fps)} · {timecode(clip.duration, fps)}</span></div>
      </div>
      {showTabs && <Tabs size="sm" value={tab} onChange={v => setTab(v as InspTab)} tabs={[
        { id: 'video', label: 'Video', icon: <Film size={12} /> }, { id: 'audio', label: 'Audio', icon: <Volume2 size={12} /> }, { id: 'color', label: 'Color', icon: <Palette size={12} /> }, { id: 'info', label: 'Info', icon: <Info size={12} /> },
      ]} />}
      <div className="insp-body">
        {(showTabs ? tab === 'video' : defaultTab === 'video') && (
          <>
            {clip.kind === 'title' && <TitleEditor clip={clip} />}
            {clip.kind !== 'title' && <TransformEditor clip={clip} />}
            <TransitionEditor clip={clip} />
            <div className="insp-btn-row">
              {clip.kind !== 'title' && <Button size="sm" variant="outline" icon={<Workflow size={13} />} onClick={() => { useStore.getState().selectClip(clip.id, { seek: true }); useStore.getState().setWorkspace('fusion'); }}>Fusion</Button>}
              <Button size="sm" variant="outline" icon={<Palette size={13} />} onClick={() => { useStore.getState().selectClip(clip.id, { seek: true }); useStore.getState().setWorkspace('color'); }}>Color</Button>
            </div>
            <div className="insp-meta-line"><Badge tone={effective && !gradeIsNeutral(effective) ? 'accent' : 'default'}>{effective ? gradeShortLabel(effective) : 'Neutral'}</Badge>{clip.fusion?.nodes?.length ? <Badge tone="teal"><Sparkles size={10} />Fusion</Badge> : null}{clip.linkGroup ? <Badge tone="default"><Link2 size={10} />Linked</Badge> : null}</div>
          </>
        )}
        {(showTabs ? tab === 'audio' : defaultTab === 'audio') && <AudioEditor clip={clip} />}
        {(showTabs ? tab === 'color' : defaultTab === 'color') && <QuickColor clip={clip} />}
        {(showTabs ? tab === 'info' : defaultTab === 'info') && (
          <>
            <div className="insp-section">
              <div className="insp-section-title"><Info size={12} />Clip</div>
              <div className="insp-kv"><span>Track</span><b>{clip.trackId}</b><span>Start</span><b>{timecode(clip.start, fps)}</b><span>End</span><b>{timecode(clipEnd(clip), fps)}</b><span>Duration</span><b>{clip.duration} f · {(clip.duration / fps).toFixed(2)} s</b><span>Source In</span><b>{clip.kind === 'title' ? 'Generated' : timecode(clip.sourceIn, fps)}</b><span>Speed</span><b>{clip.speed}×</b></div>
            </div>
            {media && <div className="insp-section">
              <div className="insp-section-title"><Film size={12} />Media</div>
              <div className="insp-kv"><span>Name</span><b title={media.name}>{media.name}</b><span>File</span><b title={media.fileName}>{media.fileName}</b>{media.width > 0 && <><span>Format</span><b>{media.width}×{media.height} · {media.codec}</b></>}{media.fps > 0 && <><span>Rate</span><b>{media.fps} fps</b></>}{media.size && <><span>Size</span><b>{formatBytes(media.size)}</b></>}{media.camera && <><span>Camera</span><b>{media.camera}</b></>}{media.lens && <><span>Lens</span><b>{media.lens}</b></>}{media.iso && <><span>Exposure</span><b>ISO {media.iso} · {media.aperture || '—'} · {media.shutter || '—'}</b></>}{media.whiteBalance && <><span>Balance</span><b>{media.whiteBalance} · {media.colorSpace || 'Rec.709'}</b></>}</div>
              {media.description && <p className="insp-desc">{media.description}</p>}
            </div>}
            <div className="insp-section">
              <TextInput label="Clip notes" value={clip.notes || ''} multiline rows={3} onChange={v => useStore.getState().updateClip(clip.id, { notes: v }, `notes:${clip.id}`)} placeholder="Continuity, VFX or editorial note for this clip…" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function selectedGradeNode(clip: TimelineClip, activeGradeNode: string | null) {
  return clip.gradeNodes.find(n => n.id === activeGradeNode) || clip.gradeNodes.find(n => n.id === clip.activeGradeNodeId) || clip.gradeNodes[0];
}
