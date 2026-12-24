import React, { useMemo, useRef, useState } from 'react';
import { Database, Film, Folder, FolderOpen, FolderPlus, HardDrive, Image as ImageIcon, Link2, Music2, Pencil, Plus, Trash2, Clock, Layers, RefreshCw, TriangleAlert } from 'lucide-react';
import { useStore } from '../store';
import { MediaPool } from '../components/MediaPool';
import { Inspector } from '../components/Inspector';
import { SourceMonitor } from '../components/Viewer';
import { Button, EmptyState, IconButton, Panel, Splitter } from '../components/UI';
import { clamp, formatBytes, uid } from '../lib/time';

const BIN_COLORS = ['#3b82b8', '#3a9d7a', '#c49b4a', '#8b6ee8', '#b8694e', '#ef6fb2'];

export function MediaWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const activeBin = useStore(s => s.activeBin);
  const [search, setSearch] = useState('');
  const offlineMediaIds = useStore(s => s.offlineMediaIds);
  const [relinkTarget, setRelinkTarget] = useState<string | null>(null); const [relinking, setRelinking] = useState(false); const relinkRef = useRef<HTMLInputElement>(null);
  if (!project) return null;
  const offline = project.media.filter(m => offlineMediaIds.includes(m.id));
  const pickRelink = (id: string) => { setRelinkTarget(id); if (relinkRef.current) { relinkRef.current.value = ''; relinkRef.current.click(); } };
  const doRelink = async (file: File | undefined) => { if (!file || !relinkTarget) return; setRelinking(true); try { await useStore.getState().relinkMediaFile(relinkTarget, file); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setRelinking(false); setRelinkTarget(null); } };
  const media = project.media; const bins = project.bins; const used = new Set(project.clips.map(c => c.mediaId).filter(Boolean));
  const counts: Record<string, number> = { all: media.length, video: media.filter(m => m.kind === 'video').length, audio: media.filter(m => m.kind === 'audio').length, image: media.filter(m => m.kind === 'image').length, unused: media.filter(m => !used.has(m.id)).length };
  for (const b of bins) counts[b.id] = media.filter(m => m.folderId === b.id).length;
  const totalSize = media.reduce((s, m) => s + (m.size || 0), 0); const proxyCount = media.filter(m => m.proxyUrl).length;
  const visibleBins = useMemo(() => bins.filter(b => !search.trim() || b.name.toLowerCase().includes(search.trim().toLowerCase())), [bins, search]);

  const selectBin = (id: string) => useStore.getState().setActiveBin(id);
  const newBin = () => { const name = window.prompt('New bin name', `Bin ${bins.length + 1}`); if (!name || !name.trim()) return; const id = uid('bin'); const color = BIN_COLORS[bins.length % BIN_COLORS.length]; useStore.getState().mutate('New Bin', p => ({ ...p, bins: [...p.bins, { id, name: name.trim(), color, parentId: null }] })); selectBin(id); useStore.getState().toast(`Bin “${name.trim()}” created.`, 'success'); };
  const renameBin = (id: string, old: string) => { const name = window.prompt('Rename bin', old); if (!name || !name.trim() || name.trim() === old) return; useStore.getState().mutate('Rename Bin', p => ({ ...p, bins: p.bins.map(b => b.id === id ? { ...b, name: name.trim() } : b) })); };
  const deleteBin = (id: string, name: string) => { const n = bins.find(b => b.id === id); if (!n) return; useStore.getState().mutate('Delete Bin', p => ({ ...p, bins: p.bins.filter(b => b.id !== id), media: p.media.map(m => m.folderId === id ? { ...m, folderId: null } : m) })); if (activeBin === id) selectBin('all'); useStore.getState().toast(`Bin “${name}” removed. Its clips were kept in All Media.`, 'info'); };

  const storage: Array<{ id: string; label: string; hint: string; icon: React.ReactNode; count: number }> = [
    { id: 'all', label: 'Project Media', hint: 'data/media · local studio storage', icon: <HardDrive size={14} />, count: counts.all },
    { id: 'video', label: 'Video Clips', hint: 'Smart bin · moving image', icon: <Film size={14} />, count: counts.video },
    { id: 'audio', label: 'Audio Clips', hint: 'Smart bin · sound sources', icon: <Music2 size={14} />, count: counts.audio },
    { id: 'image', label: 'Stills & Artwork', hint: 'Smart bin · images', icon: <ImageIcon size={14} />, count: counts.image },
    { id: 'unused', label: 'Unused Media', hint: 'Smart bin · not on timeline', icon: <Clock size={14} />, count: counts.unused },
  ];

  return (
    <div className="workspace ws-media">
      <div className="ws-media-top" style={{ height: `${Math.round(layout.viewerSplit * 100)}%` }}>
        <div className="ws-media-left" style={{ width: layout.mediaWidth }}>
          <Panel title="Media Storage" icon={<Database size={13} />} className="storage-panel">
            <div className="storage-volume">
              <div className="storage-volume-head"><span className="storage-dot" /><strong>Mylan Resolve Studio Media</strong><Badge2>{media.length} items</Badge2></div>
              <div className="storage-bar"><i style={{ width: `${Math.min(100, (totalSize / (512 * 1024 * 1024)) * 100)}%` }} /></div>
              <div className="storage-meta"><span>{formatBytes(totalSize)} used</span><span>{proxyCount} proxy{proxyCount === 1 ? '' : 's'} · 720p</span></div>
            </div>
            <div className="storage-list">
              {storage.map(s => (
                <button key={s.id} type="button" className={`storage-item ${activeBin === s.id ? 'active' : ''}`} onClick={() => selectBin(s.id)}>
                  <span className="storage-item-icon">{s.icon}</span><span className="storage-item-text"><strong>{s.label}</strong><em>{s.hint}</em></span><em className="storage-count">{s.count}</em>
                </button>
              ))}
            </div>
          </Panel>
          <div className="media-bins-head">
            <span className="section-label"><Folder size={12} />Project Bins</span>
            <IconButton title="New bin" size="sm" onClick={newBin}><FolderPlus size={13} /></IconButton>
          </div>
          <div className="media-bins-search"><input className="plain-input sm" placeholder="Filter bins…" value={search} onChange={e => setSearch(e.target.value)} /></div>
          <div className="media-bins-list">
            {visibleBins.map(b => (
              <div key={b.id} className={`media-bin-row ${activeBin === b.id ? 'active' : ''}`}>
                <button type="button" className="media-bin-main" onClick={() => selectBin(b.id)} onDoubleClick={() => renameBin(b.id, b.name)} title="Double-click to rename">
                  {activeBin === b.id ? <FolderOpen size={13} style={{ color: b.color }} /> : <Folder size={13} style={{ color: b.color }} />}<span>{b.name}</span><em>{counts[b.id] || 0}</em>
                </button>
                <button type="button" className="mini-icon" title="Rename bin" onClick={() => renameBin(b.id, b.name)}><Pencil size={11} /></button>
                <button type="button" className="mini-icon danger" title="Delete bin" onClick={() => deleteBin(b.id, b.name)}><Trash2 size={11} /></button>
              </div>
            ))}
            {visibleBins.length === 0 && <div className="bins-empty">{bins.length ? 'No bins match that filter.' : 'No bins yet. Create bins to group footage by scene, camera or day.'}</div>}
          </div>
          <div className="media-tip"><Layers size={13} /><span>Select a clip to open it in the Source Viewer. Drag files from your computer onto the Media Pool below to import.</span></div>
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ mediaWidth: clamp(layout.mediaWidth + dx, 220, 420) })} />
        <div className="media-viewer">
          <SourceMonitor />
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ inspectorWidth: clamp(layout.inspectorWidth - dx, 270, 440) })} />
        <div className="ws-media-right" style={{ width: layout.inspectorWidth }}>
          <Inspector defaultTab="info" />
        </div>
      </div>
      <Splitter direction="horizontal" onDrag={dy => setLayout({ viewerSplit: clamp(layout.viewerSplit - dy / 700, 0.28, 0.72) })} />
      <div className="ws-media-bottom">
        {offline.length > 0 && (
          <div className="media-offline-bar">
            <div className="media-offline-head"><TriangleAlert size={13} /><strong>{offline.length} media file{offline.length === 1 ? ' is' : 's are'} offline</strong><span>The source file is missing from data/media. Relink it to restore playback and export.</span></div>
            <div className="media-offline-list">
              {offline.map(m => <Button key={m.id} size="xs" variant="outline" icon={<Link2 size={11} />} disabled={relinking} onClick={() => pickRelink(m.id)} title={`Relink ${m.fileName}`}>{relinking && relinkTarget === m.id ? 'Relinking…' : `Relink ${m.name}`}</Button>)}
            </div>
            <input ref={relinkRef} type="file" hidden accept="video/*,audio/*,image/*,.mov,.mp4,.mkv,.mxf,.m4a,.wav,.mp3,.aiff,.flac,.png,.jpg,.jpeg,.webp,.tif,.tiff" onChange={e => { void doRelink(e.target.files?.[0]); }} />
          </div>
        )}
        <MediaPool showBinBar={false} />
      </div>
    </div>
  );
}

function Badge2({ children }: { children: React.ReactNode }) { return <span className="storage-badge">{children}</span>; }
