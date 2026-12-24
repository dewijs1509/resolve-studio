import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import multer from 'multer';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { DATA_DIR, MEDIA_DIR, THUMBS_DIR, PROXIES_DIR } from './projects.mjs';
import { unpackPath } from './paths.mjs';

const execFileAsync = promisify(execFile);
const FFMPEG = unpackPath(ffmpegPath);
const FFPROBE = unpackPath(ffprobeStatic.path);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 12).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
    cb(null, `upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext.toLowerCase()}`);
  },
});
export const upload = multer({ storage, limits: { fileSize: 4 * 1024 * 1024 * 1024, files: 20 } });

function parseFps(str) {
  if (!str) return 0;
  const [a, b] = String(str).split('/').map(Number);
  if (!b) return Number(a) || 0;
  return Math.round((a / b) * 1000) / 1000;
}
async function probe(filePath) {
  const { stdout } = await execFileAsync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath], { maxBuffer: 1024 * 1024 * 16 });
  return JSON.parse(stdout);
}
async function runFfmpeg(args) {
  await execFileAsync(FFMPEG, args, { maxBuffer: 1024 * 1024 * 16 });
}

async function audioPoster(thumbPath, seed, color = '#3a9d7a') {
  const r = (() => { let a = seed * 2654435761 >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  let bars = '';
  for (let i = 0; i < 72; i++) { const h = 10 + r() * 74 * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.31))); bars += `<rect x="${10 + i * 6.4}" y="${134 - h / 2}" width="3.6" height="${h.toFixed(1)}" rx="1.8" fill="${color}" opacity="${(0.4 + r() * 0.55).toFixed(2)}"/>`; }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#11161d"/><rect width="480" height="4" fill="${color}"/><circle cx="46" cy="58" r="22" fill="${color}" opacity="0.85"/><path d="M52 46 L52 70 L38 66" stroke="#0c1118" stroke-width="3" fill="none"/><circle cx="50" cy="67" r="7" fill="#0c1118"/>${bars}</svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toFile(thumbPath);
}

export async function importUploadedFile(file) {
  const id = `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const filePath = file.path;
  let info;
  try { info = await probe(filePath); }
  catch (err) { try { fs.rmSync(filePath, { force: true }); } catch { /* ignore */ } throw Object.assign(new Error(`Unsupported or unreadable media file: ${file.originalname}`), { status: 400 }); }

  const streams = info.streams || [];
  const v = streams.find(s => s.codec_type === 'video' && !(s.disposition?.attached_pic));
  const a = streams.find(s => s.codec_type === 'audio');
  const format = info.format || {};
  const imageCodecs = ['png', 'mjpeg', 'webp', 'bmp', 'tiff', 'gif', 'jpeg2000'];
  const isImage = (!a && v && imageCodecs.includes(v.codec_name)) || /image2|png_pipe|jpeg_pipe|webp_pipe/.test(format.format_name || '');
  const isAudio = !v && !!a;
  if (!v && !a) { try { fs.rmSync(filePath, { force: true }); } catch { /* ignore */ } throw Object.assign(new Error(`No video or audio stream found in ${file.originalname}`), { status: 400 }); }
  const origNoExt = path.basename(file.originalname || file.filename, path.extname(file.originalname || file.filename || ''));
  const safeOrig = (file.originalname || 'Media').normalize('NFC');
  const dur = isImage ? 5 : Math.max(0.04, Number(v?.duration && Number(v.duration) > 0 ? v.duration : a?.duration && Number(a.duration) > 0 ? a.duration : format.duration) || 0);
  const fps = v ? (parseFps(v.r_frame_rate) || parseFps(v.avg_frame_rate) || 24) : 0;
  const thumbName = `${id}.jpg`; const thumbPath = path.join(THUMBS_DIR, thumbName);
  const kind = isAudio ? 'audio' : isImage ? 'image' : 'video';
  let error = null;
  try {
    if (isAudio) await audioPoster(thumbPath, id.length + Math.floor(dur * 10), '#3a9d7a');
    else if (isImage) await sharp(filePath).rotate().resize(480, 270, { fit: 'cover' }).jpeg({ quality: 86 }).toFile(thumbPath);
    else {
      const ss = dur > 1.2 ? Math.min(1.0, dur * 0.25) : 0;
      await runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(ss), '-i', filePath, '-frames:v', '1', '-vf', 'scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2:color=0x0b0d11', '-q:v', '3', thumbPath]);
    }
  } catch { try { await audioPoster(thumbPath, 7, '#67748f'); } catch { /* ignore */ } }

  let proxyUrl; let proxyStatus = 'none';
  if (kind === 'video') {
    const height = Number(v.height) || 0; const codec = String(v.codec_name || '').toLowerCase();
    const needsProxy = height > 1080 || codec !== 'h264' || fps > 60 || /\.mov$/i.test(file.originalname || '');
    if (needsProxy) {
      proxyStatus = 'pending';
      const proxyFile = `proxy_${id}.mp4`;
      try {
        await runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-i', filePath, '-vf', "scale=-2:'min(720,ih)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', path.join(PROXIES_DIR, proxyFile)]);
        proxyUrl = `/assets/proxies/${proxyFile}`; proxyStatus = 'ready';
      } catch (err) { proxyStatus = 'failed'; error = `Proxy generation failed: ${err.message.slice(0, 120)}`; }
    }
  }

  return {
    id, name: origNoExt.replace(/[_]+/g, ' ').trim() || safeOrig, fileName: file.filename, url: `/assets/media/${file.filename}`,
    ...(proxyUrl ? { proxyUrl } : {}), thumbUrl: `/assets/thumbs/${thumbName}`, kind,
    duration: Math.round(dur * 1000) / 1000,
    width: kind === 'audio' ? 0 : Number(v?.width) || 0, height: kind === 'audio' ? 0 : Number(v?.height) || 0,
    fps: Number(fps) || 0, codec: String((kind === 'audio' ? a?.codec_name : v?.codec_name) || 'unknown').toUpperCase(),
    ...(a ? { audioCodec: String(a.codec_name || '').toUpperCase(), sampleRate: Number(a.sample_rate) || 0, channels: Number(a.channels) || 0 } : {}),
    ...(Number(format.bit_rate) ? { bitrate: Number(format.bit_rate) } : {}), size: Number(file.size) || undefined,
    folderId: null, tags: [], addedAt: new Date().toISOString(), proxyStatus,
    ...(v?.color_space ? { colorSpace: String(v.color_space) } : {}), hasAudio: !!a, originalName: safeOrig,
    ...(error ? { description: error } : {}),
  };
}

export async function importUploadedFiles(files) {
  const out = [];
  for (const f of files) {
    try { out.push(await importUploadedFile(f)); }
    catch (err) { out.push({ error: err.message, originalName: f.originalname }); }
  }
  return out;
}

/** Returns the subset of file names that are missing from data/media (offline media). */
export function missingMediaFiles(fileNames = []) {
  return [...new Set((fileNames || []).map(n => path.basename(String(n || ''))).filter(Boolean))].filter(name => !fs.existsSync(path.join(MEDIA_DIR, name)));
}

export const systemInfo = () => ({
  ffmpeg: FFMPEG, ffprobe: FFPROBE, platform: process.platform, arch: process.arch,
  node: process.version, dataDir: DATA_DIR, nativeMacOSBuild: false,
  capabilities: { h264: true, h265: true, prores: true, dnxhr: true, av1: true, vp9: true, aac: true, opus: true, wav: true, mp3: true, proxies: true, webPreview: true, ebur128: true, backups: true, interchange: true, luts: true },
});
