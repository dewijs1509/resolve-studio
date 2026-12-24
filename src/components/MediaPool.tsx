import React, { useMemo, useRef, useState } from 'react';
import {
  AudioLines, Clock, Film, FolderPlus, Grid2X2, Image as ImageIcon, List, Music2, Plus, Search, SlidersHorizontal, Sparkles, Star, Upload, X, Layers, Wand2, ArrowRightLeft, Type, ChevronDown, Info,
} from 'lucide-react';
import { useStore } from '../store';
import type { MediaItem, TitleStyle } from '../types';
import { openFilePicker, importFiles } from '../lib/importer';
import { formatClock, formatBytes, timecode } from '../lib/time';
import { Button, EmptyState, IconButton, SearchInput, Segmented, Select, Tabs } from './UI';
import { LUT_LOOKS, createGradeNode, defaultTransform, titleStylePreset } from '../lib/defaults';
import { uid } from '../lib/time';

const BIN_COLORS = ['#3b82b8', '#3a9d7a', '#c49b4a', '#8b6ee8', '#b8694e', '#ef6fb2'];

function kindIcon(kind: MediaItem['kind'], size = 12) {
  if (kind === 'audio') return <Music2 size={size} />; if (kind === 'image') return <ImageIcon size={size} />; return <Film size={size} />;
}

function mediaDuration(m: MediaItem): string { return m.kind === 'image' ? 'Still' : formatClock(m.duration); }

function EffectsPanel() {
  const store = useStore();
  const [open, setOpen] = useState<Record<string, boolean>>({ titles: true, transitions: true, looks: true, generators: true });
  const titlePresets: Array<{ id: TitleStyle['styleId']; name: string; hint: string; sample: string; sub: string }> = [
    { id: 'cinematic', name: 'Cinematic Main Title', hint: 'Centred, letter-spaced, with bottom scrim', sample: 'FIRST LIGHT', sub: 'A SHORT FILM BY YOUR NAME' },
    { id: 'lowerThird', name: 'Lower Third', hint: 'Left aligned identifier with accent bar', sample: 'MERIDIAN STREET', sub: '02:14 AM · RAIN' },
    { id: 'editorial', name: 'Editorial Statement', hint: 'Large left-aligned statement over a side scrim', sample: 'EVERY FRAME\nTELLS A TRUTH', sub: 'MYLAN RESOLVE STUDIO' },
    { id: 'chapter', name: 'Chapter Card', hint: 'Compact chapter heading', sample: 'CHAPTER TWO', sub: 'THE CITY AT NIGHT' },
    { id: 'minimal', name: 'Minimal Caption', hint: 'Small, quiet centre-bottom caption', sample: 'somewhere between', sub: '' },
  ];
  const transitions: Array<{ id: NonNullable<import('../types').ClipTransition['type']>; hint: string }> = [
    { id: 'Cross Dissolve', hint: 'Alpha dissolve at the clip edge' }, { id: 'Dip to Black', hint: 'Fade through black' }, { id: 'Dip to White', hint: 'Fade through white' },
    { id: 'Film Dissolve', hint: 'Longer textured dissolve' }, { id: 'Wipe', hint: 'Directional edge fade' }, { id: 'Iris', hint: 'Circular reveal' },
  ];
  return (
    <div className="effects-panel">
      <div className="fx-intro">
        <Sparkles size={14} /><div><strong>Toolbox</strong><span>Click a title or transition to apply it at the playhead or to the selected clip.</span></div>
      </div>
      <div className="fx-section">
        <button type="button" className="fx-section-head" onClick={() => setOpen(o => ({ ...o, titles: !o.titles }))}><span><Type size={12} />Titles</span><ChevronDown size={12} className={open.titles ? '' : 'closed'} /></button>
        {open.titles && <div className="fx-list">
          {titlePresets.map(tp => (
            <button key={tp.id} type="button" className="fx-item title" onClick={() => store.addTitle({ text: tp.sample, subtext: tp.sub, styleId: tp.id, atFrame: store.playhead })} title={`Add “${tp.name}” at the playhead`}>
              <span className={`fx-title-swatch style-${tp.id}`}><b>{tp.id === 'editorial' ? 'EVERY FRAME' : tp.sample.split('\n')[0].slice(0, 16)}</b><i /></span>
              <span className="fx-item-text"><strong>{tp.name}</strong><em>{tp.hint}</em></span>
              <Plus size={13} className="fx-add" />
            </button>
          ))}
        </div>}
      </div>
      <div className="fx-section">
        <button type="button" className="fx-section-head" onClick={() => setOpen(o => ({ ...o, transitions: !o.transitions }))}><span><ArrowRightLeft size={12} />Video Transitions</span><ChevronDown size={12} className={open.transitions ? '' : 'closed'} /></button>
        {open.transitions && <div className="fx-grid">
          {transitions.map(tr => (
            <button key={tr.id} type="button" className="fx-tile" title={tr.hint} onClick={() => store.addTransitionToSelected(tr.id, 'in', tr.id === 'Film Dissolve' ? 16 : 10)}>
              <span className="fx-transition-swatch"><i /></span><strong>{tr.id}</strong>
            </button>
          ))}
        </div>}
        <div className="fx-hint">Transitions are applied at the start of the selected clip. Choose the Out placement in the Inspector.</div>
      </div>
      <div className="fx-section">
        <button type="button" className="fx-section-head" onClick={() => setOpen(o => ({ ...o, looks: !o.looks }))}><span><Wand2 size={12} />Color Looks</span><ChevronDown size={12} className={open.looks ? '' : 'closed'} /></button>
        {open.looks && <div className="fx-grid looks">
          {LUT_LOOKS.slice(0, 6).map(l => (
            <button key={l.id} type="button" className="fx-tile look" title={l.description} onClick={() => store.applyLutToActive(l.id)}>
              <span className="fx-look-swatch">{l.swatch.map((c, i) => <i key={i} style={{ background: c }} />)}</span><strong>{l.name.split(' · ')[0]}</strong>
            </button>
          ))}
        </div>}
        <div className="fx-hint">Applies the look to the active Color node on the selected clip. Fine-tune it on the Color page.</div>
      </div>
      <div className="fx-section">
        <button type="button" className="fx-section-head" onClick={() => setOpen(o => ({ ...o, generators: !o.generators }))}><span><Layers size={12} />Generators</span><ChevronDown size={12} className={open.generators ? '' : 'closed'} /></button>
        {open.generators && <div className="fx-empty"><Info size={13} /><span>Solid color mattes, gradients and Fusion-generated elements are created in the Fusion workspace. Open Fusion with a clip selected.</span><Button size="xs" onClick={() => store.setWorkspace('fusion')}>Open Fusion</Button></div>}
      </div>
    </div>
  );
}

export function MediaPool({ compact = false, showEffectsTab = true, className = '', onNavigateAway, showBinBar = true }: { compact?: boolean; showEffectsTab?: boolean; className?: string; onNavigateAway?: () => void; showBinBar?: boolean }) {
  const project = useStore(s => s.project);
  const selectedMediaId = useStore(s => s.selectedMediaId); const selectedMediaIds = useStore(s => s.selectedMediaIds);
  const activeBin = useStore(s => s.activeBin); const mediaView = useStore(s => s.mediaView); const mediaSearch = useStore(s => s.mediaSearch); const mediaSort = useStore(s => s.mediaSort);
  const [tab, setTab] = useState<'pool' | 'effects'>('pool');
  const [dragOver, setDragOver] = useState(false); const [showMeta, setShowMeta] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const media = project?.media || []; const bins = project?.bins || [];
  const usedIds = useMemo(() => new Set((project?.clips || []).map(c => c.mediaId).filter(Boolean) as string[]), [project?.clips]);
  const counts = useMemo(() => {
    const byBin: Record<string, number> = {}; for (const m of media) { const k = m.folderId || 'none'; byBin[k] = (byBin[k] || 0) + 1; }
    return { all: media.length, video: media.filter(m => m.kind === 'video').length, audio: media.filter(m => m.kind === 'audio').length, image: media.filter(m => m.kind === 'image').length, unused: media.filter(m => !usedIds.has(m.id)).length, byBin };
  }, [media, usedIds]);

  const filtered = useMemo(() => {
    let list = media.filter(m => {
      if (activeBin === 'video') return m.kind === 'video';
      if (activeBin === 'audio') return m.kind === 'audio';
      if (activeBin === 'image') return m.kind === 'image';
      if (activeBin === 'unused') return !usedIds.has(m.id);
      if (activeBin !== 'all' && bins.some(b => b.id === activeBin)) return m.folderId === activeBin;
      return true;
    });
    const q = mediaSearch.trim().toLowerCase();
    if (q) list = list.filter(m => [m.name, m.description || '', ...(m.tags || []), m.camera || '', m.lens || '', m.scene || '', m.reel || ''].join(' ').toLowerCase().includes(q));
    list = [...list].sort((a, b) => mediaSort === 'date' ? (b.addedAt || '').localeCompare(a.addedAt || '') : mediaSort === 'duration' ? b.duration - a.duration : a.name.localeCompare(b.name));
    return list;
  }, [media, activeBin, bins, mediaSearch, mediaSort, usedIds]);

  if (!project) return null;

  const selectBin = (bin: string) => { useStore.getState().setActiveBin(bin); };
  const newBin = () => {
    const name = window.prompt('New bin name', `Bin ${bins.length + 1}`); if (!name || !name.trim()) return;
    const id = uid('bin'); const color = BIN_COLORS[bins.length % BIN_COLORS.length];
    useStore.getState().mutate('New Bin', p => ({ ...p, bins: [...p.bins, { id, name: name.trim(), color, parentId: null }] })); selectBin(id);
    useStore.getState().toast(`Bin “${name.trim()}” created.`, 'success');
  };
  const onFiles = async (files: FileList | File[]) => { await importFiles(files); if (onNavigateAway) onNavigateAway(); };
  const addToTimeline = (m: MediaItem) => { useStore.getState().addMediaToTimeline(m.id, { mode: 'overwrite', atFrame: useStore.getState().playhead }); if (onNavigateAway) onNavigateAway(); };
  const toggleFav = (e: React.MouseEvent, m: MediaItem) => { e.stopPropagation(); useStore.getState().mutate('Toggle Favorite', p => ({ ...p, media: p.media.map(x => x.id === m.id ? { ...x, favorite: !x.favorite } : x) })); };
  const offlineMediaIds = useStore(s => s.offlineMediaIds); const isOffline = (m: MediaItem) => offlineMediaIds.includes(m.id);
  const selectedMedia = media.find(m => m.id === selectedMediaId);

  return (
    <div className={`media-pool ${compact ? 'compact' : ''} ${className}`}>
      <div className="mp-top">
        {showEffectsTab ? <Tabs size="sm" value={tab} onChange={v => setTab(v as 'pool' | 'effects')} tabs={[{ id: 'pool', label: 'Media Pool', icon: <Film size={12} /> }, { id: 'effects', label: 'Effects', icon: <Sparkles size={12} /> }]} /> : <div className="mp-heading"><Film size={13} /><span>Media Pool</span></div>}
        <div className="mp-top-actions">
          {tab === 'pool' && <>
            <IconButton title="Import media files" onClick={() => fileRef.current?.click()} size="sm"><Upload size={13} /></IconButton>
            <IconButton title="Create new bin" onClick={newBin} size="sm"><FolderPlus size={13} /></IconButton>
          </>}
        </div>
      </div>
      {tab === 'effects' ? <div className="mp-scroll"><EffectsPanel /></div> : (
        <>
          {showBinBar && (
            <div className="mp-binbar">
              <button type="button" className={`bin-chip ${activeBin === 'all' ? 'active' : ''}`} onClick={() => selectBin('all')}>All <em>{counts.all}</em></button>
              {bins.map(b => (
                <button key={b.id} type="button" className={`bin-chip ${activeBin === b.id ? 'active' : ''}`} onClick={() => selectBin(b.id)} title={`${counts.byBin[b.id] || 0} items`}>
                  <i style={{ background: b.color }} />{b.name} <em>{counts.byBin[b.id] || 0}</em>
                </button>
              ))}
            </div>
          )}
          <div className="mp-smartrow">
            {([['video', 'Video', counts.video], ['audio', 'Audio', counts.audio], ['image', 'Stills', counts.image], ['unused', 'Unused', counts.unused]] as Array<[string, string, number]>).map(([id, label, n]) => (
              <button key={id} type="button" className={`smart-chip ${activeBin === id ? 'active' : ''}`} onClick={() => selectBin(id)}>{id === 'video' ? <Film size={11} /> : id === 'audio' ? <Music2 size={11} /> : id === 'image' ? <ImageIcon size={11} /> : <Clock size={11} />}{label}<em>{n}</em></button>
            ))}
          </div>
          <div className="mp-tools">
            <SearchInput value={mediaSearch} onChange={v => useStore.getState().setMediaSearch(v)} placeholder="Search clips, tags, camera…" />
            <div className="mp-tools-row">
              <Select value={mediaSort} onChange={v => useStore.getState().setMediaSort(v as typeof mediaSort)} options={[{ value: 'name', label: 'Sort: Name' }, { value: 'date', label: 'Sort: Newest' }, { value: 'duration', label: 'Sort: Duration' }]} />
              <Segmented size="sm" value={mediaView} onChange={v => useStore.getState().setMediaView(v)} options={[{ value: 'grid', icon: <Grid2X2 size={13} />, title: 'Thumbnail view' }, { value: 'list', icon: <List size={13} />, title: 'List view' }, { value: 'metadata', icon: <SlidersHorizontal size={13} />, title: 'Metadata view' }]} />
            </div>
          </div>
          <div className={`mp-scroll ${dragOver ? 'drag-over' : ''}`}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files?.length) void onFiles(e.dataTransfer.files); }}>
            {dragOver && <div className="mp-drop"><Upload size={22} /><span>Drop files to import</span></div>}
            {filtered.length === 0 ? (
              <EmptyState icon={<Film size={22} />} title={media.length === 0 ? 'The bin is empty' : 'No clips match'} text={media.length === 0 ? 'Import video, audio or stills. Files stay local to this studio and get browser proxies automatically.' : 'Try another bin, or clear the search.'}
                action={media.length === 0 ? <Button variant="primary" size="sm" icon={<Upload size={13} />} onClick={() => fileRef.current?.click()}>Import Media</Button> : <Button size="sm" onClick={() => useStore.getState().setMediaSearch('')}>Clear Search</Button>} />
            ) : mediaView === 'grid' ? (
              <div className="mp-grid">
                {filtered.map(m => (
                  <div key={m.id} className={`mp-card ${isOffline(m) ? 'offline' : ''} ${selectedMediaIds.includes(m.id) || selectedMediaId === m.id ? 'selected' : ''}`} onClick={e => useStore.getState().selectMedia(m.id, { additive: e.metaKey || e.ctrlKey || e.shiftKey })} onDoubleClick={() => addToTimeline(m)} title={`${m.name}\nClick to view in Source · Double-click to add to timeline${isOffline(m) ? ' · OFFLINE: relink it in the Media workspace' : ''}`}>
                    <div className="mp-thumbwrap">
                      <img src={m.thumbUrl} alt="" draggable={false} loading="lazy" />
                      {isOffline(m) && <span className="mp-offline">OFFLINE</span>}
                      <span className={`mp-kind kind-${m.kind}`}>{kindIcon(m.kind, 10)}</span>
                      <span className="mp-dur">{mediaDuration(m)}</span>
                      {m.proxyUrl && <span className="mp-proxy" title="Proxy ready">PX</span>}
                      <button type="button" className="mp-fav" title={m.favorite ? 'Remove from favourites' : 'Add to favourites'} onClick={e => toggleFav(e, m)}><Star size={11} fill={m.favorite ? '#f2b84b' : 'none'} color={m.favorite ? '#f2b84b' : '#cfd5dd'} /></button>
                      <button type="button" className="mp-add" title="Add to timeline at playhead" onClick={e => { e.stopPropagation(); addToTimeline(m); }}><Plus size={13} /></button>
                    </div>
                    <div className="mp-name">{m.name}</div>
                    <div className="mp-sub">{m.kind === 'audio' ? `${m.codec} · ${m.channels === 1 ? 'Mono' : 'Stereo'}` : `${m.width}×${m.height}${m.fps ? ` · ${Math.round(m.fps)}p` : ''}`}</div>
                  </div>
                ))}
              </div>
            ) : mediaView === 'list' ? (
              <div className="mp-list">
                {filtered.map(m => (
                  <div key={m.id} className={`mp-row ${isOffline(m) ? 'offline' : ''} ${selectedMediaIds.includes(m.id) || selectedMediaId === m.id ? 'selected' : ''}`} onClick={e => useStore.getState().selectMedia(m.id, { additive: e.metaKey || e.ctrlKey || e.shiftKey })} onDoubleClick={() => addToTimeline(m)}>
                    <img src={m.thumbUrl} alt="" /><div className="mp-row-main"><strong>{m.name}{isOffline(m) && <span className="mp-offline-tag">OFFLINE</span>}</strong><span>{m.kind.toUpperCase()} · {m.codec}{m.width ? ` · ${m.width}×${m.height}` : ''}</span></div>
                    <div className="mp-row-dur">{mediaDuration(m)}</div>
                    <button type="button" className="mp-row-add" title="Add to timeline" onClick={e => { e.stopPropagation(); addToTimeline(m); }}><Plus size={13} /></button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mp-meta-cards">
                {filtered.map(m => (
                  <div key={m.id} className={`mp-meta-card ${selectedMediaId === m.id ? 'selected' : ''}`} onClick={() => useStore.getState().selectMedia(m.id)} onDoubleClick={() => addToTimeline(m)}>
                    <div className="mp-meta-head"><img src={m.thumbUrl} alt="" /><div><strong>{m.name}</strong><span>{m.kind.toUpperCase()} · {mediaDuration(m)} · {m.codec}</span></div></div>
                    {m.description && <p>{m.description}</p>}
                    <div className="mp-meta-grid">
                      {m.width > 0 && <span><b>Size</b>{m.width}×{m.height}</span>}{m.fps > 0 && <span><b>Rate</b>{m.fps} fps</span>}
                      {m.camera && <span><b>Camera</b>{m.camera}</span>}{m.lens && <span><b>Lens</b>{m.lens}</span>}
                      {m.iso && <span><b>ISO</b>{m.iso}</span>}{m.aperture && <span><b>Aperture</b>{m.aperture}</span>}
                      {m.size && <span><b>File</b>{formatBytes(m.size)}</span>}{m.sampleRate && <span><b>Audio</b>{m.sampleRate / 1000} kHz · {m.channels === 1 ? 'Mono' : 'Stereo'}</span>}
                    </div>
                    {(m.tags || []).length > 0 && <div className="mp-tags">{m.tags.map(t => <span key={t}>#{t}</span>)}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
          {!compact && <div className="mp-footer">
            <span>{filtered.length} of {media.length} clips</span>
            <button type="button" onClick={() => setShowMeta(v => !v)} title="Selected clip details"><Info size={12} />{selectedMedia ? selectedMedia.kind.toUpperCase() : 'Details'}</button>
          </div>}
          {showMeta && selectedMedia && (
            <div className="mp-metapop">
              <div className="mp-metapop-head"><strong>{selectedMedia.name}</strong><button type="button" onClick={() => setShowMeta(false)}><X size={12} /></button></div>
              <dl><dt>File</dt><dd>{selectedMedia.fileName}</dd><dt>Duration</dt><dd>{selectedMedia.kind === 'image' ? 'Still' : `${selectedMedia.duration.toFixed(3)} s`}</dd><dt>Codec</dt><dd>{selectedMedia.codec}</dd>{selectedMedia.width > 0 && <><dt>Resolution</dt><dd>{selectedMedia.width} × {selectedMedia.height}</dd></>}{selectedMedia.fps > 0 && <><dt>Frame rate</dt><dd>{selectedMedia.fps} fps</dd></>}<dt>Status</dt><dd>{isOffline(selectedMedia) ? 'OFFLINE — relink in the Media workspace' : 'Online'}</dd><dt>Proxy</dt><dd>{selectedMedia.proxyUrl ? 'Ready · ' + selectedMedia.proxyUrl.split('/').pop() : 'Source is browser-ready'}</dd>{selectedMedia.size && <><dt>Size</dt><dd>{formatBytes(selectedMedia.size)}</dd></>}</dl>
            </div>
          )}
        </>
      )}
      <input ref={fileRef} type="file" hidden multiple accept="video/*,audio/*,image/*,.mov,.mp4,.mkv,.mxf,.m4a,.wav,.mp3,.aiff,.flac,.png,.jpg,.jpeg,.webp,.tif,.tiff" onChange={e => { if (e.target.files?.length) void onFiles(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

export function openImportDialog() { openFilePicker({ onFiles: files => { void importFiles(files); } }); }
