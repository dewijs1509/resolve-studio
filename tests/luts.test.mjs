// Real .cube LUT tests: parser/validation, HTTP import/list/fetch/delete, FFmpeg LUT application in exports
// (3D lut3d and 1D lut1d), missing-LUT failure, and baking the active grade node to a validated .cube.
// Real FFmpeg is used for every render and for the grade bake; temporary files are removed afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCube, deleteLut, lutFilePath } from '../server/luts.mjs';
import { sleep, ffmpeg, ffmpegPath } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3511 + (process.pid % 200);
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-studio-luts-'));
const created = { luts: [], exports: [], assets: [] };
let server; let serverErr = ''; let demo; let media; let controlPx = null;

const CLIP_ID = 'c_lut_test'; const NODE_ID = 'node_lut_test';
const SOURCE_RGB = [230, 60, 40]; // solid #E63C28 source PNG

const diskPath = (url) => {
  if (!url) return null;
  if (url.startsWith('/assets/media/')) return path.join(ROOT, 'data', 'media', path.basename(url));
  if (url.startsWith('/assets/thumbs/')) return path.join(ROOT, 'data', 'thumbs', path.basename(url));
  if (url.startsWith('/assets/proxies/')) return path.join(ROOT, 'data', 'proxies', path.basename(url));
  if (url.startsWith('/assets/exports/')) return path.join(ROOT, 'data', 'exports', path.basename(url));
  return null;
};

async function req(url, init = {}) {
  const headers = init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' };
  const r = await fetch(BASE + url, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json().catch(() => ({})) : await r.text();
  return { status: r.status, data, headers: r.headers };
}
const j = async (url, init) => {
  const r = await req(url, init);
  if (r.status >= 400) throw new Error(`${url} -> ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  return r.data;
};

/* ---------- .cube generators ---------- */
const f = (v) => Number(v.toFixed(6)).toString();
function cube3d(title, size, fn) {
  const lines = [`TITLE "${title}"`, `LUT_3D_SIZE ${size}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0', ''];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const [R, G, B] = fn(r / (size - 1), g / (size - 1), b / (size - 1));
    lines.push(`${f(R)} ${f(G)} ${f(B)}`);
  }
  return `${lines.join('\n')}\n`;
}
function cube1d(title, rows) {
  const lines = [`TITLE "${title}"`, `LUT_1D_SIZE ${rows.length}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0', ''];
  for (const [r, g, b] of rows) lines.push(`${f(r)} ${f(g)} ${f(b)}`);
  return `${lines.join('\n')}\n`;
}
const SWAP_RB_CUBE = cube3d('Test Swap RB', 3, (r, g, b) => [b, g, r]);
const HALF_GB_1D_CUBE = cube1d('Test Half GB', [[0, 0, 0], [1, 0.5, 0.25]]);

function neutralGrade(overrides = {}) {
  return {
    temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    saturation: 0, vibrance: 0, hue: 0, lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0], lut: 'none',
    window: { enabled: false, shape: 'ellipse', x: 0.5, y: 0.5, w: 0.55, h: 0.65, feather: 0.35, invert: false },
    ...overrides,
  };
}
function projectWithGrade(grade) {
  const template = demo.clips.find(c => c.kind === 'video');
  const clip = {
    ...structuredClone(template), id: CLIP_ID, name: 'LUT Test Clip', kind: 'video', mediaId: media.id, trackId: 'V1', start: 0, duration: 12, sourceIn: 0,
    fadeIn: 0, fadeOut: 0, speed: 1, opacity: 100, volume: 0, includeAudio: false, transitionIn: undefined, fusion: undefined,
    transform: { scale: 100, positionX: 0, positionY: 0, rotation: 0, opacity: 100 },
    gradeNodes: [{ id: NODE_ID, name: 'Node 01', enabled: true, grade: neutralGrade(grade), x: 0, y: 0 }], activeGradeNodeId: NODE_ID,
  };
  return { ...structuredClone(demo), id: 'lut-test-project', name: 'LUT Test Project', media: [media], clips: [clip], captions: [], gradeStills: [], markers: [] };
}

/* ---------- HTTP helpers ---------- */
async function uploadLut(name, content, track = true) {
  const form = new FormData(); form.append('file', new Blob([content]), name);
  const r = await req('/api/luts', { method: 'POST', body: form });
  if (track && r.status === 201) created.luts.push(r.data.lut.id);
  return r;
}
function extractPixels(filePath, seconds = 0.2) {
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', filePath, '-frames:v', '1', '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1024 * 1024 });
  if (r.status !== 0 || !r.stdout || r.stdout.length < 3) throw new Error(`frame extraction failed: ${String(r.stderr).slice(0, 300)}`);
  return [r.stdout[0], r.stdout[1], r.stdout[2]];
}
const renderSettings = {
  presetName: 'Test LUT', fileName: 'Test_LUT', format: 'mp4', codec: 'h264', width: 320, height: 180, fps: 24, quality: 'Draft',
  exportVideo: true, exportAudio: false, audioCodec: 'aac', audioBitrateKbps: 128, audioSampleRate: 48000, pcmBitDepth: 24,
  rangeMode: 'Entire Timeline', burnSubtitles: false, colorSpace: 'Rec.709 Gamma 2.4', hardwareAcceleration: 'Software',
};
async function render(project, limitMs = 60000) {
  const { job } = await j('/api/export', { method: 'POST', body: JSON.stringify({ project, settings: renderSettings, range: null }) });
  if (job.fileName) created.exports.push(job.fileName);
  const started = Date.now(); let cur = job;
  while (!['Completed', 'Failed', 'Cancelled'].includes(cur.status) && Date.now() - started < limitMs) {
    await sleep(250); cur = (await j(`/api/export/jobs/${job.id}`)).job;
  }
  if (cur?.fileName) created.exports.push(cur.fileName);
  return cur;
}
function near(actual, expected, tol, label) {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(actual[i] - expected[i]) <= tol, `${label}: got [${actual.join(', ')}], expected ~[${expected.join(', ')}] ±${tol}`);
}

test.before(async () => {
  server = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT) }, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', d => { serverErr += String(d); });
  const deadline = Date.now() + 25000; let up = false;
  while (Date.now() < deadline) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) { up = true; break; } } catch { /* not ready */ }
    await sleep(250);
  }
  if (!up) throw new Error(`Test server did not start on port ${PORT}. stderr: ${serverErr.slice(0, 600)}`);
  const health = await j('/api/health');
  assert.equal(health.capabilities.luts, true, 'server advertises the LUT capability');
  demo = (await j('/api/projects/demo-first-light')).project;
  // Real solid-colour still imported through the normal media pipeline.
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0xE63C28:s=320x180:r=24:d=1', '-frames:v', '1', 'solid_red.png'], tmpDir);
  const form = new FormData(); form.append('files', new Blob([fs.readFileSync(path.join(tmpDir, 'solid_red.png'))]), 'solid_red.png');
  const r = await fetch(`${BASE}/api/media/upload`, { method: 'POST', body: form });
  assert.equal(r.status, 200);
  const body = await r.json();
  media = body.items[0];
  assert.ok(media?.id && media.kind === 'image', 'solid PNG imported as an image media item');
  for (const u of [media.url, media.thumbUrl, media.proxyUrl]) { const p = diskPath(u); if (p) created.assets.push(p); }
}, { timeout: 45000 });

test.after(async () => {
  if (server && !server.killed) { server.kill('SIGTERM'); await sleep(500); if (!server.killed) server.kill('SIGKILL'); }
  for (const file of created.exports) if (file) fs.rmSync(path.join(ROOT, 'data', 'exports', file), { force: true });
  for (const file of created.assets) fs.rmSync(file, { force: true });
  for (const id of new Set(created.luts)) { try { deleteLut(id); } catch { /* ignore */ } }
  // Defensive cleanup for any LUT registered by this suite after a mid-test failure.
  try {
    const idxPath = path.join(ROOT, 'data', 'luts', 'index.json');
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    for (const m of idx) if (/^Test /.test(m.name || '')) { fs.rmSync(lutFilePath(m.id) || path.join(ROOT, 'data', 'luts', `${m.id}.cube`), { force: true }); }
    fs.writeFileSync(idxPath, JSON.stringify(idx.filter(m => !/^Test /.test(m.name || '')), null, 2));
  } catch { /* ignore */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/* ---------- Parser unit tests ---------- */
test('parseCube accepts valid 3D and 1D cubes and rejects malformed ones with clear errors', () => {
  const p3 = parseCube(SWAP_RB_CUBE);
  assert.equal(p3.kind, '3d'); assert.equal(p3.size, 3); assert.equal(p3.title, 'Test Swap RB'); assert.equal(p3.rows, 27);
  assert.equal(p3.data.length, 27 * 3);
  assert.equal(p3.data[0], 0); // first lattice point (r=0,g=0,b=0) → [0,0,0]
  // Last lattice point (r=1,g=1,b=1) maps to [b,g,r] = [1,1,1].
  assert.deepEqual(Array.from(p3.data.slice(26 * 3)), [1, 1, 1]);
  // Point r=1,g=0,b=0 (index 2) swaps red → blue.
  assert.deepEqual(Array.from(p3.data.slice(2 * 3, 2 * 3 + 3)), [0, 0, 1]);

  const p1 = parseCube(HALF_GB_1D_CUBE);
  assert.equal(p1.kind, '1d'); assert.equal(p1.size, 2); assert.equal(p1.rows, 2);
  assert.deepEqual(Array.from(p1.data), [0, 0, 0, 1, 0.5, 0.25]);

  const withBom = `\uFEFF# comment\r\nTITLE "BOM Cube"\r\nLUT_3D_SIZE 2\r\nDOMAIN_MIN 0 0 0\r\nDOMAIN_MAX 1 1 1\r\n${Array.from({ length: 8 }, () => '0.1 0.2 0.3').join('\r\n')}\r\n`;
  const pb = parseCube(withBom);
  assert.equal(pb.size, 2); assert.equal(pb.rows, 8); assert.equal(pb.title, 'BOM Cube');

  const errs = [
    ['', /empty/i],
    ['0 0 0\n', /Missing LUT_3D_SIZE or LUT_1D_SIZE/],
    ['LUT_3D_SIZE 1\n0 0 0\n', /out of range/],
    ['LUT_3D_SIZE 100\n', /out of range/],
    ['LUT_3D_SIZE 2\n0 0 0\n1 1 1\n', /Expected 8 LUT data rows.*found 2/],
    ['LUT_3D_SIZE 2\n' + Array.from({ length: 8 }, () => '0 0 nope').join('\n'), /not a valid number/],
    ['LUT_3D_SIZE 2\n' + Array.from({ length: 8 }, () => '0 0').join('\n'), /needs 3 numbers/],
    ['LUT_3D_SIZE 2\nLUT_1D_SIZE 2\n0 0 0\n', /both LUT_3D_SIZE and LUT_1D_SIZE/],
    ['LUT_3D_SIZE 2\nWEIRD_KEYWORD 4\n', /unsupported keyword/i],
    ['LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 0 1\n' + Array.from({ length: 8 }, () => '0 0 0').join('\n'), /DOMAIN_MAX must be greater/],
    ['LUT_3D_SIZE 2\n0 0 0\0\n', /binary data/],
    ['LUT_3D_SIZE 2\n' + Array.from({ length: 8 }, () => '0 0 9999').join('\n'), /out of range \(limit/],
    ['LUT_3D_SIZE 2\n' + Array.from({ length: 9 }, () => '0 0 0').join('\n'), /found 9/],
  ];
  for (const [text, re] of errs) assert.throws(() => parseCube(text), re, `rejects: ${JSON.stringify(text.slice(0, 40))}`);
});

/* ---------- Import / list / fetch / validation API ---------- */
test('LUT API imports valid .cube files, lists them, serves sample data and rejects invalid uploads', async () => {
  const before = (await j('/api/luts')).luts.length;
  const swap = await uploadLut('swap_rb.cube', SWAP_RB_CUBE);
  assert.equal(swap.status, 201, JSON.stringify(swap.data));
  const meta = swap.data.lut;
  assert.match(meta.id, /^lut_[a-f0-9]{12}$/); assert.equal(meta.name, 'Test Swap RB'); assert.equal(meta.kind, '3d'); assert.equal(meta.size, 3);
  assert.equal(meta.rows, 27); assert.equal(meta.bytes, Buffer.byteLength(SWAP_RB_CUBE)); assert.deepEqual(meta.domainMin, [0, 0, 0]); assert.deepEqual(meta.domainMax, [1, 1, 1]);

  const oneD = await uploadLut('half_gb.cube', HALF_GB_1D_CUBE);
  assert.equal(oneD.status, 201); assert.equal(oneD.data.lut.kind, '1d'); assert.equal(oneD.data.lut.size, 2); assert.equal(oneD.data.lut.name, 'Test Half GB');

  const dupe = await uploadLut('swap_rb_copy.cube', SWAP_RB_CUBE);
  assert.equal(dupe.status, 201); assert.equal(dupe.data.lut.name, 'Test Swap RB (2)', 'duplicate titles get a unique library name');

  const listed = (await j('/api/luts')).luts;
  assert.equal(listed.length, before + 3);
  for (const id of [meta.id, oneD.data.lut.id, dupe.data.lut.id]) assert.ok(listed.some(l => l.id === id), `${id} listed`);
  assert.ok(fs.existsSync(lutFilePath(meta.id)), 'cube stored on disk in data/luts');

  const dataRes = await j(`/api/luts/${meta.id}`);
  assert.equal(dataRes.encoding, 'float32le');
  const buf = Buffer.from(dataRes.data, 'base64');
  assert.equal(buf.length, 27 * 3 * 4);
  const floats = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  assert.equal(floats.length, 81 * 4 / 4);
  assert.deepEqual(Array.from(floats.slice(2 * 3, 2 * 3 + 3)), [0, 0, 1], 'lattice point r=1,g=0,b=0 swaps red to blue');

  const bad = [
    ['broken_rows.cube', `${SWAP_RB_CUBE.trimEnd().split('\n').slice(0, -1).join('\n')}\n`, /Expected 27 LUT data rows/],
    ['bad_number.cube', SWAP_RB_CUBE.replace('1 1 1', '1 x 1'), /not a valid number/],
    ['bad_size.cube', 'LUT_3D_SIZE 1\n0 0 0\n', /out of range/],
    ['empty.cube', '   \n', /empty/i],
    ['binary.cube', 'LUT_3D_SIZE 2\n\0\0\0', /binary data/],
    ['notes.txt', SWAP_RB_CUBE, /Only \.cube files/],
    ['wrong_name.cube', SWAP_RB_CUBE, null],
  ];
  for (const [name, content, re] of bad) {
    const r = await uploadLut(name, content, false);
    if (re) { assert.equal(r.status, 400, `${name} rejected`); assert.match(String(r.data.error), re); }
    else { assert.equal(r.status, 201); created.luts.push(r.data.lut.id); assert.equal(r.data.lut.name, 'Test Swap RB (3)'); }
  }
  assert.equal((await req('/api/luts', { method: 'POST', body: new FormData() })).status, 400, 'upload without a file is rejected');
  assert.equal((await j('/api/luts')).luts.length, before + 4, 'rejected uploads are not registered');
  assert.equal((await req('/api/luts/lut_doesnotexist')).status, 404);
  assert.equal((await req('/api/luts/lut_doesnotexist', { method: 'DELETE' })).status, 404);
});

/* ---------- Apply in FFmpeg export ---------- */
test('export applies imported LUTs: 3D lut3d swaps red/blue and 1D lut1d scales green/blue; output verifies', async () => {
  const control = await render(projectWithGrade({}));
  assert.equal(control.status, 'Completed', control.error || 'control render failed');
  assert.equal(control.verification?.ok, true);
  const controlFile = path.join(ROOT, 'data', 'exports', control.fileName);
  controlPx = extractPixels(controlFile);
  near(controlPx, SOURCE_RGB, 26, 'neutral export keeps the source colour');

  // 3D swap: upload a dedicated copy so this test does not depend on list order.
  const swap = await uploadLut('swap_rb_render.cube', SWAP_RB_CUBE);
  assert.equal(swap.status, 201);
  const job3d = await render(projectWithGrade({ lut: `user:${swap.data.lut.id}` }));
  assert.equal(job3d.status, 'Completed', job3d.error || 'lut3d render failed');
  assert.equal(job3d.verification?.ok, true, JSON.stringify(job3d.verification?.problems));
  const log3d = await req(`/api/export/jobs/${job3d.id}/log`);
  assert.match(log3d.data, /lut3d=file=.*\.cube:interp=trilinear/, 'FFmpeg command uses lut3d with the stored cube');
  const px3d = extractPixels(path.join(ROOT, 'data', 'exports', job3d.fileName));
  near(px3d, [SOURCE_RGB[2], SOURCE_RGB[1], SOURCE_RGB[0]], 26, '3D LUT swaps red and blue');
  assert.ok(controlPx[0] > controlPx[2] + 80, 'control is red-dominant');
  assert.ok(px3d[2] > px3d[0] + 80, 'LUT render is blue-dominant');

  // 1D: halves green and quarters blue, red stays.
  const oneD = await uploadLut('half_gb_render.cube', HALF_GB_1D_CUBE);
  assert.equal(oneD.status, 201);
  const job1d = await render(projectWithGrade({ lut: `user:${oneD.data.lut.id}` }));
  assert.equal(job1d.status, 'Completed', job1d.error || 'lut1d render failed');
  assert.equal(job1d.verification?.ok, true, JSON.stringify(job1d.verification?.problems));
  const log1d = await req(`/api/export/jobs/${job1d.id}/log`);
  assert.match(log1d.data, /lut1d=file=.*\.cube/, 'FFmpeg command uses lut1d for 1D cubes');
  const px1d = extractPixels(path.join(ROOT, 'data', 'exports', job1d.fileName));
  near(px1d, [SOURCE_RGB[0], Math.round(SOURCE_RGB[1] * 0.5), Math.round(SOURCE_RGB[2] * 0.25)], 22, '1D LUT halves green and quarters blue');
});

/* ---------- Delete + missing LUT behaviour ---------- */
test('deleting an imported LUT removes it; export and grade bake fail clearly when a grade still references it', async () => {
  const del = await uploadLut('delete_me.cube', cube3d('Test Delete Me', 2, (r, g, b) => [b, g, r]));
  assert.equal(del.status, 201);
  const id = del.data.lut.id; const file = lutFilePath(id);
  assert.ok(fs.existsSync(file));
  const project = projectWithGrade({ lut: `user:${id}` });

  await j(`/api/luts/${id}`, { method: 'DELETE' });
  created.luts = created.luts.filter(x => x !== id);
  assert.equal(fs.existsSync(file), false, '.cube file removed from disk');
  assert.ok(!(await j('/api/luts')).luts.some(l => l.id === id), 'deleted LUT no longer listed');
  assert.equal((await req(`/api/luts/${id}`)).status, 404);
  assert.equal((await req(`/api/luts/${id}`, { method: 'DELETE' })).status, 404);

  const bake = await req('/api/luts/export-grade', { method: 'POST', body: JSON.stringify({ project, clipId: CLIP_ID, nodeId: NODE_ID, size: 17 }) });
  assert.equal(bake.status, 400);
  assert.match(String(bake.data.error), /LUT .*is missing from the LUT library/i); assert.ok(String(bake.data.error).includes(id), 'error names the missing LUT id');

  const job = await render(project, 20000);
  assert.equal(job.status, 'Failed', 'render fails instead of silently skipping the LUT');
  assert.match(String(job.error), /LUT .*is missing from the LUT library/i); assert.ok(String(job.error).includes(id), 'render error names the missing LUT id');
  assert.equal(fs.existsSync(path.join(ROOT, 'data', 'exports', job.fileName || 'none')), false, 'no partial output for the failed job');
});

/* ---------- Export active grade as .cube ---------- */
test('export active grade bakes a validated 33³ .cube with FFmpeg that round-trips through a render', async () => {
  const warm = { temperature: 35, contrast: 25, saturation: 15, gain: [0.08, 0.03, -0.02] };
  const project = projectWithGrade({ ...warm, lut: 'none' });
  const out = await j('/api/luts/export-grade', { method: 'POST', body: JSON.stringify({ project, clipId: CLIP_ID, nodeId: NODE_ID, size: 33, title: 'Test Baked Warm' }) });
  assert.equal(out.title, 'Test Baked Warm'); assert.equal(out.kind, '3d'); assert.equal(out.size, 33); assert.equal(out.rows, 35937);
  assert.equal(out.bytes, Buffer.byteLength(out.content, 'utf8'));
  assert.match(out.content, /^TITLE "Test Baked Warm"/);
  assert.match(out.content, /LUT_3D_SIZE 33/);
  assert.match(out.content, /DOMAIN_MIN 0\.0 0\.0 0\.0/);
  assert.match(out.content, /DOMAIN_MAX 1\.0 1\.0 1\.0/);

  const parsed = parseCube(out.content);
  assert.equal(parsed.rows, 35937); assert.equal(parsed.data.length, 35937 * 3);
  const idx = (r, g, b) => ((b * 33 + g) * 33 + r) * 3;
  const mid = parsed.data.slice(idx(16, 16, 16), idx(16, 16, 16) + 3);
  const midShift = Math.max(...Array.from(mid, v => Math.abs(v - 0.5)));
  assert.ok(midShift > 0.03, `baked LUT is not identity (mid-grey shift ${midShift.toFixed(4)})`);
  // The red channel of a warm grade should rise more than the blue channel at mid-grey.
  assert.ok(mid[0] > mid[2] + 0.02, `warm bake keeps red above blue at mid-grey (${Array.from(mid).map(v => v.toFixed(3)).join(', ')})`);
  const black = parsed.data.slice(idx(0, 0, 0), idx(0, 0, 0) + 3);
  const white = parsed.data.slice(idx(32, 32, 32), idx(32, 32, 32) + 3);
  assert.ok(black.every(v => v < 0.2), `black point stays dark (${Array.from(black).map(v => v.toFixed(3)).join(', ')})`);
  assert.ok(white.every(v => v > 0.7), `white point stays bright (${Array.from(white).map(v => v.toFixed(3)).join(', ')})`);

  // Neutral grade bakes an identity cube without running filters.
  const identity = await j('/api/luts/export-grade', { method: 'POST', body: JSON.stringify({ project: projectWithGrade({}), clipId: CLIP_ID, nodeId: NODE_ID, size: 17, title: 'Test Identity' }) });
  assert.equal(identity.size, 17); assert.equal(identity.rows, 4913);
  const idp = parseCube(identity.content);
  const i17 = (r, g, b) => ((b * 17 + g) * 17 + r) * 3;
  for (const [r, g, b] of [[0, 0, 0], [16, 16, 16], [8, 4, 12], [16, 0, 7]]) {
    const got = Array.from(idp.data.slice(i17(r, g, b), i17(r, g, b) + 3));
    near(got.map(v => v * 255), [r / 16 * 255, g / 16 * 255, b / 16 * 255], 1, `identity sample ${r},${g},${b}`);
  }

  // Round trip: render with the numeric grade vs. neutral grade + the baked cube as a user LUT.
  const bakedUpload = await uploadLut('baked_warm.cube', out.content);
  assert.equal(bakedUpload.status, 201, JSON.stringify(bakedUpload.data));
  assert.equal(bakedUpload.data.lut.kind, '3d'); assert.equal(bakedUpload.data.lut.size, 33);
  const jobGrade = await render(project);
  assert.equal(jobGrade.status, 'Completed', jobGrade.error || 'numeric-grade render failed');
  const jobBaked = await render(projectWithGrade({ lut: `user:${bakedUpload.data.lut.id}` }));
  assert.equal(jobBaked.status, 'Completed', jobBaked.error || 'baked-LUT render failed');
  assert.equal(jobBaked.verification?.ok, true, JSON.stringify(jobBaked.verification?.problems));
  const pxGrade = extractPixels(path.join(ROOT, 'data', 'exports', jobGrade.fileName));
  const pxBaked = extractPixels(path.join(ROOT, 'data', 'exports', jobBaked.fileName));
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(pxGrade[c] - pxBaked[c]) <= 16, `round trip channel ${c}: grade [${pxGrade.join(', ')}] vs baked LUT [${pxBaked.join(', ')}]`);
  const shift = Math.max(...pxGrade.map((v, i) => Math.abs(v - controlPx[i])));
  assert.ok(shift > 8, `the graded render differs from the neutral control (max shift ${shift})`);

  // Validation / error paths for the bake endpoint.
  assert.equal((await req('/api/luts/export-grade', { method: 'POST', body: JSON.stringify({ clipId: CLIP_ID }) })).status, 400);
  assert.equal((await req('/api/luts/export-grade', { method: 'POST', body: JSON.stringify({ project, clipId: 'no_such_clip' }) })).status, 400);
  assert.equal((await req('/api/luts/export-grade', { method: 'POST', body: JSON.stringify({ project, clipId: CLIP_ID, nodeId: 'no_such_node' }) })).status, 400);
});
