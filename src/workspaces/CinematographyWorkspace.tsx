import React, { useMemo, useState } from 'react';
import {
  Aperture, Camera, Check, ChevronRight, ClipboardList, Clapperboard, Compass, FileText, Film, Gauge, HardDrive, Info, Layers, Lightbulb, ListChecks, MapPin, Pencil, Plus, RefreshCw, StickyNote, Sun, Trash2, TriangleAlert, Video, X,
} from 'lucide-react';
import { useStore } from '../store';
import { Badge, Button, EmptyState, IconButton, Panel, SearchInput, Select, Splitter, TextInput, Toggle } from '../components/UI';
import { clamp, formatBytes, formatClock, uid } from '../lib/time';
import type { CameraReport, MediaItem, ProductionNote, Shot } from '../types';

type CinemaTab = 'shots' | 'notes' | 'reports' | 'tech';
const CINEMA_TABS: Array<{ id: CinemaTab; label: string; hint: string; icon: React.ReactNode }> = [
  { id: 'shots', label: 'Shot List', hint: 'Planned, ready, shot and wrapped coverage', icon: <Clapperboard size={15} /> },
  { id: 'notes', label: 'Production Notes', hint: 'Story, camera, lighting, sound, continuity and schedule', icon: <StickyNote size={15} /> },
  { id: 'reports', label: 'Camera Reports', hint: 'Daily reels, locations, operators and approval state', icon: <ClipboardList size={15} /> },
  { id: 'tech', label: 'Technical Metadata', hint: 'Camera, lens and file metadata for every clip', icon: <Gauge size={15} /> },
];
const SHOT_STATUSES: Shot['status'][] = ['Planned', 'Ready', 'Shot', 'Wrapped'];
const NOTE_CATEGORIES: ProductionNote['category'][] = ['Story', 'Camera', 'Lighting', 'Sound', 'Continuity', 'Schedule'];
const REPORT_STATUSES: CameraReport['status'][] = ['Draft', 'Submitted', 'Approved'];
const SHOT_MOVES = ['Static', 'Pan', 'Tilt', 'Dolly', 'Tracking', 'Crane', 'Drone', 'Handheld', 'Zoom'];
const CAT_COLORS: Record<ProductionNote['category'], 'accent' | 'blue' | 'yellow' | 'teal' | 'purple' | 'green'> = { Story: 'accent', Camera: 'blue', Lighting: 'yellow', Sound: 'teal', Continuity: 'purple', Schedule: 'green' };

function statusTone(status: Shot['status'] | CameraReport['status']): 'default' | 'accent' | 'green' | 'blue' | 'yellow' | 'purple' | 'teal' {
  if (status === 'Wrapped' || status === 'Approved') return 'green'; if (status === 'Shot' || status === 'Submitted') return 'blue'; if (status === 'Ready') return 'accent'; return 'default';
}

/* ---------- Shot List ---------- */
function ShotList({ project }: { project: NonNullable<ReturnType<typeof useStore.getState>['project']> }) {
  const shots = project.shotList; const [query, setQuery] = useState(''); const [filter, setFilter] = useState<'All' | Shot['status']>('All');
  const list = useMemo(() => shots.filter(s => (filter === 'All' || s.status === filter) && (!query.trim() || [s.scene, s.shot, s.description, s.lens, s.notes, s.movement].join(' ').toLowerCase().includes(query.trim().toLowerCase()))).sort((a, b) => `${a.scene}${a.shot}`.localeCompare(`${b.scene}${b.shot}`, undefined, { numeric: true })), [shots, filter, query]);
  const update = (shot: Shot, patch: Partial<Shot>) => useStore.getState().upsertShot({ ...shot, ...patch });
  const addShot = () => { const n = String(shots.length + 1).padStart(2, '0'); const shot: Shot = { id: uid('shot'), scene: n, shot: 'A', description: 'New shot — describe the frame', lens: 'Prime 35mm', focalLength: '35 mm', fps: `${project.settings.fps} fps`, movement: 'Static', status: 'Planned', notes: '' }; useStore.getState().upsertShot(shot); useStore.getState().toast('Shot added to the shot list.', 'success'); };
  const remove = (shot: Shot) => { useStore.getState().removeShot(shot.id); useStore.getState().toast('Shot removed from the list.', 'info'); };
  const counts = { total: shots.length, planned: shots.filter(s => s.status === 'Planned').length, ready: shots.filter(s => s.status === 'Ready').length, shot: shots.filter(s => s.status === 'Shot').length, wrapped: shots.filter(s => s.status === 'Wrapped').length };
  const mediaOptions = [{ value: '', label: 'Not linked' }, ...project.media.filter(m => m.kind === 'video').map(m => ({ value: m.id, label: m.name }))];
  return (
    <div className="cinema-shots">
      <div className="cinema-toolbar"><div className="cinema-filters"><SearchInput value={query} onChange={setQuery} placeholder="Search shots, lenses, notes…" /><div className="cinema-status-chips">{([['All', counts.total], ['Planned', counts.planned], ['Ready', counts.ready], ['Shot', counts.shot], ['Wrapped', counts.wrapped]] as Array<[string, number]>).map(([st, n]) => <button key={st} type="button" className={filter === st ? 'active' : ''} onClick={() => setFilter(st as typeof filter)}>{st}<em>{n}</em></button>)}</div></div><Button variant="primary" icon={<Plus size={13} />} onClick={addShot}>New Shot</Button></div>
      {list.length === 0 ? <EmptyState icon={<Clapperboard size={24} />} title={shots.length ? 'No shots match that filter' : 'No shots planned yet'} text={shots.length ? 'Clear the search or choose another status.' : 'Build a shot list with scene, shot, lens, movement, status and linked media. Shot lists are saved inside the project.'} action={shots.length ? <Button size="sm" onClick={() => { setQuery(''); setFilter('All'); }}>Show All Shots</Button> : <Button size="sm" variant="primary" icon={<Plus size={12} />} onClick={addShot}>Add First Shot</Button>} /> : (
        <div className="shot-list">
          {list.map(shot => {
            const linked = project.media.find(m => m.id === shot.mediaId);
            return (
              <div key={shot.id} className="shot-card">
                <div className="shot-card-head">
                  <div className="shot-id"><span className="shot-id-chip">{shot.scene}{shot.shot}</span>{linked ? <span className="shot-linked"><img src={linked.thumbUrl} alt="" /><em>{linked.name}</em></span> : <span className="shot-unlinked">No media linked</span>}</div>
                  <div className="shot-head-right"><Badge tone={statusTone(shot.status)}>{shot.status}</Badge>{SHOT_STATUSES[(SHOT_STATUSES.indexOf(shot.status) + 1) % SHOT_STATUSES.length] && <Button size="xs" variant="outline" onClick={() => update(shot, { status: SHOT_STATUSES[(SHOT_STATUSES.indexOf(shot.status) + 1) % SHOT_STATUSES.length] })}>Mark {SHOT_STATUSES[(SHOT_STATUSES.indexOf(shot.status) + 1) % SHOT_STATUSES.length]}</Button>}<button type="button" className="mini-icon danger" title="Delete shot" onClick={() => remove(shot)}><Trash2 size={12} /></button></div>
                </div>
                <div className="shot-grid">
                  <label><span>Scene</span><input className="plain-input sm" defaultValue={shot.scene} key={`${shot.id}-scene-${shot.scene}`} onBlur={e => { const v = e.target.value.trim().slice(0, 12); if (v && v !== shot.scene) update(shot, { scene: v }); }} /></label>
                  <label><span>Shot</span><input className="plain-input sm" defaultValue={shot.shot} key={`${shot.id}-shot-${shot.shot}`} onBlur={e => { const v = e.target.value.trim().slice(0, 8); if (v && v !== shot.shot) update(shot, { shot: v }); }} /></label>
                  <label><span>Status</span><Select value={shot.status} onChange={v => update(shot, { status: v as Shot['status'] })} options={SHOT_STATUSES.map(s => ({ value: s, label: s }))} /></label>
                  <label><span>Frame rate</span><input className="plain-input sm mono" defaultValue={shot.fps} key={`${shot.id}-fps-${shot.fps}`} onBlur={e => { if (e.target.value.trim() !== shot.fps) update(shot, { fps: e.target.value.trim() }); }} /></label>
                  <label className="span-2"><span>Description</span><input className="plain-input sm" defaultValue={shot.description} key={`${shot.id}-desc-${shot.description}`} onBlur={e => { if (e.target.value.trim() !== shot.description) update(shot, { description: e.target.value.trim() }); }} /></label>
                  <label className="span-2"><span>Lens set</span><input className="plain-input sm" defaultValue={shot.lens} key={`${shot.id}-lens-${shot.lens}`} placeholder="e.g. Cooke S4 35mm" onBlur={e => { if (e.target.value.trim() !== shot.lens) update(shot, { lens: e.target.value.trim() }); }} /></label>
                  <label><span>Focal length</span><input className="plain-input sm" defaultValue={shot.focalLength} key={`${shot.id}-focal-${shot.focalLength}`} onBlur={e => { if (e.target.value.trim() !== shot.focalLength) update(shot, { focalLength: e.target.value.trim() }); }} /></label>
                  <label><span>Movement</span><Select value={shot.movement} onChange={v => update(shot, { movement: v })} options={Array.from(new Set([...SHOT_MOVES, shot.movement])).map(m => ({ value: m, label: m }))} /></label>
                  <label className="span-2"><span>Linked media</span><Select value={shot.mediaId || ''} onChange={v => update(shot, { mediaId: v || undefined })} options={mediaOptions} /></label>
                  <label className="span-4"><span>Notes</span><input className="plain-input sm" defaultValue={shot.notes} key={`${shot.id}-notes-${shot.notes}`} placeholder="Blocking, lighting, continuity…" onBlur={e => { if (e.target.value.trim() !== shot.notes) update(shot, { notes: e.target.value.trim() }); }} /></label>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------- Production Notes ---------- */
function ProductionNotes({ project }: { project: NonNullable<ReturnType<typeof useStore.getState>['project']> }) {
  const notes = project.notes; const [cat, setCat] = useState<'All' | ProductionNote['category']>('All'); const [query, setQuery] = useState('');
  const list = useMemo(() => [...notes].filter(n => (cat === 'All' || n.category === cat) && (!query.trim() || [n.title, n.body, n.author].join(' ').toLowerCase().includes(query.trim().toLowerCase()))).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date)), [notes, cat, query]);
  const update = (note: ProductionNote, patch: Partial<ProductionNote>) => useStore.getState().upsertNote({ ...note, ...patch });
  const add = () => { const note: ProductionNote = { id: uid('note'), category: 'Story', title: 'New production note', body: '', author: '', date: new Date().toISOString().slice(0, 10), pinned: false }; useStore.getState().upsertNote(note); useStore.getState().toast('Production note added.', 'success'); };
  return (
    <div className="cinema-notes">
      <div className="cinema-toolbar"><div className="cinema-filters"><SearchInput value={query} onChange={setQuery} placeholder="Search notes…" /><div className="cinema-status-chips">{([['All', notes.length], ...NOTE_CATEGORIES.map(c => [c, notes.filter(n => n.category === c).length])] as Array<[string, number]>).map(([c, n]) => <button key={c} type="button" className={cat === c ? 'active' : ''} onClick={() => setCat(c as typeof cat)}>{c}<em>{n}</em></button>)}</div></div><Button variant="primary" icon={<Plus size={13} />} onClick={add}>New Note</Button></div>
      {list.length === 0 ? <EmptyState icon={<StickyNote size={24} />} title="No production notes" text="Capture story decisions, lighting plans, continuity observations and schedule notes here. Pin the most important note to keep it on top." action={<Button size="sm" variant="primary" icon={<Plus size={12} />} onClick={add}>Add Note</Button>} /> : (
        <div className="note-grid">
          {list.map(note => (
            <div key={note.id} className={`note-card ${note.pinned ? 'pinned' : ''}`}>
              <div className="note-card-head"><Badge tone={CAT_COLORS[note.category]}>{note.category}</Badge><div className="note-head-actions"><button type="button" className={`note-pin ${note.pinned ? 'on' : ''}`} title={note.pinned ? 'Unpin note' : 'Pin note to top'} onClick={() => update(note, { pinned: !note.pinned })}><Lightbulb size={12} />{note.pinned ? 'Pinned' : 'Pin'}</button><button type="button" className="mini-icon danger" title="Delete note" onClick={() => { useStore.getState().removeNote(note.id); useStore.getState().toast('Note deleted.', 'info'); }}><Trash2 size={12} /></button></div></div>
              <input className="note-title-input" defaultValue={note.title} key={`${note.id}-title-${note.title}`} onBlur={e => { const v = e.target.value.trim(); if (v && v !== note.title) update(note, { title: v }); }} />
              <textarea className="note-body-input" rows={4} defaultValue={note.body} key={`${note.id}-body-${note.body}`} placeholder="Write the note…" onBlur={e => { if (e.target.value.trim() !== note.body) update(note, { body: e.target.value.trim() }); }} />
              <div className="note-card-foot"><label>Category<Select value={note.category} onChange={v => update(note, { category: v as ProductionNote['category'] })} options={NOTE_CATEGORIES.map(c => ({ value: c, label: c }))} /></label><label>Author<input className="plain-input sm" defaultValue={note.author} key={`${note.id}-author-${note.author}`} placeholder="Name" onBlur={e => { if (e.target.value.trim() !== note.author) update(note, { author: e.target.value.trim() }); }} /></label><label>Date<input className="plain-input sm mono" type="date" defaultValue={note.date} key={`${note.id}-date-${note.date}`} onBlur={e => { if (e.target.value !== note.date) update(note, { date: e.target.value }); }} /></label></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Camera Reports ---------- */
function CameraReports({ project }: { project: NonNullable<ReturnType<typeof useStore.getState>['project']> }) {
  const reports = project.cameraReports; const [filter, setFilter] = useState<'All' | CameraReport['status']>('All');
  const list = useMemo(() => [...reports].filter(r => filter === 'All' || r.status === filter).sort((a, b) => b.date.localeCompare(a.date) || a.reel.localeCompare(b.reel, undefined, { numeric: true })), [reports, filter]);
  const update = (report: CameraReport, patch: Partial<CameraReport>) => useStore.getState().upsertCameraReport({ ...report, ...patch });
  const add = () => { const report: CameraReport = { id: uid('report'), reel: `A${String(reports.length + 1).padStart(3, '0')}`, date: new Date().toISOString().slice(0, 10), location: '', camera: '', operator: '', lensSet: '', clips: 0, status: 'Draft', notes: '' }; useStore.getState().upsertCameraReport(report); useStore.getState().toast('Camera report created.', 'success'); };
  const totalClips = reports.reduce((n, r) => n + (Number(r.clips) || 0), 0);
  return (
    <div className="cinema-reports">
      <div className="cinema-toolbar"><div className="cinema-filters"><div className="cinema-status-chips">{([['All', reports.length, 'reports'], ['Draft', reports.filter(r => r.status === 'Draft').length, 'draft'], ['Submitted', reports.filter(r => r.status === 'Submitted').length, 'submitted'], ['Approved', reports.filter(r => r.status === 'Approved').length, 'approved']] as Array<[string, number, string]>).map(([st, n, label]) => <button key={st} type="button" className={filter === st ? 'active' : ''} onClick={() => setFilter(st as typeof filter)}>{st}<em>{n} {label}</em></button>)}</div><span className="cinema-clip-total"><Film size={12} />{totalClips} camera clips logged</span></div><Button variant="primary" icon={<Plus size={13} />} onClick={add}>New Camera Report</Button></div>
      {list.length === 0 ? <EmptyState icon={<ClipboardList size={24} />} title="No camera reports" text="Create a camera report for each shooting day or reel. Track camera body, lens set, operator, location, clip count, status and notes." action={<Button size="sm" variant="primary" icon={<Plus size={12} />} onClick={add}>Create Report</Button>} /> : (
        <div className="report-list">
          {list.map(r => (
            <div key={r.id} className={`report-card st-${r.status.toLowerCase()}`}>
              <div className="report-card-head"><div className="report-reel"><span className="shot-id-chip">{r.reel}</span><strong>{r.location || 'Location not set'}</strong><em>{r.date}</em></div><div className="report-head-right"><Badge tone={statusTone(r.status)}>{r.status}</Badge>{r.status !== 'Approved' && <Button size="xs" variant="outline" onClick={() => update(r, { status: r.status === 'Draft' ? 'Submitted' : 'Approved' })}>{r.status === 'Draft' ? 'Submit Report' : 'Approve Report'}</Button>}<button type="button" className="mini-icon danger" title="Delete report" onClick={() => { useStore.getState().removeCameraReport(r.id); useStore.getState().toast('Camera report deleted.', 'info'); }}><Trash2 size={12} /></button></div></div>
              <div className="report-grid">
                <label><span>Reel</span><input className="plain-input sm mono" defaultValue={r.reel} key={`${r.id}-reel-${r.reel}`} onBlur={e => { const v = e.target.value.trim(); if (v && v !== r.reel) update(r, { reel: v }); }} /></label>
                <label><span>Date</span><input className="plain-input sm mono" type="date" defaultValue={r.date} key={`${r.id}-date-${r.date}`} onBlur={e => { if (e.target.value && e.target.value !== r.date) update(r, { date: e.target.value }); }} /></label>
                <label><span>Location</span><input className="plain-input sm" defaultValue={r.location} key={`${r.id}-loc-${r.location}`} placeholder="Set / city / stage" onBlur={e => { if (e.target.value.trim() !== r.location) update(r, { location: e.target.value.trim() }); }} /></label>
                <label><span>Camera</span><input className="plain-input sm" defaultValue={r.camera} key={`${r.id}-cam-${r.camera}`} placeholder="e.g. ARRI ALEXA 35" onBlur={e => { if (e.target.value.trim() !== r.camera) update(r, { camera: e.target.value.trim() }); }} /></label>
                <label><span>Operator</span><input className="plain-input sm" defaultValue={r.operator} key={`${r.id}-op-${r.operator}`} placeholder="Name" onBlur={e => { if (e.target.value.trim() !== r.operator) update(r, { operator: e.target.value.trim() }); }} /></label>
                <label><span>Lens set</span><input className="plain-input sm" defaultValue={r.lensSet} key={`${r.id}-lens-${r.lensSet}`} placeholder="Primes / zoom set" onBlur={e => { if (e.target.value.trim() !== r.lensSet) update(r, { lensSet: e.target.value.trim() }); }} /></label>
                <label><span>Clips logged</span><input className="plain-input sm mono" type="number" min={0} defaultValue={r.clips} key={`${r.id}-clips-${r.clips}`} onBlur={e => { const v = Math.max(0, Math.round(Number(e.target.value) || 0)); if (v !== r.clips) update(r, { clips: v }); }} /></label>
                <label><span>Status</span><Select value={r.status} onChange={v => update(r, { status: v as CameraReport['status'] })} options={REPORT_STATUSES.map(s => ({ value: s, label: s }))} /></label>
                <label className="span-2"><span>Report notes</span><textarea className="plain-input sm" rows={2} defaultValue={r.notes} key={`${r.id}-notes-${r.notes}`} placeholder="Coverage, technical issues, data wrangling, LUTs used…" onBlur={e => { if (e.target.value.trim() !== r.notes) update(r, { notes: e.target.value.trim() }); }} /></label>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Technical Metadata ---------- */
function TechMeta({ project }: { project: NonNullable<ReturnType<typeof useStore.getState>['project']> }) {
  const media = project.media; const [kind, setKind] = useState<'all' | MediaItem['kind']>('all'); const [query, setQuery] = useState(''); const [selId, setSelId] = useState<string>(project.media.find(m => m.kind === 'video')?.id || project.media[0]?.id || '');
  const list = useMemo(() => media.filter(m => (kind === 'all' || m.kind === kind) && (!query.trim() || [m.name, m.camera, m.lens, m.scene, m.reel, m.codec, ...m.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase()))), [media, kind, query]);
  const selected = media.find(m => m.id === selId) || list[0] || null;
  const patch = (m: MediaItem, key: string, value: unknown) => useStore.getState().mutate('Edit Technical Metadata', p => ({ ...p, media: p.media.map(x => x.id === m.id ? { ...x, [key]: value } : x) }), `media:${m.id}:${key}`);
  const textField = (m: MediaItem, key: keyof MediaItem, label: string, placeholder = '') => <label><span>{label}</span><input className="plain-input sm" key={`${m.id}-${String(key)}-${String(m[key] ?? '')}`} defaultValue={String(m[key] ?? '')} placeholder={placeholder} onBlur={e => { const v = e.target.value.trim(); if (v !== String(m[key] ?? '')) patch(m, String(key), v); }} /></label>;
  const cameras = Array.from(new Set(media.map(m => m.camera).filter(Boolean) as string[])); const lenses = Array.from(new Set(media.map(m => m.lens).filter(Boolean) as string[]));
  return (
    <div className="cinema-tech">
      <div className="cinema-tech-summary"><div><Camera size={14} /><span>Cameras</span><strong>{cameras.length ? cameras.join(' · ') : 'No camera metadata yet'}</strong></div><div><Aperture size={14} /><span>Lenses</span><strong>{lenses.length ? lenses.join(' · ') : 'No lens metadata yet'}</strong></div><div><HardDrive size={14} /><span>Media</span><strong>{media.length} clips · {formatBytes(media.reduce((s, m) => s + (m.size || 0), 0))}</strong></div></div>
      <div className="cinema-toolbar"><div className="cinema-filters"><SearchInput value={query} onChange={setQuery} placeholder="Search camera, lens, scene, reel, codec…" /><div className="cinema-status-chips">{([['all', 'All', media.length], ['video', 'Video', media.filter(m => m.kind === 'video').length], ['audio', 'Audio', media.filter(m => m.kind === 'audio').length], ['image', 'Stills', media.filter(m => m.kind === 'image').length]] as Array<[string, string, number]>).map(([k, label, n]) => <button key={k} type="button" className={kind === k ? 'active' : ''} onClick={() => setKind(k as typeof kind)}>{label}<em>{n}</em></button>)}</div></div></div>
      <div className="cinema-tech-split">
        <div className="tech-table-wrap">
          <table className="tech-table"><thead><tr><th>Clip</th><th>Type</th><th>Resolution</th><th>Rate</th><th>Codec</th><th>Camera / Lens</th><th>Size</th><th>Proxy</th></tr></thead><tbody>
            {list.map(m => <tr key={m.id} className={selected?.id === m.id ? 'selected' : ''} onClick={() => setSelId(m.id)}><td><div className="tech-name"><img src={m.thumbUrl} alt="" /><div><strong>{m.name}</strong><span>{m.scene ? `Scene ${m.scene}` : m.reel ? `Reel ${m.reel}` : m.originalName || m.fileName}</span></div></div></td><td><span className={`tech-kind kind-${m.kind}`}>{m.kind}</span></td><td className="mono-sm">{m.width > 0 ? `${m.width}×${m.height}` : '—'}</td><td className="mono-sm">{m.fps > 0 ? `${m.fps} fps` : '—'}</td><td className="mono-sm">{m.codec}</td><td className="tech-cam">{m.camera || '—'}{m.lens ? ` · ${m.lens}` : ''}</td><td className="mono-sm">{m.size ? formatBytes(m.size) : '—'}</td><td>{m.proxyUrl ? <Badge tone="green">Ready</Badge> : m.kind === 'video' ? <Badge tone="default">Source</Badge> : '—'}</td></tr>)}
          </tbody></table>
          {list.length === 0 && <EmptyState icon={<Gauge size={22} />} title="No media matches" text="Try a different media type or clear the search." />}
        </div>
        <div className="tech-editor">
          {!selected ? <EmptyState icon={<Camera size={22} />} title="Select a clip" text="Choose a clip to view and edit its camera, lens and technical metadata." /> : (
            <>
              <div className="tech-editor-head"><img src={selected.thumbUrl} alt="" /><div><strong>{selected.name}</strong><span>{selected.fileName}</span></div></div>
              <div className="tech-readonly">
                <div><span>Type</span><b>{selected.kind.toUpperCase()}</b></div><div><span>Duration</span><b>{selected.kind === 'image' ? 'Still' : formatClock(selected.duration)}</b></div>
                <div><span>Resolution</span><b>{selected.width > 0 ? `${selected.width} × ${selected.height}` : '—'}</b></div><div><span>Frame rate</span><b>{selected.fps > 0 ? `${selected.fps} fps` : '—'}</b></div>
                <div><span>Video codec</span><b>{selected.codec}</b></div><div><span>Bitrate</span><b>{selected.bitrate ? `${(selected.bitrate / 1_000_000).toFixed(1)} Mb/s` : '—'}</b></div>
                <div><span>Audio</span><b>{selected.audioCodec ? `${selected.audioCodec}${selected.sampleRate ? ` · ${(selected.sampleRate / 1000).toFixed(1)} kHz` : ''}${selected.channels ? ` · ${selected.channels === 1 ? 'Mono' : 'Stereo'}` : ''}` : '—'}</b></div><div><span>File size</span><b>{selected.size ? formatBytes(selected.size) : '—'}</b></div>
                <div><span>Proxy</span><b>{selected.proxyUrl ? '720p H.264 ready' : selected.kind === 'video' ? 'Not generated (source plays directly)' : '—'}</b></div><div><span>Added</span><b>{new Date(selected.addedAt).toLocaleDateString()}</b></div>
              </div>
              <div className="tech-edit-title"><Pencil size={12} />Camera, lens &amp; production metadata</div>
              <div className="tech-form">
                {textField(selected, 'camera', 'Camera body', 'e.g. ARRI ALEXA 35')}
                {textField(selected, 'lens', 'Lens', 'e.g. Signature Prime 35mm')}
                {textField(selected, 'focalLength', 'Focal length', 'e.g. 35 mm')}
                {textField(selected, 'aperture', 'Aperture', 'e.g. T2.0')}
                <label><span>ISO</span><input className="plain-input sm mono" type="number" min={0} step={50} key={`${selected.id}-iso-${selected.iso}`} defaultValue={selected.iso ?? ''} placeholder="800" onBlur={e => { const v = e.target.value.trim(); const n = v ? Math.max(0, Number(v)) : undefined; if (n !== selected.iso) useStore.getState().mutate('Edit Technical Metadata', p => ({ ...p, media: p.media.map(x => x.id === selected.id ? { ...x, iso: n } : x) }), `media:${selected.id}:iso`); }} /></label>
                {textField(selected, 'shutter', 'Shutter', 'e.g. 1/48')}
                {textField(selected, 'whiteBalance', 'White balance', 'e.g. 5600 K')}
                {textField(selected, 'colorSpace', 'Color space / gamma', 'e.g. LogC4 / Rec.2020')}
                {textField(selected, 'scene', 'Scene', 'e.g. 12A')}
                {textField(selected, 'take', 'Take', 'e.g. 3')}
                {textField(selected, 'reel', 'Reel', 'e.g. A004')}
                {textField(selected, 'description', 'Description', 'Shot notes visible in Media Pool')}
              </div>
              <div className="tech-tags"><span className="section-label">Tags</span><div>{selected.tags.length ? selected.tags.map(t => <span key={t}>#{t}</span>) : <em>No tags yet. Use Smart Organize in AI Studio to auto-tag.</em>}</div></div>
              <div className="tech-editor-note"><Info size={12} /><span>Metadata is stored in the project document and appears in the Media Pool, AI footage search and exports planning. Browsers cannot read container-level camera metadata from every codec, so edit values here when probe data is missing.</span></div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function CinematographyWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const [tab, setTab] = useState<CinemaTab>('shots');
  if (!project) return null;
  const shots = project.shotList; const media = project.media;
  const cameras = Array.from(new Set(media.map(m => m.camera).filter(Boolean) as string[])); const lenses = Array.from(new Set(media.map(m => m.lens).filter(Boolean) as string[]));
  const current = CINEMA_TABS.find(t => t.id === tab) || CINEMA_TABS[0];
  const wrapped = shots.filter(s => s.status === 'Wrapped').length;
  return (
    <div className="workspace ws-cinema">
      <div className="cinema-side" style={{ width: layout.cinemaLeft }}>
        <div className="cinema-side-head"><div className="cinema-side-mark"><Aperture size={17} /></div><div><strong>Cinematography</strong><span>Production planning &amp; metadata</span></div></div>
        <nav className="cinema-nav">{CINEMA_TABS.map(t => { const count = t.id === 'shots' ? shots.length : t.id === 'notes' ? project.notes.length : t.id === 'reports' ? project.cameraReports.length : media.length; return <button key={t.id} type="button" className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}><span className="cinema-nav-icon">{t.icon}</span><span className="cinema-nav-text"><strong>{t.label}</strong><em>{t.hint}</em></span><em className="cinema-nav-count">{count}</em></button>; })}</nav>
        <div className="cinema-side-section"><div className="section-label"><Gauge size={12} />Production Status</div><div className="cinema-progress-card"><div className="cinema-progress-row"><span>Shots completed</span><b>{wrapped} / {shots.length}</b></div><div className="cinema-progress-track"><i style={{ width: `${shots.length ? (wrapped / shots.length) * 100 : 0}%` }} /></div><div className="cinema-progress-sub"><span>{shots.filter(s => s.status === 'Shot').length} shot · {shots.filter(s => s.status === 'Ready').length} ready · {shots.filter(s => s.status === 'Planned').length} planned</span></div></div></div>
        <div className="cinema-side-section"><div className="section-label"><Camera size={12} />Camera &amp; Lens</div><div className="cinema-kv"><span>Camera bodies</span><b>{cameras.length ? cameras.length : '—'}</b></div>{cameras.slice(0, 3).map(c => <div key={c} className="cinema-kv-tag"><Camera size={11} /><span>{c}</span></div>)}{cameras.length === 0 && <div className="cinema-side-empty">No camera metadata on media yet. Add it in Technical Metadata.</div>}<div className="cinema-kv"><span>Lens sets</span><b>{lenses.length ? lenses.length : '—'}</b></div>{lenses.slice(0, 3).map(c => <div key={c} className="cinema-kv-tag"><Aperture size={11} /><span>{c}</span></div>)}{lenses.length === 0 && <div className="cinema-side-empty">No lens metadata yet.</div>}</div>
        <div className="cinema-side-foot"><Film size={12} /><span>Project: {project.name}</span></div>
      </div>
      <Splitter direction="vertical" onDrag={dx => setLayout({ cinemaLeft: clamp(layout.cinemaLeft + dx, 230, 420) })} />
      <div className="cinema-main">
        <div className="cinema-main-head"><span className="cinema-main-icon">{current.icon}</span><div><strong>{current.label}</strong><span>{current.hint}</span></div></div>
        <div className="cinema-main-body">
          {tab === 'shots' && <ShotList project={project} />}
          {tab === 'notes' && <ProductionNotes project={project} />}
          {tab === 'reports' && <CameraReports project={project} />}
          {tab === 'tech' && <TechMeta project={project} />}
        </div>
      </div>
    </div>
  );
}
