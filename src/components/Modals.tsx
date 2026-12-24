import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot, Check, ChevronRight, Copy, Cpu, Database, ExternalLink, FilePlus2, FolderOpen, HardDrive, History, KeyRound, Monitor, Plus, RotateCcw, Server, Settings, ShieldCheck, Trash2, TriangleAlert, X, Zap, Terminal, Film, Sparkles, Info,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../lib/api';
import { BrandMark } from './TopBar';
import { Badge, Button, FieldRow, Kbd, Select, Tabs, TextInput, Toggle } from './UI';
import { formatDate, formatBytes } from '../lib/time';
import type { AIConfig, ProjectBackup, ProjectSummary } from '../types';
import { APP_NAME, APP_VERSION } from '../lib/version';

function Modal({ title, subtitle, icon, onClose, children, width = 760, footer, className = '' }: {
  title: string; subtitle?: string; icon?: React.ReactNode; onClose: () => void; children: React.ReactNode; width?: number; footer?: React.ReactNode; className?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${className}`} style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div className="modal-title">{icon && <span className="modal-title-icon">{icon}</span>}<div><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</div></div>
          <button type="button" className="icon-btn size-md" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function NewProjectModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('Untitled Project'); const [fps, setFps] = useState(24); const [res, setRes] = useState('1920x1080'); const [busy, setBusy] = useState(false);
  const presets = [{ id: '1920x1080', label: 'HD · 1920 × 1080', hint: '16:9 · Standard delivery' }, { id: '3840x2160', label: 'UHD 4K · 3840 × 2160', hint: '16:9 · 4K timeline' }, { id: '1080x1920', label: 'Vertical · 1080 × 1920', hint: '9:16 · Social' }, { id: '1080x1080', label: 'Square · 1080 × 1080', hint: '1:1 · Social' }];
  const create = async () => { if (!name.trim() || busy) return; setBusy(true); try { const [width, height] = res.split('x').map(Number); await useStore.getState().newProject({ name: name.trim(), fps, width, height }); onClose(); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setBusy(false); } };
  return (
    <Modal title="New Project" subtitle="Create an empty timeline. Every workspace shares this project." icon={<FilePlus2 size={17} />} onClose={onClose} width={640}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Plus size={14} />} disabled={busy || !name.trim()} onClick={() => { void create(); }}>{busy ? 'Creating…' : 'Create Project'}</Button></>}>
      <div className="form-stack">
        <TextInput label="Project name" value={name} onChange={setName} placeholder="e.g. Night Shift — Music Video" />
        <div className="field-label">Timeline format</div>
        <div className="preset-grid">
          {presets.map(p => <button key={p.id} type="button" className={`preset-card ${res === p.id ? 'active' : ''}`} onClick={() => setRes(p.id)}><span className="preset-ratio" data-r={p.id}>{p.label.split(' · ')[0]}</span><strong>{p.label.split(' · ')[1]}</strong><em>{p.hint}</em></button>)}
        </div>
        <FieldRow label="Frame rate" hint="Frame rate is locked once the project is created so existing clip frame positions stay exact.">
          <Select value={fps} onChange={v => setFps(Number(v))} options={[24, 25, 30, 50, 60].map(v => ({ value: v, label: `${v} fps` }))} />
        </FieldRow>
        <div className="callout"><Info size={14} /><span>New projects open in the Edit workspace with empty Picture, Titles, Dialogue, Music, SFX and Ambience tracks. Import media from the Media Pool or press ⌘I.</span></div>
      </div>
    </Modal>
  );
}

export function ProjectsModal({ onClose }: { onClose: () => void }) {
  const projects = useStore(s => s.projects); const currentId = useStore(s => s.project?.id);
  const [confirmId, setConfirmId] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null); const [backups, setBackups] = useState<Record<string, ProjectBackup[]>>({}); const [histBusy, setHistBusy] = useState<string | null>(null);
  const open = async (id: string) => { setBusy(id); try { await useStore.getState().loadProject(id); onClose(); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setBusy(null); } };
  const loadHistory = async (id: string) => {
    if (historyId === id) { setHistoryId(null); return; }
    setHistoryId(id); setHistBusy(`${id}:list`);
    try { const r = await api.listBackups(id); setBackups(b => ({ ...b, [id]: r.backups })); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setHistBusy(null); }
  };
  const backupNow = async (id: string) => {
    setHistBusy(`${id}:new`);
    try { const r = await api.createBackup(id); setBackups(b => ({ ...b, [id]: r.backups })); useStore.getState().toast('Version backup saved.', 'success'); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setHistBusy(null); }
  };
  const restore = async (p: ProjectSummary, file: string) => {
    setHistBusy(`${p.id}:restore`);
    try {
      await api.restoreBackup(p.id, file);
      if (p.id === currentId) await useStore.getState().loadProject(p.id);
      const r = await api.listBackups(p.id); setBackups(b => ({ ...b, [p.id]: r.backups }));
      useStore.getState().toast(`Restored “${p.name}” from ${formatDate(file.replace(/^v_|\.json$/g, '').replace(/-/g, ':'))}.`, 'success');
    } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } finally { setHistBusy(null); }
  };
  return (
    <Modal title="Project Manager" subtitle={`${projects.length} project${projects.length === 1 ? '' : 's'} · saved in the studio project store`} icon={<FolderOpen size={17} />} onClose={onClose} width={880}
      footer={<><span className="modal-foot-note">Projects autosave after every edit. Use File ▸ Save Project (⌘S) to save immediately.</span><Button variant="primary" icon={<Plus size={14} />} onClick={() => { onClose(); useStore.getState().setModal('newProject'); }}>New Project</Button></>}>
      <div className="project-grid">
        {projects.map(p => (
          <div key={p.id} className={`project-card ${p.id === currentId ? 'current' : ''}`}>
            <button type="button" className="project-thumb" onClick={() => { void open(p.id); }} disabled={busy === p.id}>
              {p.thumbUrl ? <img src={p.thumbUrl} alt="" /> : <div className="project-thumb-empty"><Film size={24} /></div>}
              {p.id === currentId && <span className="project-open-badge">Open</span>}
            </button>
            <div className="project-info">
              <strong title={p.name}>{p.name}</strong>
              <span>{p.width}×{p.height} · {p.fps} fps · {p.clipCount} clips · {p.mediaCount} media</span>
              <em>Edited {formatDate(p.updatedAt)}</em>
            </div>
            <div className="project-actions">
              <Button size="xs" variant="outline" onClick={() => { void open(p.id); }}>Open</Button>
              <Button size="xs" variant="ghost" title="Duplicate project" onClick={async () => { try { await useStore.getState().duplicateProject(p.id); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } }}><Copy size={12} /></Button>
              <Button size="xs" variant="ghost" title="Version history and backups" onClick={() => { void loadHistory(p.id); }}><History size={12} /></Button>
              {p.id !== 'demo-first-light' && (confirmId === p.id
                ? <Button size="xs" variant="danger" onClick={async () => { try { await useStore.getState().deleteProject(p.id); setConfirmId(null); } catch (err) { useStore.getState().toast((err as Error).message, 'error'); } }}>Confirm delete</Button>
                : <Button size="xs" variant="ghost" title="Delete project" onClick={() => setConfirmId(p.id)}><Trash2 size={12} /></Button>)}
            </div>
            {historyId === p.id && (
              <div className="project-history">
                <div className="project-history-head"><strong><History size={12} />Version history</strong><Button size="xs" variant="outline" disabled={histBusy === `${p.id}:new`} onClick={() => { void backupNow(p.id); }}>{histBusy === `${p.id}:new` ? 'Saving…' : 'Back up now'}</Button></div>
                {(() => { const list = backups[p.id]; if (!list) return <em className="project-history-empty">Loading backups…</em>; if (!list.length) return <em className="project-history-empty">No backups yet. A backup is written automatically before a save replaces an older version (at most one every 45 seconds), or press “Back up now”.</em>; return (
                  <ul className="project-history-list">{list.map(b => (
                    <li key={b.file}><div><b>{formatDate(b.savedAt)}</b><span>{b.clipCount} clips · {b.mediaCount} media · {formatBytes(b.size)}</span></div><Button size="xs" variant="outline" icon={<RotateCcw size={11} />} disabled={histBusy === `${p.id}:restore`} onClick={() => { void restore(p, b.file); }}>Restore</Button></li>
                  ))}</ul>
                ); })()}
                <span className="project-history-note">Restoring replaces the current project with that version. The replaced state is kept as a new backup.</span>
              </div>
            )}
          </div>
        ))}
        {projects.length === 0 && <div className="empty-state"><FolderOpen size={24} /><div className="empty-title">No projects yet</div><div className="empty-text">Create a project to start editing.</div></div>}
      </div>
    </Modal>
  );
}

const AI_DEFAULTS: Record<string, { baseUrl: string; model: string; transcriptionModel: string; label: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', transcriptionModel: 'whisper-1', label: 'OpenAI' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', transcriptionModel: '', label: 'Anthropic' },
  google: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', transcriptionModel: '', label: 'Google Gemini' },
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'llama3.1:8b', transcriptionModel: '', label: 'Ollama (local)' },
  custom: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', transcriptionModel: 'whisper-1', label: 'Custom (OpenAI-compatible)' },
  none: { baseUrl: '', model: '', transcriptionModel: '', label: 'Not configured (local only)' },
};

function AISettings() {
  const cfg = useStore(s => s.aiConfig);
  const [provider, setProvider] = useState(cfg?.provider || 'none'); const [baseUrl, setBaseUrl] = useState(cfg?.baseUrl || ''); const [model, setModel] = useState(cfg?.model || ''); const [transcriptionModel, setTranscriptionModel] = useState(cfg?.transcriptionModel || '');
  const [apiKey, setApiKey] = useState(''); const [clearKey, setClearKey] = useState(false); const [saving, setSaving] = useState(false); const [testing, setTesting] = useState(false); const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (!cfg) return; setProvider(cfg.provider); setBaseUrl(cfg.baseUrl); setModel(cfg.model); setTranscriptionModel(cfg.transcriptionModel || ''); }, [cfg?.provider, cfg?.hasKey]);
  const changeProvider = (p: string) => { setProvider(p as AIConfig['provider']); const d = AI_DEFAULTS[p]; if (d) { setBaseUrl(d.baseUrl); setModel(d.model); setTranscriptionModel(d.transcriptionModel); } setApiKey(''); setClearKey(false); setResult(null); };
  const save = async (silent = false) => {
    setSaving(true); setResult(null);
    try { const res = await api.updateAIConfig({ provider, baseUrl, model, transcriptionModel, apiKey: apiKey.trim() || undefined, clearKey: clearKey && !apiKey.trim() ? true : undefined }); useStore.getState().setAIConfig(res.ai); setApiKey(''); setClearKey(false); if (!silent) useStore.getState().toast('AI provider settings saved. The key stays on the server.', 'success'); return true; }
    catch (err) { setResult({ ok: false, text: (err as Error).message }); return false; } finally { setSaving(false); }
  };
  const test = async () => { const ok = await save(true); if (!ok) return; setTesting(true); setResult(null); try { const r = await api.testAI(); setResult({ ok: true, text: `${r.provider} · ${r.model} · ${r.latencyMs} ms — “${r.reply}”` }); } catch (err) { setResult({ ok: false, text: (err as Error).message }); } finally { setTesting(false); } };
  const current = provider ? AI_DEFAULTS[provider] : null;
  const configured = provider !== 'none' && !!baseUrl && !!model && (cfg?.hasKey || provider === 'ollama' || !!apiKey);
  return (
    <div className="settings-section">
      <div className="settings-lead"><div className="settings-lead-icon"><Bot size={20} /></div><div><strong>Configurable AI Provider</strong><p>Connect any supported model for the AI assistant and automatic transcription. Keys are stored server-side in <code>data/settings.json</code> and are never returned to the browser. Local commands, scene detection, footage search, captions and editing suggestions work without a provider.</p></div></div>
      <div className="form-grid two">
        <FieldRow label="Provider" stacked><Select value={provider} onChange={changeProvider} options={Object.entries(AI_DEFAULTS).map(([id, d]) => ({ value: id, label: d.label }))} /></FieldRow>
        <FieldRow label="Model" stacked><input className="plain-input mono" value={model} onChange={e => setModel(e.target.value)} placeholder="Model name" /></FieldRow>
        <FieldRow label="Base URL" stacked><input className="plain-input mono" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" /></FieldRow>
        <FieldRow label="Transcription model" stacked hint="Used for automatic transcription on OpenAI or Custom providers."><input className="plain-input mono" value={transcriptionModel} onChange={e => setTranscriptionModel(e.target.value)} placeholder="whisper-1" /></FieldRow>
        <FieldRow label="API key" stacked hint={provider === 'ollama' ? 'Ollama runs locally and does not need a key.' : 'Leave blank to keep the saved key.'}>
          <div className="key-input"><KeyRound size={13} /><input className="plain-input mono" type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} disabled={provider === 'none' || provider === 'ollama'} placeholder={cfg?.hasKey ? '•••••••••••• saved — leave blank to keep' : provider === 'ollama' ? 'Not required' : 'Enter API key'} /></div>
        </FieldRow>
        <FieldRow label="Status" stacked><div className="ai-status-row"><Badge tone={configured ? 'green' : 'default'}>{cfg?.configured && provider === cfg.provider ? 'Connected' : configured ? 'Ready to save' : 'Not configured'}</Badge>{cfg?.hasKey && provider !== 'none' && provider !== 'ollama' && <label className="clear-key"><input type="checkbox" checked={clearKey} onChange={e => setClearKey(e.target.checked)} />Clear saved key on save</label>}</div></FieldRow>
      </div>
      {provider !== 'none' && provider !== 'ollama' && <div className="callout"><ShieldCheck size={14} /><span>Provider requests go through the local studio server. The API key never enters project files, exports or the browser after saving.</span></div>}
      {provider === 'anthropic' || provider === 'google' ? <div className="callout warn"><TriangleAlert size={14} /><span>Transcription is only available with OpenAI or an OpenAI-compatible Custom endpoint. Chat and editing advice work with {current?.label}.</span></div> : null}
      {result && <div className={`test-result ${result.ok ? 'ok' : 'fail'}`}>{result.ok ? <Check size={14} /> : <TriangleAlert size={14} />}<span>{result.text}</span></div>}
      <div className="settings-actions"><Button variant="primary" disabled={saving || testing} onClick={() => { void save(); }}>{saving ? 'Saving…' : 'Save Provider'}</Button><Button variant="outline" disabled={saving || testing || provider === 'none'} onClick={() => { void test(); }}>{testing ? 'Testing connection…' : 'Save & Test'}</Button></div>
    </div>
  );
}

function AutomationSettings() {
  const info = useStore(s => s.automationInfo);
  const snippet = `{\n  "mcpServers": {\n    "resolve-studio": {\n      "command": "node",\n      "args": ["/absolute/path/to/resolve-studio/automation/mcp-server.mjs"]\n    }\n  }\n}`;
  const copy = async () => { try { await navigator.clipboard.writeText(snippet); useStore.getState().toast('MCP client configuration copied.', 'success'); } catch { useStore.getState().toast('Clipboard is not available here. Copy the snippet manually.', 'warning'); } };
  return (
    <div className="settings-section">
      <div className="settings-lead"><div className="settings-lead-icon"><Zap size={20} /></div><div><strong>MCP & Automation Bridge</strong><p>External agents and scripts drive the open studio window through the same commands as the UI. The bridge uses a local token stored in <code>data/settings.json</code>; the studio tab must be open.</p></div></div>
      <div className="auto-cards">
        <div className="auto-card"><span className="auto-card-label">MCP bridge</span><strong>{info?.enabled ? 'Enabled' : 'Disabled'}</strong><em>token ends ····{info?.tokenTail || '—'}</em></div>
        <div className="auto-card"><span className="auto-card-label">Pending commands</span><strong>{info?.pending ?? 0}</strong><em>queue resets after 90 s</em></div>
        <div className="auto-card"><span className="auto-card-label">Transport</span><strong>stdio + HTTP</strong><em>JSON-RPC 2.0</em></div>
      </div>
      <div className="settings-block-title"><Terminal size={13} />MCP client configuration<span /><Button size="xs" variant="ghost" icon={<Copy size={12} />} onClick={() => { void copy(); }}>Copy</Button></div>
      <pre className="code-block">{snippet}</pre>
      <div className="auto-steps">
        <div><b>1</b><span>Start the studio: <code>npm start</code> (or <code>npm run preview</code> after a build).</span></div>
        <div><b>2</b><span>Register the MCP server with your agent using the configuration above. Replace the path with this project folder.</span></div>
        <div><b>3</b><span>Or run <code>npm run mcp</code> for a stdio session, or POST commands to <code>/api/automation/execute</code> with the bearer token.</span></div>
      </div>
      <div className="callout"><Info size={14} /><span>Open <b>AI Studio ▸ Automation</b> for the command runner, scriptable edit actions and batch render queue.</span><Button size="xs" variant="outline" onClick={() => { useStore.getState().setModal(null); useStore.getState().setWorkspace('ai'); }}>Open AI Studio</Button></div>
    </div>
  );
}

function SystemSettings() {
  const [health, setHealth] = useState<Awaited<ReturnType<typeof api.health>> | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.health().then(setHealth).catch(e => setErr((e as Error).message)); }, []);
  return (
    <div className="settings-section">
      <div className="settings-lead"><div className="settings-lead-icon"><Monitor size={20} /></div><div><strong>Studio Engine & Platform</strong><p>This build runs as a local web studio with a Node media service and an FFmpeg render pipeline. Project documents are portable JSON. The native Apple Silicon shell and Metal compositor are not part of this Linux build.</p></div></div>
      {err && <div className="test-result fail"><TriangleAlert size={14} /><span>{err}</span></div>}
      {!health ? <div className="settings-loading">Checking engine…</div> : <>
        <div className="sys-grid">
          <div><span>Platform</span><b>{health.platform} · {health.arch}</b></div><div><span>Node.js</span><b>{health.node}</b></div>
          <div><span>Studio version</span><b>{health.version}</b></div><div><span>Data folder</span><b className="mono-sm">{health.dataDir.split('/').slice(-2).join('/')}</b></div>
        </div>
        <div className="settings-block-title"><Cpu size={13} />FFmpeg engine</div>
        <div className="sys-path">{health.ffmpeg}</div>
        <div className="cap-grid">{Object.entries(health.capabilities).map(([k, v]) => <span key={k} className={v ? 'on' : ''}>{v ? <Check size={11} /> : <X size={11} />}{k.toUpperCase()}</span>)}</div>
      </>}
      <div className="callout warn"><TriangleAlert size={14} /><span><b>Native macOS note:</b> Apple Silicon / Metal hardware acceleration and a signed .app are not built or verified here. This environment has no Rust toolchain or macOS target. See About ▸ Engine notes for the FilmCraft assessment.</span></div>
    </div>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState('general'); const project = useStore(s => s.project);
  const settings = project?.settings; const media = project?.media || [];
  return (
    <Modal title="Project Settings" subtitle={project?.name} icon={<Settings size={17} />} onClose={onClose} width={860}>
      <div className="settings-layout">
        <nav className="settings-nav">
          {[['general', 'General', <Settings size={14} key="i" />], ['playback', 'Playback & Proxies', <Film size={14} key="i" />], ['ai', 'AI Provider', <Bot size={14} key="i" />], ['automation', 'Automation & MCP', <Zap size={14} key="i" />], ['system', 'System', <Server size={14} key="i" />]].map(([id, label, icon]) => (
            <button key={id as string} type="button" className={tab === id ? 'active' : ''} onClick={() => setTab(id as string)}>{icon}<span>{label}</span><ChevronRight size={12} /></button>
          ))}
        </nav>
        <div className="settings-content">
          {tab === 'general' && (!project || !settings ? <div className="settings-loading">Open a project to edit its settings.</div> : (
            <div className="settings-section">
              <div className="settings-block-title"><Settings size={13} />Project</div>
              <div className="form-grid two">
                <FieldRow label="Project name" stacked><input className="plain-input" defaultValue={project.name} key={project.id + project.name} onBlur={e => { const v = e.target.value.trim(); if (v && v !== project.name) { useStore.getState().renameProject(v); useStore.getState().toast('Project renamed.', 'success'); } }} /></FieldRow>
                <FieldRow label="Timeline frame rate" stacked hint="Locked after creation to keep frame positions exact."><input className="plain-input" value={`${settings.fps} fps`} disabled /></FieldRow>
                <FieldRow label="Timeline resolution" stacked><input className="plain-input" value={`${settings.width} × ${settings.height}`} disabled /></FieldRow>
                <FieldRow label="Color science" stacked><input className="plain-input" value={settings.colorScience} disabled /></FieldRow>
                <FieldRow label="Working color space" stacked><input className="plain-input" value={settings.workingSpace} disabled /></FieldRow>
                <FieldRow label="Audio" stacked><input className="plain-input" value={`${settings.audioSampleRate / 1000} kHz · ${settings.audioBitDepth}-bit mix`} disabled /></FieldRow>
              </div>
              <div className="callout"><Info size={14} /><span>The timeline is stored in integer frames at {settings.fps} fps. Changing frame rate on an existing edit would re-time every clip, so create a new project for a different rate.</span></div>
              <TextInput label="Project notes" value={project.notesProject || ''} multiline rows={4} placeholder="Delivery notes, client feedback, version history…" onChange={v => useStore.getState().mutate('Project Notes', p => ({ ...p, notesProject: v }), 'project-notes')} />
            </div>
          ))}
          {tab === 'playback' && (!project || !settings ? <div className="settings-loading">Open a project first.</div> : (
            <div className="settings-section">
              <div className="settings-lead"><div className="settings-lead-icon"><Film size={20} /></div><div><strong>Playback & Proxy Workflow</strong><p>Tune viewer quality and browser proxies for smooth editing on machines with limited memory. Renders always use the original source media, never the proxy.</p></div></div>
              <div className="setting-row"><div><strong>Preview quality</strong><span>Resolution used by the Program viewer. Lower settings draw faster on 4K timelines.</span></div><Select value={settings.previewQuality} onChange={v => useStore.getState().updateProjectSettings({ previewQuality: v as 'Full' | 'Half' | 'Quarter' })} options={[{ value: 'Full', label: 'Full · 960 px' }, { value: 'Half', label: 'Half · 640 px' }, { value: 'Quarter', label: 'Quarter · 480 px' }]} /></div>
              <div className="setting-row"><div><strong>Use proxies for playback</strong><span>When on, video clips with a browser proxy play from the 720p H.264 proxy. Exports still use full-resolution originals.</span></div><Toggle checked={settings.proxyEnabled} onChange={v => useStore.getState().updateProjectSettings({ proxyEnabled: v })} /></div>
              <div className="proxy-stats"><span><b>{media.filter(m => m.proxyUrl).length}</b> proxies ready</span><span><b>{media.filter(m => m.kind === 'video' && !m.proxyUrl).length}</b> clips using source directly</span><span><b>720p</b> proxy target · H.264</span></div>
              <div className="callout"><Info size={14} /><span>Proxies are generated on import when a file is above 1080p, not H.264, or a QuickTime .mov. H.264 source files at 1080p or below play directly.</span></div>
              <div className="callout subtle"><HardDrive size={14} /><span>Memory guidance: proxy playback plus Half preview is recommended for 4K timelines on 16 GB systems. All clip processing uses integer frames at {settings.fps} fps.</span></div>
            </div>
          ))}
          {tab === 'ai' && <AISettings />}
          {tab === 'automation' && <AutomationSettings />}
          {tab === 'system' && <SystemSettings />}
        </div>
      </div>
    </Modal>
  );
}

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const groups: Array<{ title: string; items: Array<[string, string]> }> = [
    { title: 'Playback & Navigation', items: [['Play / Pause', 'Space'], ['Play forward', 'L'], ['Pause', 'K'], ['Step one frame', '← / →'], ['Step one second', '⇧← / ⇧→'], ['Go to In / Start', 'Home'], ['Go to Out / End', 'End'], ['Loop playback', 'Viewer button']] },
    { title: 'Marking & Editing', items: [['Mark In / Out', 'I / O'], ['Split all tracks at playhead', '⌘K'], ['Split selected clip only', '⇧⌘K'], ['Lift clip', '⌫ / Delete'], ['Ripple delete', '⇧⌫'], ['Duplicate clip', '⌘D'], ['Add marker at playhead', 'M'], ['Undo / Redo', '⌘Z / ⇧⌘Z'], ['Save project', '⌘S']] },
    { title: 'Tools', items: [['Selection tool', 'A'], ['Blade tool', 'B'], ['Trim tool', 'T'], ['Ripple trim tool', 'R'], ['Roll tool', 'G'], ['Slip tool', 'Y'], ['Slide tool', 'U'], ['Toggle snapping', 'N']] },
    { title: 'Source Viewer', items: [['Insert edit with ripple', 'F9'], ['Overwrite edit', 'F10'], ['Append to timeline end', 'F12'], ['Import media', '⌘I'], ['New project', '⌘N']] },
    { title: 'Workspaces', items: [['Media, Cut, Edit, Fusion, Color', '⇧1 – ⇧5'], ['Fairlight, Deliver, AI Studio, Cinematography', '⇧6 – ⇧9'], ['Timeline zoom', 'Ctrl/⌘ + wheel or − / +'], ['Fit timeline to window', 'Shift + Z'], ['Shortcuts help', '?']] },
  ];
  return (
    <Modal title="Keyboard Shortcuts" subtitle="Keys are ignored while typing in a field." icon={<Terminal size={17} />} onClose={onClose} width={880}>
      <div className="shortcut-grid">
        {groups.map(g => <div key={g.title} className="shortcut-group"><h4>{g.title}</h4>{g.items.map(([label, key]) => <div key={label} className="shortcut-row"><span>{label}</span><Kbd>{key}</Kbd></div>)}</div>)}
      </div>
    </Modal>
  );
}

export function AboutModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={`About ${APP_NAME}`} subtitle={`Version ${APP_VERSION} · workspace-driven post-production`} icon={<BrandMark size={22} />} onClose={onClose} width={840}
      footer={<><span className="modal-foot-note">Independent product. Not affiliated with or endorsed by Blackmagic Design.</span><Button variant="primary" onClick={onClose}>Close</Button></>}>
      <div className="about-hero">
        <BrandMark size={46} />
        <div><h2>MYLAN RESOLVE <span>STUDIO</span></h2><p>{APP_NAME} v{APP_VERSION} · A professional, workspace-driven non-linear editing system. One project document feeds nine workspaces: Media, Cut, Edit, Fusion, Color, Fairlight, Deliver, AI Studio and Cinematography.</p></div>
        <span className="about-version">v{APP_VERSION}</span>
      </div>
      <section className="release-panel" aria-label="Release notes and availability">
        <div className="release-panel-head">
          <div><h3>Release notes</h3><span>{APP_NAME} v{APP_VERSION} — current release</span></div>
          <span className="avail-pill avail-yes"><i />Available now</span>
        </div>
        <div className="release-cols">
          <div className="release-col">
            <h4><Check size={14} />Available in this release</h4>
            <ul className="avail-list">
              <li><i />Windows 10/11 (x64) installer (.exe)</li>
              <li><i />macOS disk image (.dmg) · Apple Silicon and Intel</li>
              <li><i />Web version in a browser (run locally with Node.js + FFmpeg)</li>
            </ul>
            <h4 className="release-notes-title"><Sparkles size={14} />What changed in v{APP_VERSION}</h4>
            <ul className="release-notes-list">
              <li>Application renamed to {APP_NAME}; version metadata updated to {APP_VERSION}.</li>
              <li>New About / Release Notes panel with clear availability status.</li>
              <li>All existing editing, colour, audio, Fusion, AI and export features are kept.</li>
            </ul>
          </div>
          <div className="release-col not-yet">
            <h4><TriangleAlert size={14} />Not in this release yet</h4>
            <div className="not-yet-item">
              <strong><span className="avail-dot no" />Android APK and iOS IPA: Not available.</strong>
              <p>The editor needs a full Node.js + FFmpeg server. A phone app must either embed that engine or connect to an online server, and iOS also needs Apple signing. No APK or IPA file is published.</p>
            </div>
            <div className="not-yet-item">
              <strong><span className="avail-dot no" />Public hosted website: Not available.</strong>
              <p>Using the app on a website needs a server that stays online with FFmpeg and storage for media and projects. GitHub can host the source and the installers, but not this server.</p>
            </div>
            <p className="not-yet-tail">Run the web version locally or deploy it to your own server.</p>
          </div>
        </div>
      </section>
      <div className="about-grid">
        <section><h4><Check size={14} />Working in this build</h4><ul>
          <li>Shared frame-accurate project model with undo, redo and autosave.</li>
          <li>Media import with probe, thumbnails, browser proxies and bins.</li>
          <li>Multitrack timeline with select, blade, trim, ripple, roll, slip and slide, snapping, markers, titles and transitions.</li>
          <li>Dual viewers, real composited playback through Web Audio and Canvas, and timecode.</li>
          <li>Node-based Color page with primaries, wheels, curves, qualifiers, windows, LUT looks, gallery, scopes and node graph.</li>
          <li>Fusion node graph with MediaIn, Background, Text+, Blur, Glow, ColorCorrector, Transform, Merge, Tracker pass-through and MediaOut.</li>
          <li>Fairlight mixer with channel strips, faders, pan, meters, 4-band EQ and compressor; settings render into exports.</li>
          <li>Deliver queue with real FFmpeg H.264, H.265, ProRes 422 HQ, VP9, WAV and MP3 output, subtitle burn-in and range rendering.</li>
          <li>AI Studio: natural-language edit commands, provider chat, transcription, subtitles, real scene detection, footage search, suggestions and smart organisation.</li>
          <li>Cinematography workspace for shot lists, notes, camera reports and technical metadata.</li>
          <li>Automation bridge with script runner, MCP stdio server and command queue.</li>
        </ul></section>
        <section><h4><Info size={14} />Engine notes & limits</h4><ul>
          <li><b>FilmCraft assessment:</b> FilmCraft (storytold/filmcraft) is a layered Rust workspace with an engine-first command registry, exact integer time, project snapshots and its own codecs. Its command/session model, frame-based time and node/grade concepts informed this implementation. Its Rust crates are not embedded here because this environment has no Rust toolchain and FilmCraft exposes an egui front end rather than a drop-in embeddable engine.</li>
          <li><b>Platform:</b> this build runs as a local web studio (Node media service + browser UI), packaged for Windows and macOS as an Electron desktop app. A native Apple Silicon Swift/Metal app is not included. The macOS Electron app is code-signed (Developer ID + notarized when Apple credentials are configured, otherwise ad-hoc signed) and is installed and launch-tested on a macOS CI runner; see the Release notes above.</li>
          <li><b>Render path:</b> exports use FFmpeg. Viewer grading and Fusion previews approximate the render filters in real time; renders are the reference for delivery.</li>
          <li><b>Power Windows:</b> feathered ellipse and rectangle windows preview in Color; the FFmpeg export currently renders the grade without the window mask.</li>
          <li><b>Speed changes & multi-angle multicam</b> are deliberately shown as read-only or limited where not fully wired.</li>
          <li><b>Demo assets</b> are original procedural artwork and synthesized audio generated for this project.</li>
        </ul></section>
      </div>
      <div className="about-credits">Workflow inspiration: DaVinci Resolve 21. Engine architecture reference: FilmCraft (MIT OR Apache-2.0). All branding, icons, code and demo media in {APP_NAME} are original.</div>
    </Modal>
  );
}

export function ToastHost() {
  const toasts = useStore(s => s.toasts);
  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="toast-icon">{t.kind === 'success' ? <Check size={14} /> : t.kind === 'error' ? <TriangleAlert size={14} /> : t.kind === 'warning' ? <TriangleAlert size={14} /> : <Info size={14} />}</span>
          <span className="toast-msg">{t.message}</span>
          {t.actionLabel && t.action && <button type="button" className="toast-action" onClick={() => { t.action?.(); useStore.getState().dismissToast(t.id); }}>{t.actionLabel}</button>}
          <button type="button" className="toast-close" onClick={() => useStore.getState().dismissToast(t.id)}><X size={12} /></button>
        </div>
      ))}
    </div>
  );
}
