import React from 'react';
import { Camera, Clapperboard, LayoutGrid, Palette, Scissors, Send, SlidersHorizontal, Sparkles, Workflow, Library } from 'lucide-react';
import { useStore } from '../store';
import type { WorkspaceId } from '../types';
import { timelineEnd } from '../lib/edit';
import { framesToSec, timecode } from '../lib/time';

const PAGES: Array<{ id: WorkspaceId; label: string; sub: string; shortcut: string; icon: React.ReactNode; custom?: boolean }> = [
  { id: 'media', label: 'Media', sub: 'Organize', shortcut: '⇧1', icon: <Library size={21} strokeWidth={1.7} /> },
  { id: 'cut', label: 'Cut', sub: 'Quick edit', shortcut: '⇧2', icon: <Scissors size={21} strokeWidth={1.7} /> },
  { id: 'edit', label: 'Edit', sub: 'Timeline', shortcut: '⇧3', icon: <Clapperboard size={21} strokeWidth={1.7} /> },
  { id: 'fusion', label: 'Fusion', sub: 'Nodes & VFX', shortcut: '⇧4', icon: <Workflow size={21} strokeWidth={1.7} /> },
  { id: 'color', label: 'Color', sub: 'Grade & finish', shortcut: '⇧5', icon: <Palette size={21} strokeWidth={1.7} /> },
  { id: 'fairlight', label: 'Fairlight', sub: 'Audio post', shortcut: '⇧6', icon: <SlidersHorizontal size={21} strokeWidth={1.7} /> },
  { id: 'deliver', label: 'Deliver', sub: 'Render', shortcut: '⇧7', icon: <Send size={21} strokeWidth={1.7} /> },
  { id: 'ai', label: 'AI Studio', sub: 'Intelligence', shortcut: '⇧8', icon: <Sparkles size={21} strokeWidth={1.7} />, custom: true },
  { id: 'cinema', label: 'Cinematography', sub: 'Production', shortcut: '⇧9', icon: <Camera size={21} strokeWidth={1.7} />, custom: true },
];

export function WorkspaceNav() {
  const workspace = useStore(s => s.workspace); const project = useStore(s => s.project);
  const end = project ? timelineEnd(project) : 0; const fps = project?.settings.fps || 24;
  const queued = useStore(s => s.renderQueue.filter(j => j.status === 'Rendering' || j.status === 'Queued').length);
  return (
    <footer className="workspace-nav">
      <div className="wn-left">
        <div className="wn-stat"><strong>{project?.settings.width || 1920}×{project?.settings.height || 1080}</strong><span>{fps} fps · {(project?.settings.workingSpace || 'Rec.709').split(' ')[0]}</span></div>
        <div className="wn-stat thin"><strong>{timecode(end, fps)}</strong><span>{framesToSec(end, fps).toFixed(2)} s · {project?.clips.length || 0} clips</span></div>
      </div>
      <nav className="wn-pages" aria-label="Workspaces">
        {PAGES.slice(0, 7).map(p => (
          <button key={p.id} type="button" className={`wn-page ${workspace === p.id ? 'active' : ''}`} title={`${p.label} — ${p.sub} (${p.shortcut})`} onClick={() => useStore.getState().setWorkspace(p.id)}>
            <span className="wn-icon">{p.icon}</span><span className="wn-label">{p.label}</span><span className="wn-sub">{p.sub}</span>
          </button>
        ))}
        <span className="wn-divider" />
        {PAGES.slice(7).map(p => (
          <button key={p.id} type="button" className={`wn-page custom ${workspace === p.id ? 'active' : ''}`} title={`${p.label} — ${p.sub} (${p.shortcut})`} onClick={() => useStore.getState().setWorkspace(p.id)}>
            <span className="wn-icon">{p.icon}</span><span className="wn-label">{p.label}{p.id === 'ai' && <em>NEW</em>}</span><span className="wn-sub">{p.sub}</span>
          </button>
        ))}
      </nav>
      <div className="wn-right">
        {queued > 0 && <div className="wn-render-pill" title="Render queue is active"><i />{queued} rendering</div>}
        <span className="wn-version">v1.0 · Studio</span>
      </div>
    </footer>
  );
}

export function ResetLayoutButton() {
  const layout = useStore(s => s.layout);
  void layout;
  return <button type="button" className="btn btn-xs btn-ghost" title="Reset panel sizes" onClick={() => {
    try { localStorage.removeItem('resolve.layout.v1'); } catch { /* ignore */ }
    useStore.getState().setLayout({ mediaWidth: 280, inspectorWidth: 316, viewerSplit: 0.52, timelineHeight: 372, editLeft: 280, editRight: 316, cutLeft: 270, cutTimelineHeight: 286, fusionLeft: 190, fusionRight: 326, fusionBottom: 330, colorLeft: 340, colorRight: 330, fairlightRight: 400, fairlightViewerHeight: 232, deliverLeft: 350, deliverRight: 390, aiLeft: 250, timelineZoom: 78, cinemaLeft: 360 });
    useStore.getState().toast('Panel sizes reset to defaults.', 'info');
  }}><LayoutGrid size={12} />Reset Layout</button>;
}
