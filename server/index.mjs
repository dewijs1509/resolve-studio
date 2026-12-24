import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ensureDirs, ensureDemo, listProjects, readProject, writeProject, deleteProject, createProject, duplicateProject,
  listBackups, restoreBackup, backupProject,
  MEDIA_DIR, THUMBS_DIR, PROXIES_DIR, EXPORTS_DIR, TMP_DIR, ROOT_DIR,
} from './projects.mjs';
import { upload, importUploadedFiles, importUploadedFile, missingMediaFiles, systemInfo } from './media.mjs';
import { startRenderJob, getJob, listJobs, cancelJob, analyzeLoudness, jobLogText, exportGradeCube } from './exporter.mjs';
import { listLuts, saveLut, readLutData, deleteLut } from './luts.mjs';
import { buildInterchange } from './interchange.mjs';
import { publicAIConfig, updateAIConfig, loadSettings } from './settings.mjs';
import { testProvider, aiChat, transcribeAudio } from './ai.mjs';
import { COMMAND_CATALOG, automationInfo, enqueueAutomation, pollAutomation, completeAutomation, checkAutomationToken } from './automation.mjs';

ensureDemo();
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';
app.disable('x-powered-by');
app.use(express.json({ limit: '64mb' }));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch(err => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) console.error('[api]', req.method, req.path, err);
  res.status(status).json({ error: err.message || 'Server error' });
});

// ---- Static media assets ----
for (const [url, dir] of [['/assets/media', MEDIA_DIR], ['/assets/thumbs', THUMBS_DIR], ['/assets/proxies', PROXIES_DIR], ['/assets/exports', EXPORTS_DIR]]) {
  app.use(url, express.static(dir, { fallthrough: false, maxAge: '1h', setHeaders: (res, fp) => { if (url === '/assets/exports') res.setHeader('Cache-Control', 'no-store'); void fp; } }));
}

// ---- System & projects ----
app.get('/api/health', wrap(async (_req, res) => { res.json({ ok: true, ...systemInfo(), projects: listProjects().length, version: PKG.version }); }));
app.get('/api/projects', wrap(async (_req, res) => res.json({ projects: listProjects() })));
app.post('/api/projects', wrap(async (req, res) => {
  const { name, fps, width, height } = req.body || {};
  const p = createProject({ name: String(name || 'Untitled Project').slice(0, 80), fps: [24, 25, 30, 50, 60].includes(Number(fps)) ? Number(fps) : 24, width: Math.max(320, Number(width) || 1920), height: Math.max(240, Number(height) || 1080) });
  res.status(201).json({ project: p });
}));
app.get('/api/projects/:id', wrap(async (req, res) => {
  const p = readProject(req.params.id); if (!p) return res.status(404).json({ error: 'Project not found.' });
  res.json({ project: p });
}));
app.put('/api/projects/:id', wrap(async (req, res) => {
  const p = req.body?.project || req.body; if (!p || !p.name) return res.status(400).json({ error: 'Invalid project document.' });
  const saved = writeProject(req.params.id, p); res.json({ ok: true, updatedAt: saved.updatedAt });
}));
app.delete('/api/projects/:id', wrap(async (req, res) => {
  if (req.params.id === 'demo-first-light') return res.status(400).json({ error: 'The demo project is protected. Duplicate it to start a new cut.' });
  res.json({ ok: deleteProject(req.params.id) });
}));
app.post('/api/projects/:id/duplicate', wrap(async (req, res) => {
  const p = duplicateProject(req.params.id); if (!p) return res.status(404).json({ error: 'Project not found.' });
  res.status(201).json({ project: p });
}));
// ---- Project backups / version history ----
app.get('/api/projects/:id/backups', wrap(async (req, res) => {
  if (!readProject(req.params.id)) return res.status(404).json({ error: 'Project not found.' });
  res.json({ backups: listBackups(req.params.id) });
}));
app.post('/api/projects/:id/backups', wrap(async (req, res) => {
  if (!readProject(req.params.id)) return res.status(404).json({ error: 'Project not found.' });
  const file = backupProject(req.params.id, { force: true });
  res.status(201).json({ file, backups: listBackups(req.params.id) });
}));
app.post('/api/projects/:id/backups/restore', wrap(async (req, res) => {
  const p = restoreBackup(req.params.id, req.body?.file);
  res.json({ ok: true, project: p, updatedAt: p.updatedAt });
}));

// ---- Media upload / probing ----
app.post('/api/media/upload', (req, res, next) => upload.array('files', 20)(req, res, (err) => { if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than the 4 GB upload limit.' : err.message }); next(); }), wrap(async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'No files received.' });
  const items = await importUploadedFiles(req.files);
  res.json({ items });
}));

// ---- Media availability (offline detection) and relink ----
app.post('/api/media/status', wrap(async (req, res) => {
  const names = Array.isArray(req.body?.fileNames) ? req.body.fileNames : [];
  res.json({ missing: missingMediaFiles(names), checked: names.length });
}));
app.post('/api/media/relink', (req, res, next) => upload.single('file')(req, res, (err) => { if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than the 4 GB upload limit.' : err.message }); next(); }), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No replacement file received.' });
  try { const item = await importUploadedFile(req.file); res.json({ item }); }
  catch (err) { try { fs.rmSync(req.file.path, { force: true }); } catch { /* ignore */ } throw err; }
}));

// ---- Timeline interchange (SRT / VTT / EDL / FCPXML) ----
app.post('/api/interchange', wrap(async (req, res) => {
  const kind = String(req.body?.kind || '').toLowerCase(); const project = req.body?.project;
  if (!project || !project.settings) return res.status(400).json({ error: 'A project document is required.' });
  const out = buildInterchange(kind, project);
  res.json(out);
}));

// ---- Audio analysis (EBU R128 loudness of the real timeline mix) ----
app.post('/api/analysis/loudness', wrap(async (req, res) => {
  const project = req.body?.project; if (!project?.clips?.length) return res.status(400).json({ error: 'The timeline is empty.' });
  const r = req.body?.range; const range = r && r.endFrame > r.startFrame ? { startFrame: Math.max(0, Math.round(r.startFrame)), endFrame: Math.round(r.endFrame) } : null;
  res.json({ loudness: await analyzeLoudness(project, range) });
}));

// ---- Render pipeline ----
app.post('/api/export', wrap(async (req, res) => {
  const project = req.body?.project; const settings = req.body?.settings; const rangeIn = req.body?.range;
  if (!project?.clips?.length) return res.status(400).json({ error: 'The timeline is empty. Add at least one clip before rendering.' });
  if (!settings) return res.status(400).json({ error: 'Export settings are required.' });
  let range = null;
  if (rangeIn && rangeIn.endFrame > rangeIn.startFrame) range = { startFrame: Math.max(0, Math.round(rangeIn.startFrame)), endFrame: Math.round(rangeIn.endFrame) };
  const job = await startRenderJob(project, settings, range, req.body?.projectId || project.id);
  res.status(201).json({ job });
}));
app.get('/api/export/jobs', wrap(async (_req, res) => res.json({ jobs: listJobs() })));
app.get('/api/export/jobs/:id', wrap(async (req, res) => { const j = getJob(req.params.id); if (!j) return res.status(404).json({ error: 'Render job not found.' }); const { child, ...safe } = j; void child; res.json({ job: safe }); }));
app.delete('/api/export/jobs/:id', wrap(async (req, res) => { const j = cancelJob(req.params.id); if (!j) return res.status(404).json({ error: 'Render job not found.' }); res.json({ ok: true }); }));
app.get('/api/export/jobs/:id/log', wrap(async (req, res) => { const j = getJob(req.params.id); if (!j) return res.status(404).type('text/plain').send('Render job not found.'); res.type('text/plain').send(jobLogText(j)); }));

// ---- AI providers ----
app.get('/api/settings/ai', wrap(async (_req, res) => res.json({ ai: publicAIConfig() })));
app.put('/api/settings/ai', wrap(async (req, res) => res.json({ ai: updateAIConfig(req.body || {}) })));
app.post('/api/ai/test', wrap(async (req, res) => {
  try { res.json(await testProvider(req.body && Object.keys(req.body).length ? req.body : undefined)); }
  catch (err) { res.status(err.status || 502).json({ ok: false, error: err.message }); }
}));
app.post('/api/ai/chat', wrap(async (req, res) => {
  const result = await aiChat(req.body?.messages || []);
  res.json(result);
}));
app.post('/api/ai/transcribe', wrap(async (req, res) => {
  const { fileName, language } = req.body || {};
  const base = path.basename(String(fileName || ''));
  const mediaPath = path.join(MEDIA_DIR, base);
  if (!base || !fs.existsSync(mediaPath)) return res.status(404).json({ error: 'Media file not found on disk.' });
  const settings = loadSettings(); void settings;
  const result = await transcribeAudio({ ffmpegPath: systemInfo().ffmpeg, mediaPath, language });
  res.json(result);
}));

// ---- LUT library (.cube import, list, fetch, delete) and grade export ----
const lutUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
app.get('/api/luts', wrap(async (_req, res) => res.json({ luts: listLuts() })));
app.post('/api/luts', (req, res, next) => lutUpload.single('file')(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'LUT file is larger than the 20 MB limit.' : err.message });
  next();
}), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No .cube file received.' });
  const lut = saveLut({ buffer: req.file.buffer, originalName: req.file.originalname });
  res.status(201).json({ lut });
}));
app.get('/api/luts/:id', wrap(async (req, res) => {
  const data = readLutData(req.params.id); if (!data) return res.status(404).json({ error: 'LUT not found.' });
  const bytes = Buffer.from(data.data.buffer, data.data.byteOffset, data.data.byteLength);
  res.json({ lut: data.meta, data: bytes.toString('base64'), encoding: 'float32le' });
}));
app.delete('/api/luts/:id', wrap(async (req, res) => {
  if (!deleteLut(req.params.id)) return res.status(404).json({ error: 'LUT not found.' });
  res.json({ ok: true });
}));
app.post('/api/luts/export-grade', wrap(async (req, res) => {
  const project = req.body?.project;
  if (!project || !Array.isArray(project.clips)) return res.status(400).json({ error: 'A project document is required.' });
  res.json(await exportGradeCube(project, { clipId: req.body?.clipId, nodeId: req.body?.nodeId, size: req.body?.size, title: req.body?.title }));
}));

// ---- Automation queue & MCP bridge ----
app.get('/api/automation/info', wrap(async (_req, res) => res.json(automationInfo())));
app.get('/api/automation/commands', wrap(async (_req, res) => res.json({ commands: COMMAND_CATALOG })));
app.post('/api/automation/execute', wrap(async (req, res) => {
  if (!checkAutomationToken(req)) return res.status(401).json({ ok: false, error: 'Invalid or missing automation token. Use Authorization: Bearer <token> from data/settings.json.' });
  const { type, params } = req.body || {};
  if (!type) return res.status(400).json({ ok: false, error: 'A command type is required.' });
  const result = await enqueueAutomation({ type, params: params || {}, source: req.body?.source || 'api' });
  res.json(result);
}));
app.get('/api/automation/poll', wrap(async (_req, res) => res.json({ commands: pollAutomation(), info: automationInfo() })));
app.post('/api/automation/result', wrap(async (req, res) => res.json({ received: completeAutomation(req.body || {}) })));

// ---- Frontend ----
if (isProd) {
  const dist = path.join(ROOT_DIR, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) console.error('dist/index.html missing — run "npm run build" first.');
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/assets/')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT_DIR, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

// Final error handler (e.g. static 404s from express.static fallthrough:false)
app.use((err, req, res, _next) => {
  if (res.headersSent) return;
  const status = err.status || err.statusCode || 500;
  if (req.path.startsWith('/api/')) res.status(status).json({ error: err.message || 'Server error' });
  else res.status(status).send(status === 404 ? 'Not found' : 'Server error');
});

const server = app.listen(PORT, HOST, () => {
  console.log(`\n  RESOLVE STUDIO`);
  console.log(`  ─────────────────────────────────────────────`);
  console.log(`  Studio:   http://localhost:${PORT}`);
  console.log(`  Mode:     ${isProd ? 'production' : 'development'}`);
  console.log(`  FFmpeg:   ${systemInfo().ffmpeg}`);
  console.log(`  Projects: ${listProjects().length}\n`);
});
server.on('error', (err) => { console.error('Server error:', err.message); process.exit(1); });
