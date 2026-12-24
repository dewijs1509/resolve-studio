import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Cloud, Redo2, Settings, Sparkles, Undo2, Upload, X } from 'lucide-react';
import { useStore } from '../store';
import type { WorkspaceId } from '../types';
import { openImportDialog } from './MediaPool';
import { clamp, uid } from '../lib/time';
import { APP_NAME } from '../lib/version';

interface MItem { label?: string; shortcut?: string; action?: () => void; disabled?: boolean; sep?: boolean; checked?: boolean; hint?: string; }
const PAGE_LIST: Array<[WorkspaceId, string, string]> = [
  ['media', 'Media', '⇧1'], ['cut', 'Cut', '⇧2'], ['edit', 'Edit', '⇧3'], ['fusion', 'Fusion', '⇧4'], ['color', 'Color', '⇧5'],
  ['fairlight', 'Fairlight', '⇧6'], ['deliver', 'Deliver', '⇧7'], ['ai', 'AI Studio', '⇧8'], ['cinema', 'Cinematography', '⇧9'],
];

export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="brand-mark">
      <defs><linearGradient id="mg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff8a4c" /><stop offset="1" stopColor="#d9481c" /></linearGradient></defs>
      <rect x="2" y="2" width="28" height="28" rx="7" fill="#16191f" stroke="#3a3f49" strokeWidth="1.2" />
      <path d="M7 23V9.5L16 18l9-8.5V23" fill="none" stroke="url(#mg)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="24.5" r="1.7" fill="#ff8a4c" />
    </svg>
  );
}

export function TopBar() {
  const project = useStore(s => s.project); const projects = useStore(s => s.projects); const workspace = useStore(s => s.workspace);
  const saveState = useStore(s => s.saveState); const saveError = useStore(s => s.saveError); const lastSavedAt = useStore(s => s.lastSavedAt);
  const canUndo = useStore(s => s.past.length > 0); const canRedo = useStore(s => s.future.length > 0);
  const aiConfig = useStore(s => s.aiConfig); const selectedClipId = useStore(s => s.selectedClipId);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (!openMenu) return; const close = (e: PointerEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpenMenu(null); }; window.addEventListener('pointerdown', close, true); return () => window.removeEventListener('pointerdown', close, true); }, [openMenu]);

  const st = useStore.getState();
  const hasClip = !!selectedClipId;
  const menuDefs: Record<string, MItem[]> = {
    File: [
      { label: 'New Project…', shortcut: '⌘N', action: () => useStore.getState().setModal('newProject') },
      { label: 'Open Project…', action: () => useStore.getState().setModal('projects') },
      { label: 'Save Project', shortcut: '⌘S', action: () => { void useStore.getState().saveNow(); }, disabled: !project },
      { sep: true },
      { label: 'Import Media…', shortcut: '⌘I', action: () => openImportDialog(), disabled: !project },
      { label: 'Export Frame Still (PNG)', action: () => { const c = document.querySelector('canvas.program-canvas') as HTMLCanvasElement | null; if (!c) { useStore.getState().toast('Open a viewer first, then export a still.', 'info'); return; } c.toBlob(blob => { if (!blob) return; const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${(project?.name || 'frame').replace(/[^a-z0-9]+/gi, '_')}_${useStore.getState().playhead}.png`; a.click(); URL.revokeObjectURL(a.href); useStore.getState().toast('Current viewer frame saved as PNG.', 'success'); }, 'image/png'); }, disabled: !project },
      { sep: true },
      { label: 'Deliver / Export Timeline…', shortcut: '⇧7', action: () => useStore.getState().setWorkspace('deliver'), disabled: !project },
    ],
    Edit: [
      { label: 'Undo', shortcut: '⌘Z', action: () => useStore.getState().undo(), disabled: !canUndo },
      { label: 'Redo', shortcut: '⇧⌘Z', action: () => useStore.getState().redo(), disabled: !canRedo },
      { sep: true },
      { label: 'Duplicate Clip', shortcut: '⌘D', action: () => useStore.getState().duplicateSelected(), disabled: !hasClip },
      { label: 'Lift Clip (leave gap)', shortcut: '⌫', action: () => useStore.getState().deleteSelected(false), disabled: !hasClip },
      { label: 'Ripple Delete', shortcut: '⇧⌫', action: () => useStore.getState().deleteSelected(true), disabled: !hasClip },
      { sep: true },
      { label: 'Select All Clips', action: () => { const p = useStore.getState().project; if (!p) return; useStore.setState({ selectedClipIds: p.clips.map(c => c.id), selectedClipId: p.clips[0]?.id || null }); } },
    ],
    Trim: [
      ...(['select', 'blade', 'trim', 'ripple', 'roll', 'slip', 'slide'] as const).map(t => ({ label: `${t[0].toUpperCase() + t.slice(1)}${t === 'ripple' ? ' Trim' : ''} Tool`, checked: st.tool === t, action: () => useStore.getState().setTool(t) })),
      { sep: true },
      { label: 'Mark In', shortcut: 'I', action: () => useStore.getState().setInPoint() },
      { label: 'Mark Out', shortcut: 'O', action: () => useStore.getState().setOutPoint() },
      { label: 'Clear In and Out', action: () => useStore.getState().clearInOut() },
      { sep: true },
      { label: 'Slip Clip Back 1 Frame', action: () => useStore.getState().slipSelected(-1), disabled: !hasClip },
      { label: 'Slip Clip Forward 1 Frame', action: () => useStore.getState().slipSelected(1), disabled: !hasClip },
    ],
    Timeline: [
      { label: 'Split at Playhead', shortcut: '⌘K', action: () => useStore.getState().splitAtPlayhead(false), disabled: !project },
      { label: 'Split Selected Clip Only', shortcut: '⇧⌘K', action: () => useStore.getState().splitAtPlayhead(true), disabled: !hasClip },
      { sep: true },
      { label: 'Add Marker at Playhead', shortcut: 'M', action: () => { const s = useStore.getState(); s.addMarkerAt(s.playhead); }, disabled: !project },
      { label: 'Add Title at Playhead', action: () => useStore.getState().addTitle(), disabled: !project },
      { sep: true },
      { label: 'Mark In', shortcut: 'I', action: () => useStore.getState().setInPoint() },
      { label: 'Mark Out', shortcut: 'O', action: () => useStore.getState().setOutPoint() },
      { label: 'Clear In and Out', action: () => useStore.getState().clearInOut() },
      { sep: true },
      { label: 'Generate Captions from Transcripts', action: () => useStore.getState().generateCaptions(true), disabled: !project },
      { label: 'Open AI Studio', shortcut: '⇧8', action: () => useStore.getState().setWorkspace('ai'), disabled: !project },
    ],
    Clip: [
      { label: 'Add Cross Dissolve at In', action: () => useStore.getState().addTransitionToSelected('Cross Dissolve', 'in', 10), disabled: !hasClip },
      { label: 'Add Dip to Black at Out', action: () => useStore.getState().addTransitionToSelected('Dip to Black', 'out', 16), disabled: !hasClip },
      { sep: true },
      { label: 'Add Lower Third Title', action: () => useStore.getState().addTitle({ text: 'YOUR NAME', subtext: 'ROLE · LOCATION', styleId: 'lowerThird' }), disabled: !project },
      { label: 'Open Selected Clip in Fusion', action: () => { useStore.getState().setWorkspace('fusion'); }, disabled: !hasClip },
      { label: 'Open Selected Clip in Color', action: () => { useStore.getState().setWorkspace('color'); }, disabled: !hasClip },
      { label: 'Send Selected Audio to Fairlight', action: () => { useStore.getState().setWorkspace('fairlight'); }, disabled: !hasClip },
    ],
    Workspace: [
      ...PAGE_LIST.map(([id, label, sc]) => ({ label, shortcut: sc, checked: workspace === id, action: () => useStore.getState().setWorkspace(id) })),
      { sep: true },
      { label: 'Project Settings…', action: () => useStore.getState().setModal('settings') },
      { label: 'Keyboard Shortcuts…', action: () => useStore.getState().setModal('shortcuts') },
    ],
    Help: [
      { label: 'Keyboard Shortcuts', shortcut: '?', action: () => useStore.getState().setModal('shortcuts') },
      { label: `About ${APP_NAME}`, action: () => useStore.getState().setModal('about') },
      { sep: true },
      { label: 'Automation & MCP (in AI Studio)', action: () => useStore.getState().setWorkspace('ai') },
    ],
  };
  const runItem = (item: MItem) => { if (item.disabled || item.sep) return; setOpenMenu(null); item.action?.(); };

  const saveTitle = saveState === 'saved' ? `Saved${lastSavedAt ? ' · ' + new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}` : saveState === 'saving' ? 'Saving…' : saveState === 'error' ? `Save failed: ${saveError || 'unknown error'}` : 'Unsaved changes';
  const profileName = project?.name || 'No project';

  return (
    <header className="topbar" ref={wrapRef}>
      <div className="topbar-brand" title={APP_NAME}>
        <BrandMark size={23} />
        <div className="brand-text"><strong>MYLAN RESOLVE</strong><span>STUDIO</span></div>
      </div>
      <nav className="topbar-menus" aria-label="Application menu">
        {Object.keys(menuDefs).map(name => (
          <div className="top-menu-wrap" key={name}>
            <button type="button" className={`top-menu-btn ${openMenu === name ? 'open' : ''}`} onClick={() => setOpenMenu(openMenu === name ? null : name)} onPointerEnter={() => { if (openMenu && openMenu !== name) setOpenMenu(name); }}>{name}</button>
            {openMenu === name && (
              <div className="menu-pop" role="menu">
                {menuDefs[name].map((item, i) => item.sep ? <div key={i} className="menu-sep" /> : (
                  <button key={i} type="button" role="menuitem" className={`menu-item ${item.disabled ? 'disabled' : ''}`} disabled={item.disabled} onClick={() => runItem(item)} onPointerEnter={e => { if (item.disabled) return; (e.currentTarget.parentElement?.querySelectorAll('.menu-item.hover'))?.forEach(el => el.classList.remove('hover')); e.currentTarget.classList.add('hover'); }}>
                    <span className="menu-check">{item.checked ? <Check size={12} /> : null}</span>
                    <span className="menu-label">{item.label}{item.hint && <em>{item.hint}</em>}</span>
                    {item.shortcut && <kbd>{item.shortcut}</kbd>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
      <div className="topbar-spacer" />
      <button type="button" className="project-switcher" onClick={() => useStore.getState().setModal('projects')} title={`${profileName} — click to open the Project Manager`}>
        <span className={`save-dot state-${saveState}`} title={saveTitle} />
        <span className="project-switcher-name">{profileName}</span>
        <span className="project-switcher-meta">{projects.length} project{projects.length === 1 ? '' : 's'}</span>
        <ChevronDown size={13} />
      </button>
      <div className="topbar-actions">
        <button type="button" className="icon-btn size-md" title="Undo (⌘Z)" disabled={!canUndo} onClick={() => useStore.getState().undo()}><Undo2 size={15} /></button>
        <button type="button" className="icon-btn size-md" title="Redo (⇧⌘Z)" disabled={!canRedo} onClick={() => useStore.getState().redo()}><Redo2 size={15} /></button>
        <span className="top-sep" />
        <button type="button" className="icon-btn size-md" title="Import Media (⌘I)" onClick={openImportDialog} disabled={!project}><Upload size={15} /></button>
        <button type="button" className={`ai-status-btn ${aiConfig?.configured ? 'ready' : ''}`} title={aiConfig?.configured ? `AI provider connected: ${aiConfig.provider} · ${aiConfig.model}` : 'AI provider not configured — local editing tools still work. Click to open AI Studio.'} onClick={() => useStore.getState().setWorkspace('ai')}>
          <Sparkles size={14} /><span>AI</span><i />
        </button>
        <button type="button" className="deliver-top-btn" title="Go to Deliver and export" disabled={!project} onClick={() => useStore.getState().setWorkspace('deliver')}><Cloud size={14} /><span>Deliver</span></button>
        <button type="button" className="icon-btn size-md" title="Project Settings & AI Provider" onClick={() => useStore.getState().setModal('settings')}><Settings size={15} /></button>
      </div>
    </header>
  );
}
