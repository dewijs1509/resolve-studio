import { create } from 'zustand';
import type {
  AIConfig, CameraReport, CaptionCue, ClipTransition, ExportSettings, FusionComp, FusionEdge, FusionNode,
  Grade, GradeNode, LutMeta, Marker, MediaItem, MixerStrip, ProductionNote, Project, ProjectSummary, RenderJob, Shot,
  TimelineClip, TitleStyle, ToolMode, TranscriptDoc, TranscriptSegment, WorkspaceId,
} from './types';
import { api } from './lib/api';
import { decodeLutFloats, dropLut, getLut, lutIdFromRef, putLut } from './lib/luts';
import {
  DEFAULT_EXPORT_SETTINGS, DEFAULT_SETTINGS, DEFAULT_TRACKS, LUT_LOOKS, bakeLut, createDefaultFusionComp,
  createGradeNode, defaultGrade, defaultMixer, defaultTransform, nowIso, titleStylePreset,
} from './lib/defaults';
import {
  addMarker, addTitleClip, addTransition, clipEnd, duplicateClip, getClip, moveClip, placeMediaOnTimeline,
  removeClips, removeMarker, slideClip, slipClip, splitAtFrame, timelineEnd, trimEdge, rollEdge, addTitleClip as _addTitle,
} from './lib/edit';
import { clamp, secToFrames, uid } from './lib/time';

void _addTitle;

export type ModalId = 'newProject' | 'projects' | 'settings' | 'shortcuts' | 'about' | null;
export type MediaView = 'grid' | 'list' | 'metadata';

export interface Toast { id: string; message: string; kind: 'info' | 'success' | 'warning' | 'error'; actionLabel?: string; action?: () => void; }
export interface LayoutState {
  mediaWidth: number; inspectorWidth: number; viewerSplit: number; timelineHeight: number; editLeft: number; editRight: number;
  cutLeft: number; cutTimelineHeight: number; fusionLeft: number; fusionRight: number; fusionBottom: number;
  colorLeft: number; colorRight: number; fairlightRight: number; fairlightViewerHeight: number;
  deliverLeft: number; deliverRight: number; aiLeft: number; timelineZoom: number; cinemaLeft: number;
}

const DEFAULT_LAYOUT: LayoutState = {
  mediaWidth: 280, inspectorWidth: 316, viewerSplit: 0.52, timelineHeight: 372, editLeft: 280, editRight: 316,
  cutLeft: 270, cutTimelineHeight: 400, fusionLeft: 190, fusionRight: 326, fusionBottom: 330,
  colorLeft: 340, colorRight: 330, fairlightRight: 400, fairlightViewerHeight: 280,
  deliverLeft: 350, deliverRight: 390, aiLeft: 250, timelineZoom: 78, cinemaLeft: 360,
};
const safeExportName = (s: string) => s.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'grade';
function loadLayout(): LayoutState {
  try { const raw = localStorage.getItem('resolve.layout.v1'); if (raw) return { ...DEFAULT_LAYOUT, ...JSON.parse(raw) }; } catch { /* ignore */ }
  return { ...DEFAULT_LAYOUT };
}

export interface UIState {
  project: Project | null; projects: ProjectSummary[]; workspace: WorkspaceId; ready: boolean; loadingError: string | null; offlineMediaIds: string[]; luts: LutMeta[];
  selectedClipId: string | null; selectedClipIds: string[]; hoveredClipId: string | null;
  selectedMediaId: string | null; selectedMediaIds: string[]; sourceMediaId: string | null;
  activeBin: string; mediaView: MediaView; mediaSort: 'name' | 'date' | 'duration'; mediaSearch: string;
  playhead: number; isPlaying: boolean; loop: boolean; playbackRate: number; inPoint: number | null; outPoint: number | null;
  sourceIn: number; sourceOut: number | null;
  tool: ToolMode; snapping: boolean; linkedSelection: boolean;
  activeGradeNode: string | null;
  saveState: 'saved' | 'saving' | 'dirty' | 'error'; lastSavedAt: string | null; saveError: string | null;
  toasts: Toast[]; modal: ModalId; layout: LayoutState;
  renderQueue: RenderJob[]; exportSettings: ExportSettings;
  aiConfig: AIConfig | null; automationInfo: { enabled: boolean; pending: number; tokenTail: string } | null;
  past: Project[]; future: Project[];
  recentFiles: string[];
  txnBefore: Project | null; lastCoalesce: { key: string; time: number } | null;
}

export interface Actions {
  bootstrap: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  loadProject: (id: string) => Promise<void>;
  newProject: (opts: { name: string; fps: number; width: number; height: number }) => Promise<void>;
  duplicateProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  saveNow: () => Promise<void>;
  checkOfflineMedia: () => Promise<void>;
  relinkMediaFile: (mediaId: string, file: File) => Promise<void>;
  setModal: (modal: ModalId) => void;
  setWorkspace: (ws: WorkspaceId) => void;
  setLayout: (patch: Partial<LayoutState>) => void;
  toast: (message: string, kind?: Toast['kind'], actionLabel?: string, action?: () => void) => void;
  dismissToast: (id: string) => void;
  appendToast: (message: string, kind?: Toast['kind']) => void;

  mutate: (label: string, recipe: (p: Project) => Project, coalesceKey?: string) => void;
  beginTxn: () => void;
  liveMutate: (recipe: (p: Project) => Project) => void;
  endTxn: (label: string) => void;
  undo: () => void; redo: () => void;

  setPlayhead: (frame: number) => void; play: () => void; pause: () => void; togglePlay: () => void; stop: () => void;
  stepFrames: (n: number) => void; setInPoint: () => void; setOutPoint: () => void; clearInOut: () => void; setPlaybackRate: (r: number) => void; setLoop: (v: boolean) => void;
  markSourceIn: (sourceFrame: number) => void; markSourceOut: (sourceFrame: number) => void; clearSourceMarks: () => void;

  selectClip: (id: string | null, opts?: { seek?: boolean; additive?: boolean }) => void;
  selectMedia: (id: string | null, opts?: { additive?: boolean; showInSource?: boolean; keepSourceTime?: boolean }) => void;
  setActiveBin: (bin: string) => void; setMediaView: (v: MediaView) => void; setMediaSort: (s: UIState['mediaSort']) => void; setMediaSearch: (s: string) => void;
  setTool: (t: ToolMode) => void; toggleSnap: () => void; toggleLinked: () => void;
  addMediaToTimeline: (mediaId: string, opts?: { mode?: 'overwrite' | 'insert' | 'append'; atFrame?: number; sourceIn?: number; durationFrames?: number; linkAudio?: boolean; trackId?: string }) => void;
  appendSelectedToTimeline: () => void;
  splitAtPlayhead: (selectedOnly?: boolean) => void;
  splitClipAt: (clipId: string, frame: number) => void;
  deleteSelected: (ripple: boolean) => void;
  duplicateSelected: () => void;
  moveClipTo: (clipId: string, trackId: string, start: number) => void;
  trimClip: (clipId: string, edge: 'left' | 'right', newFrame: number, ripple?: boolean) => void;
  rollClip: (clipId: string, side: 'left' | 'right', boundary: number) => void;
  slipSelected: (delta: number) => void;
  slideSelected: (newStart: number) => void;
  updateClip: (clipId: string, patch: Partial<TimelineClip>, coalesceKey?: string) => void;
  updateClipGrade: (clipId: string, nodeId: string, patch: Partial<Grade>, coalesceKey?: string) => void;
  addTitle: (opts?: { text?: string; subtext?: string; styleId?: TitleStyle['styleId']; atFrame?: number; duration?: number }) => void;
  addTransitionToSelected: (type: ClipTransition['type'], placement: 'in' | 'out', duration?: number) => void;
  setSelectedTransition: (placement: 'in' | 'out', type: ClipTransition['type']) => void;
  clearSelectedTransition: (placement: 'in' | 'out') => void;

  addGradeNode: (clipId: string) => void; removeGradeNode: (clipId: string, nodeId: string) => void; setActiveGradeNode: (nodeId: string) => void;
  resetGradeNode: (clipId: string, nodeId: string) => void; applyLutToActive: (lutId: string) => void;
  refreshLuts: () => Promise<void>; loadLutData: (id: string) => Promise<boolean>; importLutFile: (file: File) => Promise<LutMeta | null>;
  applyUserLutToActive: (lutId: string) => Promise<void>; removeLutFromActive: () => void; deleteImportedLut: (id: string) => Promise<void>;
  exportActiveGradeLut: (opts?: { size?: number }) => Promise<boolean>;
  captureGradeStill: (name: string, thumbUrl: string) => void; applyGradeStill: (stillId: string) => void; removeGradeStill: (stillId: string) => void;
  ensureFusion: (clipId: string) => FusionComp; updateFusion: (clipId: string, updater: (comp: FusionComp) => FusionComp, coalesceKey?: string) => void;
  addMarkerAt: (frame: number, color?: Marker['color'], name?: string, note?: string, source?: Marker['source']) => void;
  removeMarkerById: (id: string) => void; updateMarker: (id: string, patch: Partial<Marker>) => void;

  updateStrip: (stripId: string, patch: Partial<MixerStrip>, coalesceKey?: string) => void;
  updateEqBand: (stripId: string, bandIndex: number, patch: Partial<{ gain: number; freq: number; q: number }>, coalesceKey?: string) => void;
  updateMaster: (patch: Partial<Project['mixer']['master']>, coalesceKey?: string) => void;

  setTranscript: (mediaId: string, doc: TranscriptDoc) => void;
  setTranscriptSegments: (mediaId: string, segments: TranscriptSegment[], source: TranscriptDoc['source'], language?: string) => void;
  generateCaptions: (replace?: boolean) => number;
  updateCaption: (id: string, patch: Partial<CaptionCue>) => void; removeCaption: (id: string) => void; addCaption: (atFrame?: number) => void;

  upsertShot: (shot: Shot) => void; removeShot: (id: string) => void;
  upsertNote: (note: ProductionNote) => void; removeNote: (id: string) => void;
  upsertCameraReport: (report: CameraReport) => void; removeCameraReport: (id: string) => void;

  addChatMessage: (message: { role: 'user' | 'assistant' | 'system'; content: string; actions?: string[] }) => void;
  clearChat: () => void;
  updateProjectSettings: (patch: Partial<Project['settings']>) => void;
  renameProject: (name: string) => void;

  updateExportSettings: (patch: Partial<ExportSettings>) => void;
  applyExportPreset: (presetName: string, settings: Partial<ExportSettings>) => void;
  queueRender: (override?: Partial<ExportSettings>, rangeOverride?: { startFrame: number; endFrame: number } | null) => Promise<RenderJob>;
  cancelRender: (jobId: string) => Promise<void>;
  removeRender: (jobId: string) => void;
  refreshAIConfig: () => Promise<void>;
  setAIConfig: (cfg: AIConfig) => void;
  refreshAutomationInfo: () => Promise<void>;
}

export type Store = UIState & Actions;

function normalizeProject(p: Project): Project {
  const fps = p.settings?.fps || 24;
  const tracks = p.tracks?.length ? p.tracks : DEFAULT_TRACKS;
  const mixer = p.mixer?.strips?.length ? p.mixer : defaultMixer(tracks);
  return {
    ...p, schemaVersion: 1, settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}), fps },
    bins: p.bins || [], media: p.media || [], tracks, clips: (p.clips || []).map(c => {
      const gradeNodes = c.gradeNodes?.length ? c.gradeNodes : [createGradeNode('Node 01', {}, 20, 40)];
      return { ...c, transform: { ...defaultTransform(), ...(c.transform || {}) }, opacity: c.opacity ?? 100, volume: c.volume ?? 0, fadeIn: c.fadeIn ?? 0, fadeOut: c.fadeOut ?? 0, speed: c.speed ?? 1, gradeNodes, activeGradeNodeId: c.activeGradeNodeId || gradeNodes[0].id };
    }),
    markers: p.markers || [], mixer, transcripts: p.transcripts || {}, captions: p.captions || [], gradeStills: p.gradeStills || [],
    shotList: p.shotList || [], notes: p.notes || [], cameraReports: p.cameraReports || [], aiHistory: p.aiHistory || [],
  };
}

function withUpdated(p: Project): Project { return { ...p, updatedAt: nowIso() }; }

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveSeq = 0;
const jobTimers = new Map<string, ReturnType<typeof setInterval>>();

function persistQueue(queue: RenderJob[]) {
  try { localStorage.setItem('resolve.renderQueue.v1', JSON.stringify(queue.slice(0, 30))); } catch { /* ignore */ }
}
function persistLayout(layout: LayoutState) { try { localStorage.setItem('resolve.layout.v1', JSON.stringify(layout)); } catch { /* ignore */ } }

export const useStore = create<Store>((set, get) => {
  const scheduleSave = (delay = 1300) => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void get().saveNow(); }, delay);
  };

  const pollJob = (jobId: string) => {
    if (jobTimers.has(jobId)) return;
    const timer = setInterval(async () => {
      try {
        const { job } = await api.getJob(jobId);
        const queue = get().renderQueue.map(j => j.id === jobId ? { ...j, ...job } : j);
        set({ renderQueue: queue }); persistQueue(queue);
        if (['Completed', 'Failed', 'Cancelled'].includes(job.status)) {
          clearInterval(timer); jobTimers.delete(jobId);
          if (job.status === 'Completed') get().toast(`Render complete: ${job.fileName}`, 'success', 'Deliver', () => get().setWorkspace('deliver'));
          if (job.status === 'Failed') get().toast(`Render failed: ${job.error || 'Unknown error'}`, 'error');
        }
      } catch (err) {
        clearInterval(timer); jobTimers.delete(jobId);
        const msg = (err as Error).message || '';
        if (/not found/i.test(msg)) {
          const queue = get().renderQueue.map(j => j.id === jobId && ['Queued', 'Rendering'].includes(j.status) ? { ...j, status: 'Failed' as const, error: 'The studio server restarted while this job was rendering. Submit it again.' } : j);
          set({ renderQueue: queue }); persistQueue(queue);
        }
      }
    }, 650);
    jobTimers.set(jobId, timer);
  };

  const recordHistory = (before: Project, label: string) => {
    void label;
    set(s => ({ past: [...s.past.slice(-39), before], future: [] }));
  };

  const selectionAfterProjectChange = (p: Project) => {
    const s = get(); const sel = s.selectedClipId && p.clips.some(c => c.id === s.selectedClipId) ? s.selectedClipId : null;
    const mediaOk = s.selectedMediaId && p.media.some(m => m.id === s.selectedMediaId) ? s.selectedMediaId : (p.media[0]?.id || null);
    const sourceOk = s.sourceMediaId && p.media.some(m => m.id === s.sourceMediaId) ? s.sourceMediaId : mediaOk;
    return { selectedClipId: sel, selectedClipIds: sel ? (s.selectedClipIds.includes(sel) ? s.selectedClipIds.filter(id => p.clips.some(c => c.id === id)) : [sel]) : [], selectedMediaId: mediaOk, sourceMediaId: sourceOk };
  };

  return {
    project: null, projects: [], workspace: 'edit', ready: false, loadingError: null, offlineMediaIds: [], luts: [],
    selectedClipId: null, selectedClipIds: [], hoveredClipId: null, selectedMediaId: null, selectedMediaIds: [], sourceMediaId: null,
    activeBin: 'all', mediaView: 'grid', mediaSort: 'name', mediaSearch: '',
    playhead: 0, isPlaying: false, loop: false, playbackRate: 1, inPoint: null, outPoint: null,
    sourceIn: 0, sourceOut: null, tool: 'select', snapping: true, linkedSelection: true, activeGradeNode: null,
    saveState: 'saved', lastSavedAt: null, saveError: null, toasts: [], modal: null, layout: loadLayout(),
    renderQueue: (() => { try { const q = JSON.parse(localStorage.getItem('resolve.renderQueue.v1') || '[]'); return Array.isArray(q) ? q : []; } catch { return []; } })(),
    exportSettings: { ...DEFAULT_EXPORT_SETTINGS, rangeMode: 'Entire Timeline' }, aiConfig: null, automationInfo: null,
    past: [], future: [], recentFiles: [], txnBefore: null, lastCoalesce: null,

    async bootstrap() {
      try {
        const [{ projects }, ai, auto, jobRes] = await Promise.all([api.listProjects(), api.getAIConfig().catch(() => ({ ai: null })), api.automationInfo().catch(() => null), api.listJobs().catch(() => null)]);
        const recent: string[] = (() => { try { return JSON.parse(localStorage.getItem('resolve.recent') || '[]'); } catch { return []; } })();
        const target = (recent.find(id => projects.some(p => p.id === id)) || projects[0]?.id) || null;
        // Render jobs live in server memory for the current server process. Replace the cached queue with the
        // server's list so a server restart never leaves stale jobs with dead Download / Render Log links.
        if (jobRes) { const serverJobs = jobRes.jobs || []; set({ renderQueue: serverJobs }); persistQueue(serverJobs); }
        set({ projects, aiConfig: ai.ai, automationInfo: auto, recentFiles: recent });
        if (target) await get().loadProject(target); else set({ ready: true });
        for (const j of get().renderQueue) if (['Queued', 'Rendering'].includes(j.status)) pollJob(j.id);
      } catch (err) {
        set({ ready: true, loadingError: (err as Error).message || 'Could not reach the studio server.' });
      }
    },
    async refreshProjects() { try { const { projects } = await api.listProjects(); set({ projects }); } catch { /* ignore */ } },
    async loadProject(id) {
      set({ loadingError: null, isPlaying: false });
      try {
        const { project: raw } = await api.getProject(id);
        const p = normalizeProject(raw);
        const recent = [p.id, ...get().recentFiles.filter(x => x !== p.id)].slice(0, 8);
        try { localStorage.setItem('resolve.recent', JSON.stringify(recent)); } catch { /* ignore */ }
        const firstVisual = p.clips.find(c => c.kind !== 'audio');
        const selClip = firstVisual || p.clips[0] || null;
        const firstMedia = (selClip?.mediaId ? p.media.find(m => m.id === selClip.mediaId) : null) || p.media.find(m => m.kind === 'video') || p.media[0] || null;
        const initialPlayhead = p.id === 'demo-first-light' ? 48 : 0;
        set({
          project: p, ready: true, selectedClipId: selClip?.id || null, selectedClipIds: selClip ? [selClip.id] : [],
          selectedMediaId: firstMedia?.id || null, selectedMediaIds: firstMedia ? [firstMedia.id] : [], sourceMediaId: firstMedia?.id || null,
          playhead: initialPlayhead, inPoint: null, outPoint: null, sourceIn: 0, sourceOut: null, past: [], future: [], txnBefore: null, lastCoalesce: null,
          activeGradeNode: selClip?.activeGradeNodeId || selClip?.gradeNodes[0]?.id || null, activeBin: 'all', mediaSearch: '',
          saveState: 'saved', lastSavedAt: p.updatedAt || null, saveError: null,
        });
        void get().refreshProjects();
        void get().refreshLuts();
        void get().checkOfflineMedia();
      } catch (err) { set({ ready: true, loadingError: (err as Error).message || 'Could not open the project.' }); }
    },
    async newProject(opts) {
      const { project } = await api.createProject(opts);
      await get().loadProject(project.id); set({ workspace: 'edit', modal: null });
      get().toast(`Created “${project.name}”. Import media to start editing.`, 'success');
    },
    async duplicateProject(id) {
      const { project } = await api.duplicateProject(id);
      await get().loadProject(project.id); get().toast(`Duplicated as “${project.name}”.`, 'success');
    },
    async deleteProject(id) {
      await api.deleteProject(id); await get().refreshProjects();
      if (get().project?.id === id) { const next = get().projects[0]; if (next) await get().loadProject(next.id); else set({ project: null, ready: true }); }
      get().toast('Project deleted.', 'info');
    },
    async saveNow() {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      const st = get(); const p = st.project; if (!p) return;
      const seq = ++saveSeq; set({ saveState: 'saving', saveError: null });
      try {
        const res = await api.saveProject(p.id, p);
        if (seq === saveSeq) {
          const cur = get().project;
          if (cur === p) set({ saveState: 'saved', lastSavedAt: res.updatedAt });
          else { set({ saveState: 'dirty' }); scheduleSave(900); }
          void get().refreshProjects();
        }
      } catch (err) { if (seq === saveSeq) set({ saveState: 'error', saveError: (err as Error).message || 'Save failed' }); }
    },
    async checkOfflineMedia() {
      const p = get().project; if (!p) { set({ offlineMediaIds: [] }); return; }
      try {
        const names = [...new Set(p.media.map(m => m.fileName).filter(Boolean) as string[])];
        if (!names.length) { set({ offlineMediaIds: [] }); return; }
        const { missing } = await api.mediaStatus(names);
        const ids = p.media.filter(m => missing.includes(m.fileName)).map(m => m.id);
        set({ offlineMediaIds: ids });
      } catch { /* status is advisory; keep the previous list */ }
    },
    async relinkMediaFile(mediaId, file) {
      const { item } = await api.relinkMedia(file);
      get().mutate('Relink Media', p => ({ ...p, media: p.media.map(m => m.id !== mediaId ? m : {
        ...m,
        fileName: item.fileName || m.fileName, url: item.url || m.url, thumbUrl: item.thumbUrl || m.thumbUrl, proxyUrl: item.proxyUrl, proxyStatus: item.proxyStatus || 'none',
        duration: item.duration ?? m.duration, width: item.width ?? m.width, height: item.height ?? m.height, fps: item.fps ?? m.fps, codec: item.codec || m.codec,
        size: item.size ?? m.size, hasAudio: item.hasAudio ?? m.hasAudio, audioCodec: item.audioCodec ?? m.audioCodec, sampleRate: item.sampleRate ?? m.sampleRate, channels: item.channels ?? m.channels,
      }) }));
      await get().checkOfflineMedia();
      get().toast(`Relinked “${file.name}”. The media is online again.`, 'success');
    },
    setModal(modal) { set({ modal }); },
    setWorkspace(ws) {
      const st = get(); if (st.isPlaying) set({ isPlaying: false });
      set({ workspace: ws, modal: null });
      try { localStorage.setItem('resolve.workspace', ws); } catch { /* ignore */ }
    },
    setLayout(patch) { const layout = { ...get().layout, ...patch }; set({ layout }); persistLayout(layout); },
    toast(message, kind = 'info', actionLabel, action) {
      const id = uid('toast'); set(s => ({ toasts: [...s.toasts.slice(-4), { id, message, kind, actionLabel, action }] }));
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 6500 : 4200);
    },
    appendToast(message, kind = 'info') { get().toast(message, kind); },
    dismissToast(id) { set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })); },

    mutate(label, recipe, coalesceKey) {
      const s = get(); const before = s.project; if (!before) return;
      const now = Date.now();
      let next: Project;
      try { next = recipe(before); } catch (err) { get().toast((err as Error).message, 'error'); return; }
      if (!next || next === before) return;
      const coalesce = !!coalesceKey && s.lastCoalesce?.key === coalesceKey && now - s.lastCoalesce.time < 900 && s.past.length > 0;
      const updated = withUpdated(next);
      set(st => ({
        project: updated, past: coalesce ? st.past : [...st.past.slice(-39), before], future: [], saveState: 'dirty', lastCoalesce: coalesceKey ? { key: coalesceKey, time: now } : null,
        ...selectionAfterProjectChange(updated),
      }));
      if (!coalesce) {
        const sel = get().selectedClipId; const c = sel ? getClip(updated, sel) : null;
        if (c) { const nodeOk = c.gradeNodes.some(n => n.id === get().activeGradeNode); if (!nodeOk) set({ activeGradeNode: c.activeGradeNodeId || c.gradeNodes[0]?.id || null }); }
      }
      void label;
      scheduleSave();
    },
    beginTxn() { const p = get().project; if (p) set({ txnBefore: p }); },
    liveMutate(recipe) {
      const s = get(); if (!s.project) return; let next: Project; try { next = recipe(s.project); } catch { return; } if (!next || next === s.project) return;
      const updated = withUpdated(next); set({ project: updated, saveState: 'dirty', ...selectionAfterProjectChange(updated) });
    },
    endTxn(label) {
      const s = get(); const before = s.txnBefore; if (!before) return;
      if (s.project && s.project !== before) { recordHistory(before, label); scheduleSave(); }
      set({ txnBefore: null }); void label;
    },
    undo() {
      const s = get(); if (!s.past.length || !s.project) return;
      const prev = s.past[s.past.length - 1]; const cur = s.project;
      set(st => ({ project: prev, past: st.past.slice(0, -1), future: [cur, ...st.future.slice(0, 39)], saveState: 'dirty', txnBefore: null, lastCoalesce: null, ...selectionAfterProjectChange(prev) }));
      const sel = get().selectedClipId; const c = sel ? getClip(prev, sel) : null; if (c) set({ activeGradeNode: c.activeGradeNodeId || c.gradeNodes[0]?.id || null });
      scheduleSave(500);
    },
    redo() {
      const s = get(); if (!s.future.length || !s.project) return;
      const next = s.future[0]; const cur = s.project;
      set(st => ({ project: next, past: [...st.past, cur], future: st.future.slice(1), saveState: 'dirty', txnBefore: null, lastCoalesce: null, ...selectionAfterProjectChange(next) }));
      const sel = get().selectedClipId; const c = sel ? getClip(next, sel) : null; if (c) set({ activeGradeNode: c.activeGradeNodeId || c.gradeNodes[0]?.id || null });
      scheduleSave(500);
    },

    setPlayhead(frame) { const s = get(); const end = s.project ? Math.max(timelineEnd(s.project), 1) : 0; set({ playhead: clamp(Math.round(frame), 0, Math.max(end, 0)) }); },
    play() {
      const s = get(); if (!s.project) return; const end = timelineEnd(s.project); if (end <= 0) { get().toast('The timeline is empty. Add media or a title first.', 'info'); return; }
      if (s.playhead >= end - 1) set({ playhead: 0 });
      set({ isPlaying: true });
    },
    pause() { set({ isPlaying: false }); },
    togglePlay() { if (get().isPlaying) get().pause(); else get().play(); },
    stop() { set({ isPlaying: false, playhead: get().inPoint ?? 0 }); },
    stepFrames(n) { set({ isPlaying: false, playhead: clamp(get().playhead + n, 0, Math.max(timelineEnd(get().project!), 0)) }); },
    setInPoint() { const p = get().playhead; set(s => ({ inPoint: p, outPoint: s.outPoint !== null && s.outPoint <= p ? null : s.outPoint })); },
    setOutPoint() { const p = get().playhead; set(s => ({ outPoint: p, inPoint: s.inPoint !== null && s.inPoint >= p ? null : s.inPoint })); },
    clearInOut() { set({ inPoint: null, outPoint: null }); },
    setPlaybackRate(r) { set({ playbackRate: clamp(r, 0.25, 4) }); },
    setLoop(v) { set({ loop: v }); },
    markSourceIn(sourceFrame) { const s = get(); const f = Math.max(0, Math.round(sourceFrame)); set({ sourceIn: clamp(f, 0, s.sourceOut !== null && s.sourceOut > f + 2 ? s.sourceOut - 2 : f), sourceOut: s.sourceOut !== null && s.sourceOut <= f ? null : s.sourceOut }); },
    markSourceOut(sourceFrame) { const s = get(); const f = Math.max(0, Math.round(sourceFrame)); set({ sourceOut: f > s.sourceIn + 2 ? f : s.sourceOut }); },
    clearSourceMarks() { set({ sourceIn: 0, sourceOut: null }); },

    selectClip(id, opts = {}) {
      const s = get(); if (!s.project) return;
      if (!id) { set({ selectedClipId: null, selectedClipIds: [], activeGradeNode: null }); return; }
      const clip = getClip(s.project, id); if (!clip) return;
      const current = s.selectedClipId;
      let ids: string[];
      if (opts.additive && current) {
        ids = s.selectedClipIds.includes(id) ? s.selectedClipIds.filter(x => x !== id) : [...s.selectedClipIds, id];
      } else {
        ids = [id];
        // Include linked partners (for example a video clip and its linked audio) in the selection.
        if (s.linkedSelection && clip.linkGroup) ids = s.project.clips.filter(c => c.linkGroup === clip.linkGroup).map(c => c.id);
      }
      const primary = ids.includes(id) ? id : (ids[0] || null);
      const target = primary ? getClip(s.project, primary) : null;
      let activeGradeNode = s.activeGradeNode;
      if (target) {
        const samePrimary = primary === current;
        if (!samePrimary || !target.gradeNodes.some(n => n.id === activeGradeNode)) activeGradeNode = target.activeGradeNodeId || target.gradeNodes[0]?.id || null;
      } else activeGradeNode = null;
      let playhead = s.playhead;
      if (opts.seek && target && (playhead < target.start || playhead >= clipEnd(target))) playhead = target.start + Math.max(0, Math.min(10, Math.floor(target.duration / 2)));
      set({ selectedClipId: primary, selectedClipIds: ids, playhead, activeGradeNode: activeGradeNode || null });
    },
    selectMedia(id, opts = {}) {
      const s = get(); if (!id) { set({ selectedMediaId: null, selectedMediaIds: [] }); return; }
      let ids: string[];
      if (opts.additive) ids = s.selectedMediaIds.includes(id) ? s.selectedMediaIds.filter(x => x !== id) : [...s.selectedMediaIds, id]; else ids = [id];
      const primary = ids.includes(id) ? id : (ids[ids.length - 1] || null);
      const next: Partial<UIState> = { selectedMediaId: primary, selectedMediaIds: ids };
      if (opts.showInSource !== false && primary) { if (s.sourceMediaId !== primary) { next.sourceMediaId = primary; next.sourceIn = 0; next.sourceOut = null; } }
      set(next as UIState);
    },
    setActiveBin(bin) { set({ activeBin: bin }); }, setMediaView(v) { set({ mediaView: v }); }, setMediaSort(sort) { set({ mediaSort: sort }); }, setMediaSearch(mediaSearch) { set({ mediaSearch }); },
    setTool(t) { set({ tool: t }); }, toggleSnap() { set(s => ({ snapping: !s.snapping })); }, toggleLinked() { set(s => ({ linkedSelection: !s.linkedSelection })); },

    addMediaToTimeline(mediaId, opts = {}) {
      const s = get(); if (!s.project) return; const media = s.project.media.find(m => m.id === mediaId); if (!media) return;
      const mode = opts.mode || 'overwrite'; const atFrame = opts.atFrame ?? s.playhead;
      const linkAudio = opts.linkAudio ?? true;
      let newIds: string[] = []; let startFrame = atFrame;
      let result = s.project;
      let chosenTrack = opts.trackId;
      if (mode === 'append') {
        const tracksToConsider = media.kind === 'audio' ? s.project.tracks.filter(t => t.kind === 'audio').map(t => t.id) : s.project.tracks.filter(t => ['V1', 'A1'].includes(t.name)).map(t => t.id);
        // Append after the furthest clip on V1 / audio tracks, or simply timeline end.
        const endTracks = media.kind === 'audio' ? Math.max(0, ...s.project.clips.filter(c => c.kind === 'audio').map(clipEnd)) : Math.max(0, ...s.project.clips.filter(c => c.trackId === 'V1' || (c.kind === 'audio' && c.trackId === 'A1')).map(clipEnd));
        const start = endTracks > 0 ? endTracks : timelineEnd(s.project);
        void tracksToConsider;
        const res = placeMediaOnTimeline(s.project, media, { atFrame: start, append: false, ripple: false, linkAudio, trackId: chosenTrack ?? (media.kind === 'audio' ? 'A1' : 'V1'), sourceIn: opts.sourceIn, durationFrames: opts.durationFrames });
        result = res.project; newIds = res.clipIds; startFrame = start;
      } else {
        const res = placeMediaOnTimeline(s.project, media, { atFrame, ripple: mode === 'insert', linkAudio, trackId: chosenTrack, sourceIn: opts.sourceIn, durationFrames: opts.durationFrames });
        result = res.project; newIds = res.clipIds; startFrame = atFrame;
      }
      if (!newIds.length) { get().toast('No matching track is available for this media.', 'warning'); return; }
      void startFrame;
      get().mutate(mode === 'insert' ? 'Smart Insert' : mode === 'append' ? 'Append to Timeline' : 'Overwrite Edit', () => result);
      const first = newIds[0];
      if (first) get().selectClip(first);
      get().toast(`${media.name} ${mode === 'append' ? 'appended' : mode === 'insert' ? 'inserted' : 'placed'} on the timeline.`, 'success');
    },
    appendSelectedToTimeline() { const id = get().sourceMediaId || get().selectedMediaId; if (id) get().addMediaToTimeline(id, { mode: 'append', sourceIn: get().sourceIn, durationFrames: get().sourceOut !== null ? Math.max(6, (get().sourceOut ?? 0) - get().sourceIn) : undefined }); },
    splitAtPlayhead(selectedOnly = false) {
      const s = get(); if (!s.project) return; const frame = s.playhead;
      const res = splitAtFrame(s.project, frame, selectedOnly && s.selectedClipId ? { onlyClipIds: s.selectedClipIds.length ? s.selectedClipIds : [s.selectedClipId] } : {});
      if (res === s.project) { get().toast('Move the playhead over a clip (away from its edges) to split.', 'info'); return; }
      get().mutate('Split Clip', () => res); get().toast(`Split at ${(frame / s.project.settings.fps).toFixed(2)} s.`, 'success');
    },
    splitClipAt(clipId, frame) {
      const s = get(); if (!s.project) return; const res = splitAtFrame(s.project, frame, { onlyClipIds: [clipId], linked: true });
      if (res === s.project) { get().toast('Cannot split that close to the clip edge.', 'warning'); return; }
      get().mutate('Blade Split', () => res);
    },
    deleteSelected(ripple = true) {
      const s = get(); if (!s.project) return; const ids = s.selectedClipIds.length ? s.selectedClipIds : (s.selectedClipId ? [s.selectedClipId] : []); if (!ids.length) { get().toast('Select a clip first.', 'info'); return; }
      const names = ids.length; get().mutate(ripple ? 'Ripple Delete' : 'Lift Clip', p => removeClips(p, ids, ripple));
      get().toast(`${names} clip${names > 1 ? 's' : ''} ${ripple ? 'ripple deleted' : 'lifted'}.`, 'info');
    },
    duplicateSelected() {
      const s = get(); if (!s.selectedClipId) return; const res = duplicateClip(s.project!, s.selectedClipId); if (res.clipId) { get().mutate('Duplicate Clip', () => res.project); get().selectClip(res.clipId); get().toast('Clip duplicated.', 'success'); }
    },
    moveClipTo(clipId, trackId, start) {
      const res = moveClip(get().project!, clipId, trackId, start, true, true);
      if (res.blocked) { get().toast(res.blocked, 'warning'); return; }
      if (res.project !== get().project) get().mutate('Move Clip', () => res.project);
    },
    trimClip(clipId, edge, newFrame, ripple = false) {
      const res = trimEdge(get().project!, clipId, edge, newFrame, ripple); if (res !== get().project) get().mutate(ripple ? 'Ripple Trim' : 'Trim Clip', () => res);
    },
    rollClip(clipId, side, boundary) { const res = rollEdge(get().project!, clipId, side, boundary); if (res !== get().project) get().mutate('Roll Edit', () => res); },
    slipSelected(delta) { const s = get(); if (!s.selectedClipId) return; const res = slipClip(s.project!, s.selectedClipId, delta); if (res !== s.project) get().mutate('Slip Clip', () => res); },
    slideSelected(newStart) { const s = get(); if (!s.selectedClipId) return; const res = slideClip(s.project!, s.selectedClipId, newStart); if (res !== s.project) get().mutate('Slide Clip', () => res); },
    updateClip(clipId, patch, coalesceKey) {
      get().mutate('Edit Clip', p => ({ ...p, clips: p.clips.map(c => c.id === clipId ? { ...c, ...patch } : c) }), coalesceKey || `clip:${clipId}:${Object.keys(patch).join(',')}`);
    },
    updateClipGrade(clipId, nodeId, patch, coalesceKey) {
      get().mutate('Color Grade', p => ({ ...p, clips: p.clips.map(c => c.id !== clipId ? c : { ...c, activeGradeNodeId: nodeId, gradeNodes: c.gradeNodes.map(n => n.id === nodeId ? { ...n, grade: { ...n.grade, ...patch, window: patch.window ? { ...n.grade.window, ...patch.window } : n.grade.window } } : n) }) }), coalesceKey || `grade:${clipId}:${nodeId}:${Object.keys(patch).join(',')}`);
    },
    addTitle(opts = {}) {
      const s = get(); if (!s.project) return; const res = addTitleClip(s.project, { ...opts, atFrame: opts.atFrame ?? s.playhead });
      if (!res.clipId) return; get().mutate('Add Title', () => res.project); get().selectClip(res.clipId); get().toast('Title added. Edit its text in the Inspector.', 'success');
    },
    addTransitionToSelected(type, placement, duration) {
      const s = get(); if (!s.selectedClipId) { get().toast('Select a clip first to add a transition.', 'info'); return; }
      get().mutate('Add Transition', p => addTransition(p, s.selectedClipId!, type, placement, duration)); get().toast(`${type} added at the ${placement === 'in' ? 'start' : 'end'} of the clip.`, 'success');
    },
    setSelectedTransition(placement, type) { get().addTransitionToSelected(type, placement); },
    clearSelectedTransition(placement) {
      const s = get(); if (!s.selectedClipId) return; get().mutate('Remove Transition', p => ({ ...p, clips: p.clips.map(c => c.id === s.selectedClipId ? { ...c, [placement === 'in' ? 'transitionIn' : 'transitionOut']: undefined } : c) }));
    },

    addGradeNode(clipId) {
      const s = get(); const clip = getClip(s.project!, clipId); if (!clip) return;
      const node = createGradeNode(`Node ${String(clip.gradeNodes.length + 1).padStart(2, '0')}`, {}, 20 + clip.gradeNodes.length * 90, 40);
      get().mutate('Add Color Node', p => ({ ...p, clips: p.clips.map(c => c.id === clipId ? { ...c, gradeNodes: [...c.gradeNodes, node], activeGradeNodeId: node.id } : c) }));
      set({ activeGradeNode: node.id });
    },
    removeGradeNode(clipId, nodeId) {
      get().mutate('Delete Color Node', p => ({ ...p, clips: p.clips.map(c => { if (c.id !== clipId || c.gradeNodes.length <= 1) return c; const nodes = c.gradeNodes.filter(n => n.id !== nodeId); return { ...c, gradeNodes: nodes, activeGradeNodeId: c.activeGradeNodeId === nodeId ? nodes[0].id : c.activeGradeNodeId }; }) }));
      const clip = getClip(get().project!, clipId); set({ activeGradeNode: clip?.activeGradeNodeId || clip?.gradeNodes[0]?.id || null });
    },
    setActiveGradeNode(nodeId) {
      const s = get(); const clip = s.selectedClipId ? getClip(s.project!, s.selectedClipId) : null;
      set({ activeGradeNode: nodeId });
      if (clip) get().liveMutate(p => ({ ...p, clips: p.clips.map(c => c.id === clip.id ? { ...c, activeGradeNodeId: nodeId } : c) }));
    },
    resetGradeNode(clipId, nodeId) {
      get().mutate('Reset Color Node', p => ({ ...p, clips: p.clips.map(c => c.id === clipId ? { ...c, gradeNodes: c.gradeNodes.map(n => n.id === nodeId ? { ...n, grade: defaultGrade() } : n) } : c) }));
    },
    applyLutToActive(lutId) {
      const s = get(); if (!s.selectedClipId) { get().toast('Select a clip first.', 'info'); return; }
      const clip = getClip(s.project!, s.selectedClipId); const nodeId = s.activeGradeNode || clip?.gradeNodes[0]?.id; if (!clip || !nodeId) return;
      const look = LUT_LOOKS.find(l => l.id === lutId); if (!look) return;
      get().mutate(`Apply ${look.name}`, p => ({ ...p, clips: p.clips.map(c => c.id !== clip.id ? c : { ...c, gradeNodes: c.gradeNodes.map(n => n.id === nodeId ? { ...n, grade: bakeLut(defaultGrade(), lutId) } : n) }) }));
      get().toast(`${look.name} applied to ${clip.name}.`, 'success');
    },
    async refreshLuts() {
      try {
        const { luts } = await api.listLuts(); set({ luts });
        const ids = new Set(luts.map(l => l.id));
        for (const c of get().project?.clips || []) for (const n of c.gradeNodes || []) { const id = lutIdFromRef(n.grade?.lut); if (id) ids.add(id); }
        await Promise.all([...ids].map(async id => { if (!getLut(id)) await get().loadLutData(id); }));
      } catch { /* keep the current library list */ }
    },
    async loadLutData(id) {
      if (getLut(id)) return true;
      try {
        const res = await api.getLutData(id);
        putLut({ id, name: res.lut.name, kind: res.lut.kind, size: res.lut.size, domainMin: [res.lut.domainMin[0] ?? 0, res.lut.domainMin[1] ?? 0, res.lut.domainMin[2] ?? 0], domainMax: [res.lut.domainMax[0] ?? 1, res.lut.domainMax[1] ?? 1, res.lut.domainMax[2] ?? 1], data: decodeLutFloats(res.data) });
        return true;
      } catch { return false; }
    },
    async importLutFile(file) {
      try {
        const { lut } = await api.uploadLut(file);
        await get().refreshLuts();
        get().toast(`Imported LUT “${lut.name}” (${lut.kind === '3d' ? `3D ${lut.size}³` : `1D ${lut.size}`}).`, 'success');
        return lut;
      } catch (err) { get().toast((err as Error).message || 'LUT import failed.', 'error'); return null; }
    },
    async applyUserLutToActive(lutId) {
      const s = get(); if (!s.selectedClipId) { get().toast('Select a clip first.', 'info'); return; }
      const clip = getClip(s.project!, s.selectedClipId); const nodeId = s.activeGradeNode || clip?.gradeNodes[0]?.id; if (!clip || !nodeId) return;
      const lut = s.luts.find(l => l.id === lutId); if (!lut) return;
      if (!(await get().loadLutData(lutId))) { get().toast(`Could not load LUT “${lut.name}” for the preview.`, 'error'); return; }
      get().updateClipGrade(clip.id, nodeId, { lut: `user:${lutId}` }, `grade:${clip.id}:${nodeId}:lut`);
      get().toast(`${lut.name} applied to ${clip.name}.`, 'success');
    },
    removeLutFromActive() {
      const s = get(); if (!s.selectedClipId) return;
      const clip = getClip(s.project!, s.selectedClipId); const nodeId = s.activeGradeNode || clip?.gradeNodes[0]?.id; if (!clip || !nodeId) return;
      get().updateClipGrade(clip.id, nodeId, { lut: 'none' }, `grade:${clip.id}:${nodeId}:lut`);
      get().toast('LUT removed from the active node.', 'info');
    },
    async deleteImportedLut(id) {
      const lut = get().luts.find(l => l.id === id);
      try {
        await api.deleteLut(id); dropLut(id); set(s => ({ luts: s.luts.filter(l => l.id !== id) }));
        let refs = 0; for (const c of get().project?.clips || []) for (const n of c.gradeNodes || []) if (n.grade?.lut === `user:${id}`) refs++;
        if (refs) get().toast(`Deleted “${lut?.name || id}”. ${refs} color node${refs === 1 ? '' : 's'} still reference it; remove the LUT link before exporting.`, 'warning');
        else get().toast(`Deleted LUT “${lut?.name || id}”.`, 'success');
      } catch (err) { get().toast((err as Error).message || 'Could not delete LUT.', 'error'); }
    },
    async exportActiveGradeLut(opts) {
      const s = get(); const project = s.project; if (!project) return false;
      if (!s.selectedClipId) { get().toast('Select a clip first.', 'info'); return false; }
      const clip = getClip(project, s.selectedClipId); const nodeId = s.activeGradeNode || clip?.gradeNodes[0]?.id; if (!clip || !nodeId) return false;
      const node = clip.gradeNodes.find(n => n.id === nodeId);
      try {
        const out = await api.exportGradeLut({ project, clipId: clip.id, nodeId, size: opts?.size || 33, title: `${clip.name} · ${node?.name || 'Grade'}` });
        const fileName = `${safeExportName(project.name)}_${safeExportName(clip.name)}_${safeExportName(node?.name || 'Grade')}_${out.size}.cube`;
        const blob = new Blob([out.content], { type: 'text/plain;charset=utf-8' }); const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        get().toast(`Exported “${fileName}” (3D ${out.size}³, ${Math.max(1, Math.round(out.bytes / 1024))} KB).`, 'success');
        return true;
      } catch (err) { get().toast((err as Error).message || 'Grade export failed.', 'error'); return false; }
    },
    captureGradeStill(name, thumbUrl) {
      const s = get(); if (!s.selectedClipId) return; const clip = getClip(s.project!, s.selectedClipId); if (!clip) return; const nodeId = s.activeGradeNode || clip.gradeNodes[0]?.id; const node = clip.gradeNodes.find(n => n.id === nodeId) || clip.gradeNodes[0];
      const still = { id: uid('still'), name: name || `Still ${s.project!.gradeStills.length + 1}`, thumbUrl, grade: structuredClone(node.grade), createdAt: nowIso(), clipName: clip.name };
      get().mutate('Capture Grade Still', p => ({ ...p, gradeStills: [still, ...p.gradeStills] })); get().toast(`Captured “${still.name}” to the Gallery.`, 'success');
    },
    applyGradeStill(stillId) {
      const s = get(); if (!s.selectedClipId) { get().toast('Select a clip to apply the still.', 'info'); return; }
      const still = s.project!.gradeStills.find(g => g.id === stillId); const clip = getClip(s.project!, s.selectedClipId); if (!still || !clip) return; const nodeId = s.activeGradeNode || clip.gradeNodes[0]?.id;
      get().mutate('Apply Grade Still', p => ({ ...p, clips: p.clips.map(c => c.id !== clip.id ? c : { ...c, gradeNodes: c.gradeNodes.map(n => n.id === nodeId ? { ...n, grade: { ...structuredClone(still.grade), lut: still.grade.lut || 'none' } } : n) }) }));
      get().toast(`Applied “${still.name}” to ${clip.name}.`, 'success');
    },
    removeGradeStill(stillId) { get().mutate('Remove Grade Still', p => ({ ...p, gradeStills: p.gradeStills.filter(g => g.id !== stillId) })); },

    ensureFusion(clipId) {
      const s = get(); const clip = getClip(s.project!, clipId); if (!clip) return createDefaultFusionComp();
      if (clip.fusion?.nodes?.length) return clip.fusion;
      const comp = createDefaultFusionComp();
      get().liveMutate(p => ({ ...p, clips: p.clips.map(c => c.id === clipId ? { ...c, fusion: comp } : c) }));
      scheduleSave();
      return comp;
    },
    updateFusion(clipId, updater, coalesceKey) {
      get().mutate('Fusion Node Graph', p => ({ ...p, clips: p.clips.map(c => c.id !== clipId ? c : { ...c, fusion: c.fusion ? updater(c.fusion) : updater(createDefaultFusionComp()) }) }), coalesceKey || `fusion:${clipId}:${Object.keys(get().project?.clips.find(c => c.id === clipId)?.fusion?.nodes[0]?.params || {}).join(',')}`);
    },

    addMarkerAt(frame, color = 'Orange', name = '', note = '', source = 'user') {
      const s = get(); if (!s.project) return; const f = Math.max(0, Math.round(frame));
      get().mutate('Add Marker', p => addMarker(p, f, color, name || `Marker ${p.markers.length + 1}`, note, source)); get().toast(`Marker added at ${(f / s.project.settings.fps).toFixed(2)} s.`, 'success');
    },
    removeMarkerById(id) { get().mutate('Remove Marker', p => removeMarker(p, id)); get().toast('Marker removed.', 'info'); },
    updateMarker(id, patch) { get().mutate('Edit Marker', p => ({ ...p, markers: p.markers.map(m => m.id === id ? { ...m, ...patch } : m) }), `marker:${id}:${Object.keys(patch).join(',')}`); },

    updateStrip(stripId, patch, coalesceKey) {
      get().mutate('Mixer Change', p => ({ ...p, mixer: { ...p.mixer, strips: p.mixer.strips.map(s => s.id === stripId ? { ...s, ...patch } : s) } }), coalesceKey || `strip:${stripId}:${Object.keys(patch).join(',')}`);
    },
    updateEqBand(stripId, bandIndex, patch, coalesceKey) {
      get().mutate('EQ Change', p => ({ ...p, mixer: { ...p.mixer, strips: p.mixer.strips.map(s => s.id !== stripId ? s : { ...s, eqBands: s.eqBands.map((b, i) => i === bandIndex ? { ...b, ...patch } : b) }) } }), coalesceKey || `eq:${stripId}:${bandIndex}:${Object.keys(patch).join(',')}`);
    },
    updateMaster(patch, coalesceKey) { get().mutate('Master Change', p => ({ ...p, mixer: { ...p.mixer, master: { ...p.mixer.master, ...patch } } }), coalesceKey || `master:${Object.keys(patch).join(',')}`); },

    setTranscript(mediaId, doc) { get().mutate('Update Transcript', p => ({ ...p, transcripts: { ...p.transcripts, [mediaId]: doc } })); },
    setTranscriptSegments(mediaId, segments, source, language = 'English') {
      const doc: TranscriptDoc = { mediaId, language, segments, source, updatedAt: nowIso() };
      get().setTranscript(mediaId, doc);
    },
    generateCaptions(replace = true) {
      const s = get(); if (!s.project) return 0; const fps = s.project.settings.fps; const cues: CaptionCue[] = [];
      const videoClips = s.project.clips.filter(c => c.kind === 'video').sort((a, b) => a.start - b.start);
      for (const clip of videoClips) {
        const doc = s.project.transcripts[clip.mediaId || '']; if (!doc?.segments?.length) continue;
        for (const seg of doc.segments) {
          const srcStart = Math.round(seg.start * fps); const srcEnd = Math.round(seg.end * fps);
          if (srcEnd <= clip.sourceIn || srcStart >= clip.sourceIn + Math.round(clip.duration * clip.speed)) continue;
          const cs = clip.start + Math.round((Math.max(srcStart, clip.sourceIn) - clip.sourceIn) / Math.max(clip.speed, 0.01));
          const ce = clip.start + Math.round((Math.min(srcEnd, clip.sourceIn + clip.duration * clip.speed) - clip.sourceIn) / Math.max(clip.speed, 0.01));
          if (ce - cs < 8 || !seg.text.trim()) continue;
          cues.push({ id: uid('cue'), start: cs, end: Math.min(ce, clipEnd(clip)), text: seg.text.trim(), enabled: true });
        }
      }
      cues.sort((a, b) => a.start - b.start);
      if (!cues.length) { get().toast('No transcript segments cover video clips on the timeline. Transcribe a clip first.', 'info'); return 0; }
      get().mutate('Generate Captions', p => ({ ...p, captions: replace ? cues : [...p.captions, ...cues] }));
      get().toast(`${cues.length} subtitle cue${cues.length > 1 ? 's' : ''} generated from transcripts.`, 'success');
      return cues.length;
    },
    updateCaption(id, patch) { get().mutate('Edit Caption', p => ({ ...p, captions: p.captions.map(c => c.id === id ? { ...c, ...patch } : c) }), `caption:${id}:${Object.keys(patch).join(',')}`); },
    removeCaption(id) { get().mutate('Delete Caption', p => ({ ...p, captions: p.captions.filter(c => c.id !== id) })); },
    addCaption(atFrame) {
      const s = get(); if (!s.project) return; const fps = s.project.settings.fps; const start = atFrame ?? s.playhead;
      const cue: CaptionCue = { id: uid('cue'), start, end: start + secToFrames(2.5, fps), text: 'New subtitle', enabled: true };
      get().mutate('Add Caption', p => ({ ...p, captions: [...p.captions, cue].sort((a, b) => a.start - b.start) }));
    },

    upsertShot(shot) { get().mutate('Update Shot List', p => ({ ...p, shotList: p.shotList.some(s => s.id === shot.id) ? p.shotList.map(s => s.id === shot.id ? shot : s) : [...p.shotList, shot] }), `shot:${shot.id}`); },
    removeShot(id) { get().mutate('Remove Shot', p => ({ ...p, shotList: p.shotList.filter(s => s.id !== id) })); },
    upsertNote(note) { get().mutate('Update Production Note', p => ({ ...p, notes: p.notes.some(n => n.id === note.id) ? p.notes.map(n => n.id === note.id ? note : n) : [note, ...p.notes] }), `note:${note.id}`); },
    removeNote(id) { get().mutate('Remove Production Note', p => ({ ...p, notes: p.notes.filter(n => n.id !== id) })); },
    upsertCameraReport(report) { get().mutate('Update Camera Report', p => ({ ...p, cameraReports: p.cameraReports.some(c => c.id === report.id) ? p.cameraReports.map(c => c.id === report.id ? report : c) : [...p.cameraReports, report] }), `report:${report.id}`); },
    removeCameraReport(id) { get().mutate('Remove Camera Report', p => ({ ...p, cameraReports: p.cameraReports.filter(c => c.id !== id) })); },

    addChatMessage(message) {
      const msg = { id: uid('msg'), role: message.role, content: message.content, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), actions: message.actions };
      get().liveMutate(p => ({ ...p, aiHistory: [...p.aiHistory.slice(-60), msg] })); scheduleSave(800);
    },
    clearChat() { get().mutate('Clear AI Chat', p => ({ ...p, aiHistory: [] })); },
    updateProjectSettings(patch) { get().mutate('Project Settings', p => ({ ...p, settings: { ...p.settings, ...patch } }), `settings:${Object.keys(patch).join(',')}`); },
    renameProject(name) { const n = name.trim(); if (!n) return; get().mutate('Rename Project', p => ({ ...p, name: n })); },

    updateExportSettings(patch) { set(s => ({ exportSettings: { ...s.exportSettings, ...patch } })); },
    applyExportPreset(presetName, settings) { set(s => ({ exportSettings: { ...s.exportSettings, ...settings, presetName, fileName: s.exportSettings.fileName } })); },
    async queueRender(override, rangeOverride) {
      const s = get(); if (!s.project) throw new Error('No project is open.');
      const settings: ExportSettings = { ...s.exportSettings, ...(override || {}) };
      let range: { startFrame: number; endFrame: number } | null = null;
      if (rangeOverride) range = rangeOverride;
      else if (settings.rangeMode === 'In to Out') {
        if (s.inPoint === null || s.outPoint === null || s.outPoint <= s.inPoint) throw new Error('Set both In and Out points on the timeline, or switch Range to “Entire Timeline”.');
        range = { startFrame: s.inPoint, endFrame: s.outPoint };
      }
      if (settings.format === 'wav' || settings.format === 'mp3') { settings.exportVideo = false; settings.exportAudio = true; }
      const { job } = await api.render(s.project, settings, range);
      const queue = [job, ...get().renderQueue].slice(0, 30);
      set({ renderQueue: queue }); persistQueue(queue); pollJob(job.id);
      return job;
    },
    async cancelRender(jobId) {
      try { await api.cancelJob(jobId); } catch { /* ignore */ }
      const queue = get().renderQueue.map(j => j.id === jobId ? { ...j, status: 'Cancelled' as const, progress: Math.min(j.progress, 99) } : j); set({ renderQueue: queue }); persistQueue(queue);
      const t = jobTimers.get(jobId); if (t) { clearInterval(t); jobTimers.delete(jobId); }
      get().toast('Render cancelled.', 'info');
    },
    removeRender(jobId) { const queue = get().renderQueue.filter(j => j.id !== jobId); set({ renderQueue: queue }); persistQueue(queue); },
    async refreshAIConfig() { try { const { ai } = await api.getAIConfig(); set({ aiConfig: ai }); } catch { /* ignore */ } },
    setAIConfig(cfg) { set({ aiConfig: cfg }); },
    async refreshAutomationInfo() { try { const info = await api.automationInfo(); set({ automationInfo: info }); } catch { /* ignore */ } },
  };
});

export function currentProject(): Project { const p = useStore.getState().project; if (!p) throw new Error('No project open'); return p; }

export function titlePresetFor(styleId: TitleStyle['styleId']) { return titleStylePreset(styleId); }
