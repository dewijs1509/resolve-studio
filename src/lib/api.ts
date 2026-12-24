import type { AIConfig, AutomationResult, ExportedGradeLut, ExportSettings, LoudnessResult, LutMeta, MediaItem, Project, ProjectBackup, ProjectSummary, RenderJob } from '../types';

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`); (err as Error & { status?: number }).status = res.status; throw err; }
  return data as T;
}

export const api = {
  health: () => jsonFetch<{ ok: boolean; ffmpeg: string; platform: string; arch: string; node: string; version: string; dataDir: string; capabilities: Record<string, boolean> }>('/api/health'),
  listProjects: () => jsonFetch<{ projects: ProjectSummary[] }>('/api/projects'),
  getProject: (id: string) => jsonFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`),
  saveProject: (id: string, project: Project) => jsonFetch<{ ok: boolean; updatedAt: string }>(`/api/projects/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ project }) }),
  createProject: (opts: { name: string; fps: number; width: number; height: number }) => jsonFetch<{ project: Project }>('/api/projects', { method: 'POST', body: JSON.stringify(opts) }),
  deleteProject: (id: string) => jsonFetch<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  duplicateProject: (id: string) => jsonFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  listBackups: (id: string) => jsonFetch<{ backups: ProjectBackup[] }>(`/api/projects/${encodeURIComponent(id)}/backups`),
  createBackup: (id: string) => jsonFetch<{ file: string | null; backups: ProjectBackup[] }>(`/api/projects/${encodeURIComponent(id)}/backups`, { method: 'POST' }),
  restoreBackup: (id: string, file: string) => jsonFetch<{ ok: boolean; project: Project; updatedAt: string }>(`/api/projects/${encodeURIComponent(id)}/backups/restore`, { method: 'POST', body: JSON.stringify({ file }) }),

  mediaStatus: (fileNames: string[]) => jsonFetch<{ missing: string[]; checked: number }>('/api/media/status', { method: 'POST', body: JSON.stringify({ fileNames }) }),
  relinkMedia: async (file: File): Promise<{ item: Partial<MediaItem> }> => {
    const form = new FormData(); form.append('file', file, file.name);
    const res = await fetch('/api/media/relink', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error || `Relink upload failed (${res.status})`);
    return data as { item: Partial<MediaItem> };
  },

  interchange: (kind: 'srt' | 'vtt' | 'edl' | 'fcpxml', project: Project) => jsonFetch<{ fileName: string; mime: string; content: string }>('/api/interchange', { method: 'POST', body: JSON.stringify({ kind, project }) }),
  loudness: (project: Project, range: { startFrame: number; endFrame: number } | null) => jsonFetch<{ loudness: LoudnessResult }>('/api/analysis/loudness', { method: 'POST', body: JSON.stringify({ project, range }) }),
  jobLogUrl: (id: string) => `/api/export/jobs/${encodeURIComponent(id)}/log`,

  listLuts: () => jsonFetch<{ luts: LutMeta[] }>('/api/luts'),
  uploadLut: async (file: File): Promise<{ lut: LutMeta }> => {
    const form = new FormData(); form.append('file', file, file.name);
    const res = await fetch('/api/luts', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error || `LUT import failed (${res.status})`);
    return data as { lut: LutMeta };
  },
  getLutData: (id: string) => jsonFetch<{ lut: LutMeta; data: string; encoding: string }>(`/api/luts/${encodeURIComponent(id)}`),
  deleteLut: (id: string) => jsonFetch<{ ok: boolean }>(`/api/luts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  exportGradeLut: (input: { project: Project; clipId: string; nodeId?: string | null; size?: number; title?: string }) => jsonFetch<ExportedGradeLut>('/api/luts/export-grade', { method: 'POST', body: JSON.stringify(input) }),

  uploadFiles: (files: File[], onProgress?: (pct: number) => void): Promise<{ items: Array<Partial<MediaItem> & { error?: string; originalName?: string }> }> => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); xhr.open('POST', '/api/media/upload'); xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round(e.loaded / e.total * 100)); };
    xhr.onload = () => { const data = xhr.response || {}; if (xhr.status >= 200 && xhr.status < 300) resolve(data); else reject(new Error(data.error || `Upload failed (${xhr.status})`)); };
    xhr.onerror = () => reject(new Error('Upload failed. Check the studio server connection.'));
    const form = new FormData(); for (const f of files) form.append('files', f, f.name); xhr.send(form);
  }),

  render: (project: Project, settings: ExportSettings, range: { startFrame: number; endFrame: number } | null) => jsonFetch<{ job: RenderJob }>('/api/export', { method: 'POST', body: JSON.stringify({ project, projectId: project.id, settings, range }) }),
  getJob: (id: string) => jsonFetch<{ job: RenderJob }>(`/api/export/jobs/${encodeURIComponent(id)}`),
  listJobs: () => jsonFetch<{ jobs: RenderJob[] }>('/api/export/jobs'),
  cancelJob: (id: string) => jsonFetch<{ ok: boolean }>(`/api/export/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getAIConfig: () => jsonFetch<{ ai: AIConfig }>('/api/settings/ai'),
  updateAIConfig: (input: { provider: string; baseUrl?: string; model?: string; apiKey?: string; transcriptionModel?: string; clearKey?: boolean }) => jsonFetch<{ ai: AIConfig }>('/api/settings/ai', { method: 'PUT', body: JSON.stringify(input) }),
  testAI: (input?: Record<string, unknown>) => jsonFetch<{ ok: boolean; reply: string; model: string; provider: string; latencyMs: number }>('/api/ai/test', { method: 'POST', body: JSON.stringify(input || {}) }),
  aiChat: (messages: Array<{ role: string; content: string }>) => jsonFetch<{ reply: string; provider: string; model: string }>('/api/ai/chat', { method: 'POST', body: JSON.stringify({ messages }) }),
  transcribe: (fileName: string, language?: string) => jsonFetch<{ segments: Array<{ id: string; start: number; end: number; text: string; speaker?: string }>; language: string; provider: string; model: string }>('/api/ai/transcribe', { method: 'POST', body: JSON.stringify({ fileName, language }) }),

  automationInfo: () => jsonFetch<{ enabled: boolean; pending: number; tokenTail: string }>('/api/automation/info'),
  automationPoll: () => jsonFetch<{ commands: Array<{ id: string; type: string; params: Record<string, unknown>; source?: string }> }>('/api/automation/poll'),
  automationResult: (result: AutomationResult) => jsonFetch<{ received: boolean }>('/api/automation/result', { method: 'POST', body: JSON.stringify(result) }),
  automationCommands: () => jsonFetch<{ commands: Array<{ type: string; description: string; params: Record<string, unknown> }> }>('/api/automation/commands'),
};
