import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildDemoProject } from './demo.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
export const PROXIES_DIR = path.join(DATA_DIR, 'proxies');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
export const LUTS_DIR = path.join(DATA_DIR, 'luts');
const MAX_BACKUPS = 15; const BACKUP_INTERVAL_MS = 45000;

export function ensureDirs() {
  for (const d of [DATA_DIR, PROJECTS_DIR, MEDIA_DIR, THUMBS_DIR, PROXIES_DIR, EXPORTS_DIR, TMP_DIR, BACKUPS_DIR, LUTS_DIR]) fs.mkdirSync(d, { recursive: true });
}

export function ensureDemo() {
  ensureDirs();
  const marker = path.join(DATA_DIR, '.seeded');
  const needAssets = !fs.existsSync(path.join(MEDIA_DIR, 'A001_C003_ridge_first_light.mp4')) || !fs.existsSync(path.join(THUMBS_DIR, 'ridge.jpg'));
  if (needAssets) {
    try { execFileSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'setup-demo.mjs')], { stdio: 'ignore', timeout: 240000 }); }
    catch (err) { console.error('Demo asset setup failed:', err.message); }
  }
  const demoFile = path.join(PROJECTS_DIR, 'demo-first-light.json');
  if (!fs.existsSync(marker) && !fs.existsSync(demoFile)) {
    const demo = buildDemoProject(MEDIA_DIR);
    fs.writeFileSync(demoFile, JSON.stringify(demo, null, 2));
  }
  if (!fs.existsSync(marker)) fs.writeFileSync(marker, new Date().toISOString());
}

const projectFile = (id) => path.join(PROJECTS_DIR, `${String(id).replace(/[^a-zA-Z0-9_\-]/g, '')}.json`);

export function listProjects() {
  ensureDirs();
  const out = [];
  for (const f of fs.readdirSync(PROJECTS_DIR).filter(f => f.endsWith('.json'))) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, f), 'utf8'));
      const firstV1 = p.clips?.find(c => c.trackId === 'V1');
      const m = p.media?.find(x => x.id === firstV1?.mediaId) || p.media?.find(x => x.kind === 'video');
      out.push({ id: p.id, name: p.name, updatedAt: p.updatedAt || p.createdAt, clipCount: p.clips?.length || 0, mediaCount: p.media?.length || 0, width: p.settings?.width || 1920, height: p.settings?.height || 1080, fps: p.settings?.fps || 24, thumbUrl: m?.thumbUrl });
    } catch { /* skip corrupt file */ }
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function backupDir(id) { const dir = path.join(BACKUPS_DIR, String(id).replace(/[^a-zA-Z0-9_\-]/g, '')); fs.mkdirSync(dir, { recursive: true }); return dir; }
function pruneBackups(dir) {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  while (files.length > MAX_BACKUPS) { const old = files.shift(); try { fs.rmSync(path.join(dir, old), { force: true }); } catch { /* ignore */ } }
}
/** Saves a timestamped backup of the current file. Throttled so autosave does not churn history. */
export function backupProject(id, { force = false } = {}) {
  const f = projectFile(id); if (!fs.existsSync(f)) return null;
  const dir = backupDir(id);
  const existing = fs.readdirSync(dir).filter(x => x.endsWith('.json')).sort();
  const newest = existing[existing.length - 1];
  if (newest && !force) { try { const age = Date.now() - fs.statSync(path.join(dir, newest)).mtimeMs; if (age < BACKUP_INTERVAL_MS) return null; } catch { /* ignore */ } }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, `v_${stamp}.json`);
  try { fs.copyFileSync(f, target); pruneBackups(dir); return path.basename(target); } catch { return null; }
}
export function listBackups(id) {
  const dir = path.join(BACKUPS_DIR, String(id).replace(/[^a-zA-Z0-9_\-]/g, ''));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().reverse().map(file => {
    try {
      const full = path.join(dir, file); const p = JSON.parse(fs.readFileSync(full, 'utf8')); const st = fs.statSync(full);
      return { file, savedAt: p.updatedAt || st.mtime.toISOString(), size: st.size, name: p.name || '', clipCount: p.clips?.length || 0, mediaCount: p.media?.length || 0 };
    } catch { return null; }
  }).filter(Boolean);
}
export function restoreBackup(id, file) {
  const cleanId = String(id).replace(/[^a-zA-Z0-9_\-]/g, ''); const safeFile = path.basename(String(file || ''));
  if (String(file ?? '') !== safeFile || !/^[a-zA-Z0-9_\-.]+\.json$/.test(safeFile)) throw Object.assign(new Error('Invalid backup file name.'), { status: 400 });
  const full = path.join(BACKUPS_DIR, cleanId, safeFile); if (!fs.existsSync(full)) throw Object.assign(new Error('Backup not found.'), { status: 404 });
  const p = JSON.parse(fs.readFileSync(full, 'utf8'));
  // Always keep the state that is being replaced, even if a recent backup would be throttled.
  try { backupProject(cleanId, { force: true }); } catch { /* backup failure must not block restore */ }
  return writeProject(cleanId, p);
}

export function readProject(id) {
  const f = projectFile(id);
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch (err) {
    // Crash recovery: the project file is unreadable. Restore the newest valid backup.
    const dir = path.join(BACKUPS_DIR, String(id).replace(/[^a-zA-Z0-9_\-]/g, ''));
    const candidates = fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => x.endsWith('.json')).sort().reverse() : [];
    for (const file of candidates) {
      try {
        const recovered = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        console.error(`[projects] ${id}.json is corrupt (${err.message}); recovered from backup ${file}.`);
        try { fs.copyFileSync(f, `${f}.corrupt-${Date.now()}`); } catch { /* ignore */ }
        return writeProject(id, recovered);
      } catch { /* try next backup */ }
    }
    throw new Error(`Project file ${id}.json is corrupt and no valid backup exists.`);
  }
}

export function writeProject(id, project) {
  ensureDirs();
  const cleanId = String(id).replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!cleanId) throw new Error('Invalid project id');
  const next = { ...project, id: cleanId, updatedAt: new Date().toISOString() };
  const f = projectFile(cleanId); const tmp = `${f}.tmp`;
  // Timestamped backup of the previous version before replacing it.
  if (fs.existsSync(f)) { try { backupProject(cleanId); } catch { /* backup failure must not block save */ } }
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, f);
  return next;
}

export function deleteProject(id) {
  const f = projectFile(id); if (!fs.existsSync(f)) return false;
  if (id === 'demo-first-light') return false;
  fs.rmSync(f, { force: true });
  return true;
}

function makeMixer(tracks) {
  const strip = (trackId, name, color, faderDb) => ({
    id: `strip_${trackId}`, trackId, name, color, faderDb, pan: 0, muted: false, solo: false, eqEnabled: true,
    eqBands: [{ freq: 100, gain: 0, q: 0.9 }, { freq: 800, gain: 0, q: 1.0 }, { freq: 3500, gain: 0, q: 1.2 }, { freq: 10000, gain: 0, q: 0.8 }],
    compEnabled: false, threshold: -18, ratio: 3, attack: 10, release: 160, makeup: 0, output: 'Main',
  });
  const a = tracks.filter(t => t.kind === 'audio');
  return { strips: a.map((t, i) => strip(t.id, t.label, t.color, 0)), master: { faderDb: 0, muted: false, limiter: true }, busName: 'Main 1' };
}

export function buildBlankProject({ name = 'Untitled Project', fps = 24, width = 1920, height = 1080 } = {}) {
  const id = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const tracks = [
    { id: 'V3', name: 'V3', label: 'Titles & Graphics', kind: 'video', color: '#5b7fc7' },
    { id: 'V2', name: 'V2', label: 'Titles / B-Roll', kind: 'video', color: '#4f95bd' },
    { id: 'V1', name: 'V1', label: 'Picture', kind: 'video', color: '#3b82b8' },
    { id: 'A1', name: 'A1', label: 'Dialogue', kind: 'audio', color: '#3a9d7a' },
    { id: 'A2', name: 'A2', label: 'Music', kind: 'audio', color: '#3a8f9d' },
    { id: 'A3', name: 'A3', label: 'SFX', kind: 'audio', color: '#b5873f' },
    { id: 'A4', name: 'A4', label: 'Ambience', kind: 'audio', color: '#8a6bbd' },
  ];
  const now = new Date().toISOString();
  return {
    schemaVersion: 1, id, name, createdAt: now, updatedAt: now,
    settings: { width, height, fps, colorScience: 'DaVinci YRGB', workingSpace: 'Rec.709 Gamma 2.4', timelineResolution: `${width} × ${height}`, previewQuality: 'Full', proxyEnabled: true, proxyResolution: 'Half', optimizedMedia: false, lutFolder: 'Resolve LUTs', audioSampleRate: 48000, audioBitDepth: 24 },
    bins: [{ id: 'bin_1', name: '01 · Footage', color: '#3b82b8', parentId: null }],
    media: [], tracks, clips: [], markers: [], mixer: makeMixer(tracks), transcripts: {}, captions: [], gradeStills: [], shotList: [], notes: [], cameraReports: [],
    aiHistory: [{ id: 'ai_welcome', role: 'assistant', content: 'New project created. Import media, then ask me to assemble, trim, title, grade or deliver it.', time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }],
  };
}

export function createProject(opts) {
  const p = buildBlankProject(opts || {});
  return writeProject(p.id, p);
}

export function duplicateProject(id) {
  const src = readProject(id); if (!src) return null;
  const copy = structuredClone(src);
  copy.id = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  copy.name = `${src.name} — Copy`; copy.createdAt = new Date().toISOString(); copy.updatedAt = copy.createdAt;
  return writeProject(copy.id, copy);
}
