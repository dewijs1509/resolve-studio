import React, { useEffect } from 'react';
import { AlertTriangle, FolderOpen, Plus, RefreshCw } from 'lucide-react';
import { useStore } from './store';
import { startPlaybackClock } from './lib/playback';
import { startAutomationPoll, stopAutomationPoll } from './lib/automation';
import { timelineEnd } from './lib/edit';
import { openImportDialog } from './components/MediaPool';
import { TopBar, BrandMark } from './components/TopBar';
import { WorkspaceNav } from './components/WorkspaceNav';
import { AboutModal, NewProjectModal, ProjectsModal, SettingsModal, ShortcutsModal, ToastHost } from './components/Modals';
import { MediaWorkspace } from './workspaces/MediaWorkspace';
import { CutWorkspace } from './workspaces/CutWorkspace';
import { EditWorkspace } from './workspaces/EditWorkspace';
import { FusionWorkspace } from './workspaces/FusionWorkspace';
import { ColorWorkspace } from './workspaces/ColorWorkspace';
import { FairlightWorkspace } from './workspaces/FairlightWorkspace';
import { DeliverWorkspace } from './workspaces/DeliverWorkspace';
import { AIWorkspace } from './workspaces/AIWorkspace';
import { CinematographyWorkspace } from './workspaces/CinematographyWorkspace';
import type { WorkspaceId } from './types';
import { APP_NAME, APP_VERSION } from './lib/version';

const WORKSPACES: Record<WorkspaceId, React.ComponentType> = {
  media: MediaWorkspace, cut: CutWorkspace, edit: EditWorkspace, fusion: FusionWorkspace, color: ColorWorkspace,
  fairlight: FairlightWorkspace, deliver: DeliverWorkspace, ai: AIWorkspace, cinema: CinematographyWorkspace,
};
const WORKSPACE_KEYS: WorkspaceId[] = ['media', 'cut', 'edit', 'fusion', 'color', 'fairlight', 'deliver', 'ai', 'cinema'];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName; return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState(); if (st.modal) return;
      const meta = e.metaKey || e.ctrlKey; const key = e.key.toLowerCase();
      // Workspace switching works with Shift+1..9 in any non-text context.
      if (e.shiftKey && !meta && !e.altKey && /^Digit[1-9]$/.test(e.code)) { const idx = Number(e.code.slice(5)) - 1; if (WORKSPACE_KEYS[idx]) { e.preventDefault(); st.setWorkspace(WORKSPACE_KEYS[idx]); } return; }
      if (meta) {
        if (isTypingTarget(e.target) && !['k', 's'].includes(key)) return;
        switch (key) {
          case 'k': e.preventDefault(); if (e.shiftKey) st.splitAtPlayhead(true); else st.splitAtPlayhead(false); return;
          case 'z': e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); return;
          case 'y': e.preventDefault(); st.redo(); return;
          case 's': e.preventDefault(); void st.saveNow(); return;
          case 'n': e.preventDefault(); st.setModal('newProject'); return;
          case 'i': e.preventDefault(); if (st.project) openImportDialog(); return;
          case 'd': e.preventDefault(); st.duplicateSelected(); return;
          default: return;
        }
      }
      if (isTypingTarget(e.target)) return;
      if (e.altKey) return;
      switch (e.code) {
        case 'Space': e.preventDefault(); st.togglePlay(); return;
        case 'KeyK': e.preventDefault(); st.pause(); return;
        case 'KeyL': e.preventDefault(); st.play(); return;
        case 'ArrowLeft': e.preventDefault(); st.stepFrames(e.shiftKey ? -(st.project?.settings.fps || 24) : -1); return;
        case 'ArrowRight': e.preventDefault(); st.stepFrames(e.shiftKey ? (st.project?.settings.fps || 24) : 1); return;
        case 'Home': e.preventDefault(); st.setPlayhead(0); return;
        case 'End': e.preventDefault(); if (st.project) st.setPlayhead(timelineEnd(st.project)); return;
        case 'Backspace': case 'Delete': e.preventDefault(); if (st.selectedClipId || st.selectedClipIds.length) st.deleteSelected(e.shiftKey); return;
        case 'F9': case 'F10': case 'F12': {
          e.preventDefault(); if (!st.project) return; const mediaId = st.selectedMediaId || st.sourceMediaId; if (!mediaId) { st.toast('Select a clip in the Media Pool or Source Viewer first.', 'info'); return; }
          const mode = e.code === 'F9' ? 'insert' : e.code === 'F10' ? 'overwrite' : 'append';
          const durationFrames = st.sourceOut !== null ? Math.max(6, st.sourceOut - st.sourceIn) : undefined;
          st.addMediaToTimeline(mediaId, { mode, atFrame: st.playhead, sourceIn: st.sourceIn, durationFrames }); return;
        }
        default: break;
      }
      switch (key) {
        case 'i': e.preventDefault(); st.setInPoint(); return;
        case 'o': e.preventDefault(); st.setOutPoint(); return;
        case 'a': st.setTool('select'); return;
        case 'b': st.setTool('blade'); return;
        case 't': st.setTool('trim'); return;
        case 'r': st.setTool('ripple'); return;
        case 'g': st.setTool('roll'); return;
        case 'y': st.setTool('slip'); return;
        case 'u': st.setTool('slide'); return;
        case 'n': st.toggleSnap(); return;
        case 'm': st.addMarkerAt(st.playhead); return;
        case '?': e.preventDefault(); st.setModal('shortcuts'); return;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export default function App() {
  const ready = useStore(s => s.ready); const loadingError = useStore(s => s.loadingError); const project = useStore(s => s.project); const workspace = useStore(s => s.workspace); const modal = useStore(s => s.modal);
  useEffect(() => { void useStore.getState().bootstrap(); }, []);
  useEffect(() => { const stopClock = startPlaybackClock(); startAutomationPoll(); const onHide = () => { const st = useStore.getState(); if (st.project && st.saveState === 'dirty') void st.saveNow(); }; window.addEventListener('pagehide', onHide); return () => { stopClock(); stopAutomationPoll(); window.removeEventListener('pagehide', onHide); }; }, []);
  useGlobalShortcuts();
  useEffect(() => { document.title = project ? `${project.name} — ${APP_NAME}` : APP_NAME; }, [project?.name]);
  const Active = WORKSPACES[workspace] || EditWorkspace;

  if (!ready && !loadingError) {
    return (
      <div className="boot-screen"><div className="boot-card"><BrandMark size={54} /><h1>MYLAN RESOLVE <span>STUDIO</span></h1><p>Version {APP_VERSION} · Starting the studio engine, loading projects and media…</p><div className="boot-bar"><i /></div><div className="boot-steps"><span>Project store</span><span>FFmpeg pipeline</span><span>Workspaces</span></div></div></div>
    );
  }
  if (loadingError) {
    return (
      <div className="boot-screen"><div className="boot-card error"><AlertTriangle size={34} /><h1>Studio could not start</h1><p>{loadingError}</p><div className="boot-actions"><button type="button" className="btn btn-primary btn-md" onClick={() => { void useStore.getState().bootstrap(); }}><RefreshCw size={14} />Retry</button><button type="button" className="btn btn-outline btn-md" onClick={() => window.location.reload()}><RefreshCw size={14} />Reload</button></div><span className="boot-hint">Check that the server is running (<code>npm start</code>) and that the API at <code>/api/health</code> responds.</span></div></div>
    );
  }
  if (!project) {
    return (
      <div className="boot-screen"><div className="boot-card"><BrandMark size={50} /><h1>No project open</h1><p>Create a new project or open an existing one to begin.</p><div className="boot-actions"><button type="button" className="btn btn-primary btn-md" onClick={() => useStore.getState().setModal('newProject')}><Plus size={14} />New Project</button><button type="button" className="btn btn-outline btn-md" onClick={() => useStore.getState().setModal('projects')}><FolderOpen size={14} />Open Project</button></div></div>
      {modal === 'newProject' && <NewProjectModal onClose={() => useStore.getState().setModal(null)} />}{modal === 'projects' && <ProjectsModal onClose={() => useStore.getState().setModal(null)} />}<ToastHost /></div>
    );
  }
  return (
    <div className="app-shell" data-workspace={workspace}>
      <TopBar />
      <div className="app-workspace" key={workspace}><Active /></div>
      <WorkspaceNav />
      {modal === 'newProject' && <NewProjectModal onClose={() => useStore.getState().setModal(null)} />}
      {modal === 'projects' && <ProjectsModal onClose={() => useStore.getState().setModal(null)} />}
      {modal === 'settings' && <SettingsModal onClose={() => useStore.getState().setModal(null)} />}
      {modal === 'shortcuts' && <ShortcutsModal onClose={() => useStore.getState().setModal(null)} />}
      {modal === 'about' && <AboutModal onClose={() => useStore.getState().setModal(null)} />}
      <ToastHost />
    </div>
  );
}
