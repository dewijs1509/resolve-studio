// End-to-end API tests against a real server process on a private port.
// Covers: real-format media import, offline detection, relink, backups, interchange, loudness,
// exports with ffprobe verification (H.264, H.265, ProRes, DNxHR, AV1, WAV, MP3, subtitle burn-in),
// render logs and error handling. All files created by the tests are removed afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffprobe from 'ffprobe-static';
import { generateFixtures, sleep, ffmpegPath } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3311 + (process.pid % 200);
const BASE = `http://127.0.0.1:${PORT}`;
let server;
let serverErr = '';
let demo;
const tmpFixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-studio-fixtures-'));
const created = { projects: [], exports: [], assets: [], backupIds: [] };

const diskPath = (url) => {
  if (!url) return null;
  if (url.startsWith('/assets/media/')) return path.join(ROOT, 'data', 'media', path.basename(url));
  if (url.startsWith('/assets/thumbs/')) return path.join(ROOT, 'data', 'thumbs', path.basename(url));
  if (url.startsWith('/assets/proxies/')) return path.join(ROOT, 'data', 'proxies', path.basename(url));
  if (url.startsWith('/assets/exports/')) return path.join(ROOT, 'data', 'exports', path.basename(url));
  return null;
};
function trackItem(item) {
  for (const u of [item.url, item.thumbUrl, item.proxyUrl]) { const p = diskPath(u); if (p) created.assets.push(p); }
  return item;
}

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

test.before(async () => {
  server = spawn(process.execPath, ['server/index.mjs'], {
    cwd: ROOT, env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT) }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  server.stderr.on('data', d => { serverErr += String(d); });
  const deadline = Date.now() + 25000;
  let up = false;
  while (Date.now() < deadline) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) { up = true; break; } } catch { /* not ready */ }
    await sleep(250);
  }
  if (!up) throw new Error(`Test server did not start on port ${PORT}. stderr: ${serverErr.slice(0, 600)}`);
  demo = (await j('/api/projects/demo-first-light')).project;
  assert.ok(demo?.clips?.length > 0, 'demo project must exist with clips');
}, { timeout: 40000 });

test.after(async () => {
  if (server && !server.killed) { server.kill('SIGTERM'); await sleep(400); if (!server.killed) server.kill('SIGKILL'); }
  for (const file of created.exports) fs.rmSync(path.join(ROOT, 'data', 'exports', file), { force: true });
  for (const file of created.assets) fs.rmSync(file, { force: true });
  for (const id of created.projects) {
    fs.rmSync(path.join(ROOT, 'data', 'projects', `${id}.json`), { force: true });
    for (const f of fs.readdirSync(path.join(ROOT, 'data', 'projects'))) if (f.startsWith(`${id}.json.`)) fs.rmSync(path.join(ROOT, 'data', 'projects', f), { force: true });
  }
  for (const id of new Set([...created.projects, ...created.backupIds])) fs.rmSync(path.join(ROOT, 'data', 'backups', id), { recursive: true, force: true });
  fs.rmSync(tmpFixtureDir, { recursive: true, force: true });
});

test('health reports real server capabilities', async () => {
  const h = await j('/api/health');
  assert.equal(h.ok, true);
  for (const cap of ['h264', 'h265', 'prores', 'dnxhr', 'av1', 'vp9', 'aac', 'wav', 'mp3', 'ebur128', 'backups', 'interchange']) {
    assert.equal(h.capabilities[cap], true, `capability ${cap}`);
  }
});

test('interchange endpoint returns SRT, VTT, EDL and FCPXML; rejects unknown kinds', async () => {
  const srt = await j('/api/interchange', { method: 'POST', body: JSON.stringify({ kind: 'srt', project: demo }) });
  assert.match(srt.fileName, /\.srt$/); assert.match(srt.content, /--> \d\d:\d\d:\d\d,\d\d\d/); assert.equal(srt.mime, 'application/x-subrip');
  const vtt = await j('/api/interchange', { method: 'POST', body: JSON.stringify({ kind: 'vtt', project: demo }) });
  assert.ok(vtt.content.startsWith('WEBVTT')); assert.equal(vtt.mime, 'text/vtt');
  const edl = await j('/api/interchange', { method: 'POST', body: JSON.stringify({ kind: 'edl', project: demo }) });
  assert.match(edl.content, /^TITLE: /); assert.match(edl.content, /FCM: NON-DROP FRAME/); assert.ok(edl.content.split('\n').filter(l => /^\d{3}  /.test(l)).length >= demo.clips.length);
  const xml = await j('/api/interchange', { method: 'POST', body: JSON.stringify({ kind: 'fcpxml', project: demo }) });
  assert.ok(xml.content.startsWith('<?xml version="1.0"')); assert.ok(xml.content.includes('<fcpxml version="1.10">')); assert.equal(xml.mime, 'application/xml');
  const bad = await req('/api/interchange', { method: 'POST', body: JSON.stringify({ kind: 'aaf', project: demo }) });
  assert.equal(bad.status, 400);
  const missing = await req('/api/interchange', { method: 'POST', body: JSON.stringify({ kind: 'srt' }) });
  assert.equal(missing.status, 400);
});

test('project lifecycle: autosave backup, manual backup, version restore', async () => {
  const p = (await j('/api/projects', { method: 'POST', body: JSON.stringify({ name: 'API Lifecycle Test' }) })).project;
  created.projects.push(p.id); created.backupIds.push(p.id);
  await j(`/api/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ project: { ...p, name: 'API Lifecycle Test v2' } }) });
  const forced = await j(`/api/projects/${p.id}/backups`, { method: 'POST' });
  assert.ok(forced.backups.length >= 2, 'autosave backup + forced backup exist');
  assert.equal(forced.backups.some(b => b.name === 'API Lifecycle Test'), true, 'original version kept as backup');
  const original = forced.backups.find(b => b.name === 'API Lifecycle Test');
  const restored = await j(`/api/projects/${p.id}/backups/restore`, { method: 'POST', body: JSON.stringify({ file: original.file }) });
  assert.equal(restored.ok, true);
  assert.equal((await j(`/api/projects/${p.id}`)).project.name, 'API Lifecycle Test');
  const after = (await j(`/api/projects/${p.id}/backups`)).backups;
  assert.ok(after.some(b => b.name === 'API Lifecycle Test v2'), 'replaced state is kept as a new backup');
  const bad = await req(`/api/projects/${p.id}/backups/restore`, { method: 'POST', body: JSON.stringify({ file: '../evil.json' }) });
  assert.equal(bad.status, 400);
  await j(`/api/projects/${p.id}`, { method: 'DELETE' });
});

test('media import: real ProRes, DNxHR, HEVC, MXF, WAV, AIFF, TIFF, PNG and JPEG files get probed and thumbnail/proxy generated', async () => {
  const files = generateFixtures(tmpFixtureDir);
  assert.equal(files.length, 9);
  const form = new FormData();
  for (const f of files) form.append('files', new Blob([fs.readFileSync(path.join(tmpFixtureDir, f))]), f);
  const r = await fetch(`${BASE}/api/media/upload`, { method: 'POST', body: form });
  assert.equal(r.status, 200);
  const { items } = await r.json();
  assert.equal(items.length, 9);
  items.forEach(trackItem);
  const byName = (n) => items.find(i => i.originalName === n);
  const checks = [
    ['camera_prores_720.mov', { kind: 'video', codec: 'PRORES', w: 1280, h: 720, proxy: 'ready', audio: true }],
    ['camera_dnxhr_1080.mov', { kind: 'video', codec: 'DNXHD', w: 1920, h: 1080, proxy: 'ready', audio: true }],
    ['camera_hevc_720.mp4', { kind: 'video', codec: 'HEVC', w: 1280, h: 720, proxy: 'ready', audio: true }],
    ['camera_offline.mxf', { kind: 'video', codec: 'MPEG2VIDEO', w: 1280, h: 720, proxy: 'ready', audio: true }],
    ['audio_dialogue.wav', { kind: 'audio', codec: 'PCM_S24LE', audioOnly: true }],
    ['audio_music.aiff', { kind: 'audio', codec: 'PCM_S16BE', audioOnly: true }],
    ['still_plate.png', { kind: 'image', codec: 'PNG', w: 1280, h: 720 }],
    ['still_plate.tiff', { kind: 'image', codec: 'TIFF', w: 1280, h: 720 }],
    ['still_plate.jpg', { kind: 'image', codec: 'MJPEG', w: 1280, h: 720 }],
  ];
  for (const [name, exp] of checks) {
    const it = byName(name); assert.ok(it, `${name} imported`);
    assert.equal(it.error, undefined, `${name} has no error`);
    assert.equal(it.kind, exp.kind, `${name} kind`);
    assert.equal(String(it.codec).toUpperCase(), exp.codec, `${name} codec`);
    if (exp.w) { assert.equal(it.width, exp.w, `${name} width`); assert.equal(it.height, exp.h, `${name} height`); }
    if (exp.proxy) assert.equal(it.proxyStatus, exp.proxy, `${name} proxy`);
    if (exp.audio) assert.equal(it.hasAudio, true, `${name} has audio`);
  }
  // Real thumbnail and proxy files are served.
  const prores = byName('camera_prores_720.mov');
  const thumb = await fetch(BASE + prores.thumbUrl); assert.equal(thumb.status, 200); assert.match(thumb.headers.get('content-type') || '', /image\//);
  const proxy = await fetch(BASE + prores.proxyUrl); assert.equal(proxy.status, 200);
  const frame = await new Promise((resolve, reject) => {
    const p = spawn(ffprobe.path, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', diskPath(prores.proxyUrl)]);
    let out = ''; p.stdout.on('data', d => { out += d; }); p.on('close', c => c === 0 ? resolve(out.trim()) : reject(new Error('ffprobe failed'))); p.on('error', reject);
  });
  assert.match(frame, /^h264,/, 'proxy is a browser-playable H.264 file');
  for (const it of items) {
    assert.ok(fs.existsSync(diskPath(it.url)), `${it.originalName} stored in data/media`);
  }
});

test('offline detection and relink: status flags only missing files, relink re-imports a replacement', async () => {
  const st = await j('/api/media/status', { method: 'POST', body: JSON.stringify({ fileNames: ['A001_C003_ridge_first_light.mp4', 'definitely_missing_12345.mp4'] }) });
  assert.deepEqual(st.missing, ['definitely_missing_12345.mp4']);
  assert.equal(st.checked, 2);
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(path.join(tmpFixtureDir, 'camera_offline.mxf'))]), 'relinked_source.mxf');
  const r = await fetch(`${BASE}/api/media/relink`, { method: 'POST', body: form });
  assert.equal(r.status, 200);
  const { item } = await r.json(); trackItem(item);
  assert.equal(item.kind, 'video'); assert.equal(item.codec, 'MPEG2VIDEO'); assert.equal(item.proxyStatus, 'ready');
  assert.ok(!item.originalName.endsWith('definitely_missing_12345.mp4'));
  const st2 = await j('/api/media/status', { method: 'POST', body: JSON.stringify({ fileNames: [item.fileName] }) });
  assert.deepEqual(st2.missing, []);
  const empty = await req('/api/media/relink', { method: 'POST', body: new FormData() });
  assert.equal(empty.status, 400);
});

test('loudness analysis measures the real FFmpeg audio mix with EBU R128', async () => {
  const r = await j('/api/analysis/loudness', { method: 'POST', body: JSON.stringify({ project: demo, range: { startFrame: 0, endFrame: 96 } }) });
  const l = r.loudness;
  assert.equal(typeof l.integratedLufs, 'number'); assert.ok(l.integratedLufs < 0 && l.integratedLufs > -60, `integrated ${l.integratedLufs} LUFS`);
  assert.equal(typeof l.lra, 'number'); assert.ok(l.lra >= 0);
  assert.equal(typeof l.truePeakDbfs, 'number'); assert.ok(l.truePeakDbfs <= 0);
  assert.ok(Math.abs(l.durationSec - 4) < 0.25, `duration ${l.durationSec}s matches 4 s range`);
  assert.match(l.standard, /EBU R128/);
  const full = await j('/api/analysis/loudness', { method: 'POST', body: JSON.stringify({ project: demo }) });
  assert.ok(full.loudness.durationSec > 20, 'entire timeline measured');
  const bad = await req('/api/analysis/loudness', { method: 'POST', body: JSON.stringify({ project: { ...demo, clips: [] } }) });
  assert.equal(bad.status, 400);
});

function extractMidFrameGray(file, seconds) {
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('frame extraction failed: ' + String(r.stderr).slice(0, 300));
  return r.stdout;
}

const baseSettings = {
  presetName: 'Test', fileName: 'Test', format: 'mp4', codec: 'h264', width: 1280, height: 720, fps: 24, quality: 'Draft',
  exportVideo: true, exportAudio: true, audioCodec: 'aac', audioBitrateKbps: 128, audioSampleRate: 48000, pcmBitDepth: 24,
  rangeMode: 'Entire Timeline', burnSubtitles: false, colorSpace: 'Rec.709 Gamma 2.4', hardwareAcceleration: 'Software',
};
async function render(settings, range, limitMs = 110000, project = demo) {
  const started = Date.now();
  const { job } = await j('/api/export', { method: 'POST', body: JSON.stringify({ project, settings, range }) });
  created.exports.push(job.fileName);
  let cur = job;
  while (!['Completed', 'Failed', 'Cancelled'].includes(cur.status) && Date.now() - started < limitMs) {
    await sleep(350);
    cur = (await j(`/api/export/jobs/${job.id}`)).job;
  }
  return { job: cur, ms: Date.now() - started };
}
function assertVerified(job, expect) {
  assert.equal(job.status, 'Completed', `${expect.name} status (error: ${job.error || 'none'})`);
  assert.ok(job.verification, `${expect.name} has verification`);
  assert.equal(job.verification.ok, true, `${expect.name} verified: ${JSON.stringify(job.verification.problems)}`);
  assert.deepEqual(job.verification.problems, []);
  if (expect.videoCodec) {
    assert.ok(job.verification.video, 'video stream present');
    assert.equal(job.verification.video.codec, expect.videoCodec);
    assert.equal(job.verification.video.width, expect.width); assert.equal(job.verification.video.height, expect.height);
  } else assert.ok(!job.verification.video, 'no video stream expected');
  if (expect.audioCodec) {
    assert.ok(job.verification.audio, 'audio stream present');
    assert.equal(job.verification.audio.codec, expect.audioCodec);
    assert.equal(job.verification.audio.sampleRate, expect.sampleRate);
  } else assert.ok(!job.verification.audio, 'no audio stream expected');
  if (expect.duration) assert.ok(Math.abs(job.verification.durationSec - expect.duration) <= 0.35, `duration ${job.verification.durationSec} ~ ${expect.duration}`);
  assert.ok(fs.existsSync(path.join(ROOT, 'data', 'exports', job.fileName)), 'output file exists');
}

test('export H.264 720p with AAC — verified duration, codecs and A/V sync', async () => {
  const { job, ms } = await render(baseSettings, { startFrame: 0, endFrame: 36 });
  assertVerified(job, { name: 'H.264', videoCodec: 'h264', width: 1280, height: 720, audioCodec: 'aac', sampleRate: 48000, duration: 1.5 });
  assert.ok(ms < 60000);
});

test('export H.265/HEVC 720p — verified', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_HEVC', codec: 'h265' }, { startFrame: 0, endFrame: 24 });
  assertVerified(job, { name: 'H.265', videoCodec: 'hevc', width: 1280, height: 720, audioCodec: 'aac', sampleRate: 48000, duration: 1 });
});

test('export Apple ProRes 422 HQ MOV with 24-bit PCM — verified', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_ProRes', format: 'mov', codec: 'prores', audioCodec: 'pcm', pcmBitDepth: 24 }, { startFrame: 0, endFrame: 24 });
  assertVerified(job, { name: 'ProRes', videoCodec: 'prores', width: 1280, height: 720, audioCodec: 'pcm_s24le', sampleRate: 48000, duration: 1 });
  assert.equal(job.verification.video.pixFmt, 'yuv422p10le');
});

test('export Avid DNxHR HQX 1080p MOV with 24-bit PCM — verified', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_DNxHR', format: 'mov', codec: 'dnxhr', dnxProfile: 'dnxhr_hqx', width: 1920, height: 1080, audioCodec: 'pcm', pcmBitDepth: 24 }, { startFrame: 0, endFrame: 12 });
  assertVerified(job, { name: 'DNxHR', videoCodec: 'dnxhd', width: 1920, height: 1080, audioCodec: 'pcm_s24le', sampleRate: 48000, duration: 0.5 });
  assert.equal(job.verification.video.pixFmt, 'yuv422p10le');
});

test('export AV1 (libaom) MP4 — verified', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_AV1', codec: 'av1', width: 320, height: 180 }, { startFrame: 0, endFrame: 12 });
  assertVerified(job, { name: 'AV1', videoCodec: 'av1', width: 320, height: 180, audioCodec: 'aac', sampleRate: 48000, duration: 0.5 });
});

test('export audio-only WAV 44.1 kHz 16-bit — verified PCM', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_WAV', format: 'wav', codec: 'pcm', exportVideo: false, audioCodec: 'pcm', audioSampleRate: 44100, pcmBitDepth: 16 }, { startFrame: 0, endFrame: 48 });
  assertVerified(job, { name: 'WAV', videoCodec: null, audioCodec: 'pcm_s16le', sampleRate: 44100, duration: 2 });
});

test('export audio-only MP3 320 kb/s — verified', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_MP3', format: 'mp3', codec: 'mp3', exportVideo: false, audioCodec: 'mp3', audioBitrateKbps: 320, audioSampleRate: 48000 }, { startFrame: 0, endFrame: 48 });
  assertVerified(job, { name: 'MP3', videoCodec: null, audioCodec: 'mp3', sampleRate: 48000 });
  assert.ok(job.verification.durationSec >= 1.9 && job.verification.durationSec <= 2.3, 'mp3 duration close to 2 s');
});

test('export H.264 with burned-in timeline subtitles — pixels change and output verifies', async () => {
  // Remove title clips so the only overlay source is caption burn-in.
  const plain = { ...demo, id: 'subburn-check', name: 'Subtitle burn-in check', clips: demo.clips.filter(c => c.kind !== 'title') };
  const range = { startFrame: 72, endFrame: 96 }; // frame 72 = 3.0 s, inside the first caption cue
  const on = await render({ ...baseSettings, fileName: 'Test_SubBurnOn', width: 640, height: 360, burnSubtitles: true }, range, 110000, plain);
  const off = await render({ ...baseSettings, fileName: 'Test_SubBurnOff', width: 640, height: 360, burnSubtitles: false }, range, 110000, plain);
  assertVerified(on.job, { name: 'SubtitlesOn', videoCodec: 'h264', width: 640, height: 360, audioCodec: 'aac', sampleRate: 48000, duration: 1 });
  assertVerified(off.job, { name: 'SubtitlesOff', videoCodec: 'h264', width: 640, height: 360, audioCodec: 'aac', sampleRate: 48000, duration: 1 });
  const tmpPngs = (log) => (String(log || '').match(/data\/tmp\/render_[^\s]+\/layer_[^\s]+\.png/g) || []).length;
  assert.ok(tmpPngs(on.job.log) > tmpPngs(off.job.log), 'burn-in render adds caption layer inputs');
  const [a, b] = [on.job, off.job].map(job => extractMidFrameGray(path.join(ROOT, 'data', 'exports', job.fileName), 0.5));
  assert.equal(a.length, b.length, 'both frames decode to the same byte count');
  let diffBytes = 0; let sumAbs = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) diffBytes++; sumAbs += d; }
  assert.ok(diffBytes > 20 && sumAbs > 100, `burned-in caption changes rendered pixels (diff bytes ${diffBytes}, abs sum ${sumAbs})`);
});

test('render log endpoint returns the full FFmpeg job log', async () => {
  const { job } = await render({ ...baseSettings, fileName: 'Test_Log', width: 640, height: 360 }, { startFrame: 0, endFrame: 12 });
  const r = await req(`/api/export/jobs/${job.id}/log`);
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type') || '', /text\/plain/);
  const text = r.data;
  assert.ok(text.includes(`Job: ${job.id}`), 'log has job header');
  assert.ok(text.includes(job.fileName), 'log names the output file');
  assert.match(text, /-filter_complex|-i \/|\/assets\//, 'log includes the FFmpeg command line');
  assert.ok(text.includes('VERIFICATION'), 'log includes the verification report');
  assert.ok(text.length > 200);
});

test('error handling: empty timeline, missing media, invalid job ids', async () => {
  const emptyProject = { ...demo, id: 'empty', name: 'Empty', clips: [] };
  const e1 = await req('/api/export', { method: 'POST', body: JSON.stringify({ project: emptyProject, settings: baseSettings }) });
  assert.equal(e1.status, 400);
  const e2 = await req('/api/export', { method: 'POST', body: JSON.stringify({ project: demo }) });
  assert.equal(e2.status, 400);
  const e3 = await req('/api/export/jobs/job_does_not_exist');
  assert.equal(e3.status, 404);
  const e4 = await req('/api/export/jobs/job_does_not_exist/log');
  assert.equal(e4.status, 404);
  // A project that references a file that no longer exists must fail the job, not silently export black.
  const missing = { ...demo, id: 'missing-media', name: 'Missing media', clips: demo.clips.map(c => c.trackId === 'V1' ? { ...c, mediaId: 'nope_missing' } : c) };
  const { job } = await j('/api/export', { method: 'POST', body: JSON.stringify({ project: missing, settings: { ...baseSettings, fileName: 'Test_Missing' } }) });
  created.exports.push(job.fileName);
  let cur = job; const start = Date.now();
  while (!['Completed', 'Failed', 'Cancelled'].includes(cur.status) && Date.now() - start < 30000) { await sleep(300); cur = (await j(`/api/export/jobs/${job.id}`)).job; }
  assert.equal(cur.status, 'Failed', 'job with missing source media fails');
  assert.ok(cur.error && cur.error.length > 5, 'job carries an error message');
  assert.equal(fs.existsSync(path.join(ROOT, 'data', 'exports', cur.fileName || 'x')), false, 'failed job leaves no partial output');
});
