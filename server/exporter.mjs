// Real render pipeline: turns the shared project document into FFmpeg filter graphs.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffprobeStatic from 'ffprobe-static';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { getLutMeta, lutFilePath, parseCube } from './luts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
const FFPROBE = ffprobeStatic.path;
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');
export const FONT_FILE = path.join(ROOT_DIR, 'assets', 'fonts', 'Inter.ttf');
const FONT_MONO = path.join(ROOT_DIR, 'assets', 'fonts', 'IBMPlexMono-Medium.ttf');
void FONT_MONO;

// ---------------------------------------------------------------------------
// Grades
// ---------------------------------------------------------------------------
function defaultGrade(o = {}) {
  return { temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, saturation: 0, vibrance: 0, hue: 0, lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0], lut: 'none', window: { enabled: false }, ...o };
}
function combineGrades(nodes = []) {
  const out = defaultGrade();
  for (const n of nodes.filter(n => n.enabled)) {
    const g = n.grade || defaultGrade();
    out.temperature += g.temperature || 0; out.tint += g.tint || 0; out.exposure += g.exposure || 0;
    out.highlights += g.highlights || 0; out.shadows += g.shadows || 0; out.whites += g.whites || 0; out.blacks += g.blacks || 0; out.hue += g.hue || 0; out.vibrance += g.vibrance || 0;
    out.contrast = (1 + out.contrast / 100) * (1 + g.contrast / 100) * 100 - 100;
    out.saturation = (1 + out.saturation / 100) * (1 + g.saturation / 100) * 100 - 100;
    for (let i = 0; i < 3; i++) { out.lift[i] += g.lift?.[i] || 0; out.gamma[i] += g.gamma?.[i] || 0; out.gain[i] += g.gain?.[i] || 0; }
    if (g.lut && g.lut !== 'none') out.lut = g.lut;
  }
  return out;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function gradeFilters(g) {
  const f = [];
  const gainAvg = (g.gain[0] + g.gain[1] + g.gain[2]) / 3, liftAvg = (g.lift[0] + g.lift[1] + g.lift[2]) / 3, gamAvg = (g.gamma[0] + g.gamma[1] + g.gamma[2]) / 3;
  const brightness = g.exposure * 0.13 + (g.whites - g.blacks) / 600 + gainAvg * 0.22 + liftAvg * 0.14;
  const contrast = 1 + g.contrast / 100 * 0.65 + (g.highlights - g.shadows) / 520;
  const saturation = 1 + g.saturation / 100 * 0.85 + g.vibrance / 200;
  const gamma = clamp(1 - gamAvg * 0.35 + g.shadows / 350, 0.3, 3);
  if (Math.abs(brightness) + Math.abs(contrast - 1) + Math.abs(saturation - 1) + Math.abs(gamma - 1) > 0.004) f.push(`eq=contrast=${contrast.toFixed(3)}:brightness=${brightness.toFixed(3)}:saturation=${saturation.toFixed(3)}:gamma=${gamma.toFixed(3)}`);
  if (Math.abs(g.temperature) > 0.5) f.push(`colortemperature=temperature=${Math.round(clamp(6500 - g.temperature * 28, 1800, 12000))}:pl=0.5`);
  const rs = clamp(g.lift[0] * 0.8 + g.shadows / 420, -1, 1), gs = clamp(g.lift[1] * 0.8 + g.shadows / 420 + g.tint / 520, -1, 1), bs = clamp(g.lift[2] * 0.8 + g.shadows / 420, -1, 1);
  const rm = clamp(g.gamma[0] * 0.7 + g.tint / 500, -1, 1), gm = clamp(g.gamma[1] * 0.7 - g.tint / 500, -1, 1), bm = clamp(g.gamma[2] * 0.7, -1, 1);
  const rh = clamp(g.gain[0] * 0.8 + g.highlights / 420, -1, 1), gh = clamp(g.gain[1] * 0.8 + g.highlights / 420 + g.tint / 600, -1, 1), bh = clamp(g.gain[2] * 0.8 + g.highlights / 420, -1, 1);
  if ([rs, gs, bs, rm, gm, bm, rh, gh, bh].some(v => Math.abs(v) > 0.01)) f.push(`colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}:rm=${rm.toFixed(3)}:gm=${gm.toFixed(3)}:bm=${bm.toFixed(3)}:rh=${rh.toFixed(3)}:gh=${gh.toFixed(3)}:bh=${bh.toFixed(3)}`);
  if (Math.abs(g.hue) > 0.5) f.push(`hue=h=${g.hue.toFixed(1)}`);
  const lutFilter = resolveLutFilter(g.lut);
  if (lutFilter) f.push(lutFilter);
  return f;
}

// FFmpeg filter option values need backslash escaping for : , ; [ ] ' and backslashes.
function escapeFilterValue(s) {
  return String(s).replace(/\\/g, '/').replace(/[':;,()\[\]]/g, ch => `\\${ch}`);
}
/**
 * Resolves a grade LUT reference to an FFmpeg filter. Imported LUTs (user:<id>) are linked, not baked:
 * 3D cubes use lut3d, 1D cubes use lut1d. Built-in looks are already baked into the numeric grade.
 * Throws a clear error when a referenced .cube file is missing from the library.
 */
function resolveLutFilter(ref) {
  if (!ref || ref === 'none' || !String(ref).startsWith('user:')) return null;
  const id = String(ref).slice(5);
  const meta = getLutMeta(id);
  const file = lutFilePath(id);
  if (!meta || !file) {
    const name = meta?.name || id;
    const err = new Error(`LUT “${name}” is missing from the LUT library. Re-import the .cube file or remove the LUT from the color node before exporting.`);
    err.status = 400; throw err;
  }
  const opt = `file=${escapeFilterValue(file)}`;
  return meta.kind === '1d' ? `lut1d=${opt}` : `lut3d=${opt}:interp=trilinear`;
}

// ---------------------------------------------------------------------------
// Fusion plan evaluation (mirrors src/lib/fusion.ts)
// ---------------------------------------------------------------------------
const eFilters = () => ({ blur: 0, exposure: 0, contrast: 0, saturation: 0, temperature: 0 });
const eTransform = () => ({ scale: 100, x: 0, y: 0, angle: 0 });
function evalFusion(comp) {
  const empty = () => ({ usesSource: false, baseFilters: eFilters(), baseOpacity: 1, baseTransform: eTransform(), layers: [] });
  if (!comp?.nodes?.length) return empty();
  const memo = new Map(); const visiting = new Set(); const byId = new Map(comp.nodes.map(n => [n.id, n]));
  const incoming = (id, ports) => comp.edges.filter(e => e.to === id && ports.includes(e.toPort));
  const apply = (plan, fn, fnT) => { const n = structuredClone(plan); if (n.usesSource) { fn(n.baseFilters); fnT?.(n.baseTransform); return n; } if (n.layers.length) { const l = n.layers[n.layers.length - 1]; fn(l.filters); fnT?.(l.transform); } return n; };
  const visit = (id) => {
    if (memo.has(id)) return memo.get(id); if (visiting.has(id)) return empty();
    const node = byId.get(id); if (!node) return empty(); visiting.add(id);
    const p = node.params || {}; let plan = empty();
    if (!node.enabled) { visiting.delete(id); return empty(); }
    const unary = () => { const ins = comp.edges.filter(e => e.to === node.id); return ins.length ? visit(ins[0].from) : empty(); };
    switch (node.type) {
      case 'MediaIn': plan = empty(); plan.usesSource = true; break;
      case 'Background': plan = empty(); plan.layers.push({ id: node.id, kind: 'solid', filters: eFilters(), opacity: clamp(Number(p.alpha ?? 100) / 100, 0, 1), transform: eTransform(), color: String(p.color || '#000000') }); break;
      case 'Text+': plan = empty(); plan.layers.push({ id: node.id, kind: 'text', filters: eFilters(), opacity: 1, transform: eTransform(), color: String(p.color || '#ffffff'), text: { text: String(p.text ?? 'TEXT'), size: Number(p.size ?? 64), color: String(p.color || '#ffffff'), x: Number(p.x ?? 0.5), y: Number(p.y ?? 0.5), tracking: Number(p.tracking ?? 0) } }); break;
      case 'Blur': plan = apply(unary(), f => { f.blur += clamp(Number(p.amount ?? 12), 0, 80); }); break;
      case 'Glow': { const blend = clamp(Number(p.blend ?? 45) / 100, 0, 1); plan = apply(unary(), f => { f.blur += clamp(Number(p.amount ?? 20), 0, 80) * 0.09; f.exposure += 0.06 * blend; f.contrast *= 1 - blend * 0.12; }); break; }
      case 'ColorCorrector': plan = apply(unary(), f => { f.exposure += Number(p.exposure ?? 0); f.contrast = (1 + f.contrast / 100) * (1 + Number(p.contrast ?? 0) / 100) * 100 - 100; f.saturation = (1 + f.saturation / 100) * (1 + Number(p.saturation ?? 0) / 100) * 100 - 100; f.temperature += Number(p.temperature ?? 0); }); break;
      case 'Transform': plan = apply(unary(), () => {}, t => { t.scale *= Number(p.size ?? 100) / 100; t.x += Number(p.centerX ?? 0); t.y += Number(p.centerY ?? 0); t.angle += Number(p.angle ?? 0); }); break;
      case 'Tracker': plan = unary(); break;
      case 'MediaOut': plan = unary(); break;
      case 'Merge': {
        const bgE = incoming(node.id, ['background']); const fgE = incoming(node.id, ['foreground']); const all = comp.edges.filter(e => e.to === node.id);
        const bg = bgE.length ? visit(bgE[0].from) : empty(); const fgEdge = fgE[0] || all.find(e => !bgE.includes(e)); const fg = fgEdge ? visit(fgEdge.from) : empty();
        const blend = clamp(Number(p.blend ?? 100) / 100, 0, 1), mcx = Number(p.centerX ?? 0), mcy = Number(p.centerY ?? 0), msize = Number(p.size ?? 100) / 100;
        let base;
        if (bg.usesSource) base = structuredClone(bg); else if (fg.usesSource) base = { usesSource: true, baseFilters: structuredClone(fg.baseFilters), baseOpacity: fg.baseOpacity, baseTransform: structuredClone(fg.baseTransform), layers: [] }; else base = empty();
        base.usesSource = bg.usesSource || fg.usesSource;
        if (!bg.usesSource) base.layers.push(...structuredClone(bg.layers));
        if (fg.usesSource) {
          const layer = { id: `merge_src_${node.id}`, kind: 'source', filters: structuredClone(fg.baseFilters), opacity: fg.baseOpacity * blend, transform: { scale: fg.baseTransform.scale * msize, x: fg.baseTransform.x + mcx, y: fg.baseTransform.y + mcy, angle: fg.baseTransform.angle } };
          if (bg.usesSource) base.layers.push(layer); else { base.baseFilters = structuredClone(fg.baseFilters); base.baseTransform = layer.transform; base.baseOpacity = fg.baseOpacity; }
        }
        for (const l of structuredClone(fg.layers)) { l.opacity *= blend; l.transform.x += mcx; l.transform.y += mcy; l.transform.scale *= msize; base.layers.push(l); }
        plan = base; break;
      }
      default: plan = unary();
    }
    visiting.delete(id); memo.set(id, plan); return plan;
  };
  const outs = comp.nodes.filter(n => n.type === 'MediaOut');
  if (outs.length) return visit(outs[outs.length - 1].id) || empty();
  const sink = [...comp.nodes].reverse().find(n => !comp.edges.some(e => e.from === n.id)) || comp.nodes[comp.nodes.length - 1];
  return visit(sink.id) || empty();
}
function fxToFilters(f) {
  const out = [];
  if (f.blur > 0.05) out.push(`gblur=sigma=${Math.min(f.blur, 60).toFixed(2)}`);
  const brightness = Math.pow(2, f.exposure * 0.65) * (1 + f.temperature * 0.0012);
  const contrast = 1 + f.contrast / 100 * 0.7;
  const saturation = 1 + f.saturation / 100 * 0.85;
  if (Math.abs(brightness - 1) + Math.abs(contrast - 1) + Math.abs(saturation - 1) > 0.004) out.push(`eq=brightness=${(brightness - 1).toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
  if (Math.abs(f.temperature) > 0.5) out.push(`colortemperature=temperature=${Math.round(clamp(6500 - f.temperature * 28, 1800, 12000))}:pl=0.5`);
  return out;
}

// ---------------------------------------------------------------------------
// Text and graphic layers rendered to PNG with sharp
// ---------------------------------------------------------------------------
function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
async function textPng(text, opts) {
  const { size, color = '#ffffff', weight = 700, width, align = 'left', spacing = 0, lineSpacing = 0 } = opts;
  const lines = String(text).split('\n');
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#ffffff';
  const imgs = [];
  for (let i = 0; i < lines.length; i++) {
    const weightWord = weight >= 750 ? 'ExtraBold' : weight >= 650 ? 'Bold' : weight >= 550 ? 'SemiBold' : 'Regular';
    const markup = `<span foreground="${safeColor}" font_desc="Inter ${weightWord} ${Math.max(4, Math.round(size))}px" letter-spacing="${spacing}">${esc(lines[i])}</span>`;
    const buf = await sharp({ text: { text: markup, font: 'Inter', fontfile: FONT_FILE, width: Math.max(10, width || 1200), rgba: true, align, wrap: 'word-char' } }).png().toBuffer();
    imgs.push(buf);
  }
  if (imgs.length === 1) return sharp(imgs[0]).png().toBuffer();
  const metas = await Promise.all(imgs.map(b => sharp(b).metadata()));
  const w = Math.max(...metas.map(m => m.width || 1)); const gap = Math.round(lineSpacing || size * 0.08);
  const h = metas.reduce((s, m) => s + (m.height || 0), 0) + gap * (imgs.length - 1);
  const comps = []; let y = 0;
  imgs.forEach((b, i) => { const mw = metas[i].width || 0; const left = align === 'center' ? Math.round((w - mw) / 2) : align === 'right' ? w - mw : 0; comps.push({ input: b, left, top: y }); y += (metas[i].height || 0) + gap; });
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(comps).png().toBuffer();
}

async function titleLayerPng(title, W, H) {
  const S = H / 1080;
  const style = title.styleId || 'cinematic';
  const sizeMap = { large: 112, medium: 70, small: 40 };
  const mainPx = Math.round((title.size === 'large' ? 112 : title.size === 'medium' ? 70 : 40) * S * (style === 'cinematic' ? 1.08 : style === 'editorial' ? 1.0 : 1));
  const subPx = Math.round(Math.max(15 * S, mainPx * 0.24));
  const color = title.color || '#ffffff'; const accent = title.accent || '#f0a24b';
  const align = title.align || 'center';
  const xNorm = title.x ?? 0.5; const yNorm = title.y ?? 0.46;
  const maxW = Math.round(W * (align === 'center' ? 0.86 : 0.8));
  const mainSpacing = style === 'cinematic' ? Math.round(mainPx * 38) : style === 'editorial' ? 0 : Math.round(mainPx * 18);
  const main = await textPng(title.text || '', { size: mainPx, color, weight: style === 'editorial' ? 800 : 700, width: maxW, align: align === 'center' ? 'center' : 'left', spacing: mainSpacing, lineSpacing: mainPx * 0.06 });
  const mainMeta = await sharp(main).metadata();
  const mw = mainMeta.width || 0; const mh = mainMeta.height || 0;
  const left = align === 'center' ? Math.round(W * xNorm - mw / 2) : align === 'right' ? Math.round(W * xNorm - mw) : Math.round(W * xNorm);
  const top = Math.round(H * yNorm - mh / 2);
  const comps = [];
  let deco = '';
  if (style === 'cinematic') {
    deco += `<defs><linearGradient id="sc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.42"/><stop offset="0.35" stop-color="#000" stop-opacity="0.05"/><stop offset="0.62" stop-color="#000" stop-opacity="0.12"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#sc)"/>`;
    deco += `<rect x="${Math.round(W * 0.5 - 26 * S)}" y="${top - Math.round(42 * S)}" width="${Math.round(52 * S)}" height="${Math.max(2, Math.round(3 * S))}" fill="${accent}"/>`;
  } else if (style === 'lowerThird') {
    const panelW = Math.round(Math.min(W * 0.62, mw + 110 * S)); const panelH = Math.round(mh + (title.subtext ? 96 : 60) * S);
    deco += `<defs><linearGradient id="lt" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#05080d" stop-opacity="0.82"/><stop offset="0.8" stop-color="#05080d" stop-opacity="0.55"/><stop offset="1" stop-color="#05080d" stop-opacity="0"/></linearGradient></defs><rect x="${left - 34}" y="${top - 30}" width="${panelW + 70}" height="${panelH}" rx="${Math.round(4 * S)}" fill="url(#lt)"/><rect x="${left - 34}" y="${top - 30}" width="${Math.max(3, Math.round(5 * S))}" height="${panelH}" fill="${accent}"/>`;
  } else if (style === 'editorial') {
    deco += `<defs><linearGradient id="ed" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.7" stop-color="#000" stop-opacity="0.12"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs><rect x="0" y="0" width="${W}" height="${H}" fill="url(#ed)"/><rect x="${left}" y="${top - Math.round(36 * S)}" width="${Math.round(54 * S)}" height="${Math.max(3, Math.round(4 * S))}" fill="${accent}"/>`;
  } else {
    deco += `<rect x="${left}" y="${top - 30 * S}" width="${Math.round(36 * S)}" height="${Math.max(3, 3 * S)}" fill="${accent}"/>`;
  }
  if (deco) comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${deco}</svg>`), left: 0, top: 0 });
  comps.push({ input: main, left, top });
  if (title.subtext) {
    const sub = await textPng(title.subtext, { size: subPx, color: style === 'cinematic' ? 'rgba(255,255,255,0.82)' : accent, weight: 600, width: maxW, align: align === 'center' ? 'center' : 'left', spacing: Math.round(subPx * 34) });
    const sm = await sharp(sub).metadata(); const sw = sm.width || 0;
    const sLeft = align === 'center' ? Math.round(W * xNorm - sw / 2) : align === 'right' ? Math.round(W * xNorm - sw) : Math.round(W * xNorm);
    const gap = style === 'cinematic' ? Math.round(30 * S) : Math.round(20 * S);
    comps.push({ input: sub, left: sLeft, top: top + mh + gap });
  }
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(comps).png().toBuffer();
}

async function fxTextLayerPng(layer, W, H) {
  const t = layer.text; const S = H / 1080; const px = Math.max(18, Math.round(t.size * S * 1.35));
  const txt = await textPng(t.text, { size: px, color: t.color || '#ffffff', weight: 700, width: Math.round(W * 0.86), align: 'center', spacing: Math.round(t.tracking || 0) });
  const meta = await sharp(txt).metadata(); const tw = meta.width || 0; const th = meta.height || 0;
  const left = Math.round(clamp(t.x, 0, 1) * W - tw / 2); const top = Math.round(clamp(t.y, 0, 1) * H - th / 2);
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: txt, left, top }]).png().toBuffer();
}

async function captionPng(text, W, H) {
  const S = H / 1080; const px = Math.max(18, Math.round(39 * S));
  const txt = await textPng(text, { size: px, color: '#ffffff', weight: 600, width: Math.round(W * 0.76), align: 'center', lineSpacing: px * 0.18 });
  const meta = await sharp(txt).metadata(); const tw = meta.width || 0; const th = meta.height || 0;
  const padX = Math.round(26 * S), padY = Math.round(13 * S);
  const boxW = Math.min(W - 24, tw + padX * 2); const boxH = th + padY * 2;
  const left = Math.round((W - boxW) / 2); const top = Math.round(H * 0.9 - boxH / 2);
  const panel = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${boxW}" height="${boxH}"><rect x="0" y="0" width="${boxW}" height="${boxH}" rx="${Math.round(7 * S)}" fill="#05070b" fill-opacity="0.72"/><rect x="0" y="0" width="${Math.max(3, Math.round(4 * S))}" height="${boxH}" fill="#e8612c"/></svg>`);
  const buf = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: panel, left, top }, { input: txt, left: Math.round((W - tw) / 2), top: top + padY }]).png().toBuffer();
  return buf;
}

// ---------------------------------------------------------------------------
// Render job creation
// ---------------------------------------------------------------------------
const safeName = (s) => String(s || 'render').replace(/[^a-zA-Z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'render';
const mediaPathFor = (project, media) => {
  const base = path.basename(media.fileName || decodeURIComponent(media.url || ''));
  const direct = path.join(DATA_DIR, 'media', base);
  if (fs.existsSync(direct)) return direct;
  // Some clients may reference proxy URLs; fall back to the base file.
  const stripped = path.basename((media.url || '').replace(/\?.*$/, ''));
  const p2 = path.join(DATA_DIR, 'media', stripped);
  if (fs.existsSync(p2)) return p2;
  return null;
};

export async function buildRenderPlan(project, settings, range) {
  const projFps = project.settings?.fps || 24;
  const fps = Number(settings.fps) || projFps;
  const W = Math.max(16, Math.round(Number(settings.width) / 2) * 2);
  const H = Math.max(16, Math.round(Number(settings.height) / 2) * 2);
  const endFrame = project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const tStart = range ? Math.max(0, range.startFrame / projFps) : 0;
  const tEnd = range ? Math.min(endFrame / projFps, range.endFrame / projFps) : endFrame / projFps;
  const dur = Math.max(0.1, tEnd - tStart);
  const format = settings.format || 'mp4';
  const includeVideo = settings.exportVideo !== false && !['wav', 'mp3'].includes(format);

  // Fail before creating temp work when a clip references an imported LUT whose .cube file is gone.
  if (includeVideo) for (const clip of project.clips) {
    if (clip.kind === 'title' || !clip.gradeNodes?.length) continue;
    resolveLutFilter(combineGrades(clip.gradeNodes).lut);
  }

  const filters = []; const inputs = []; let inputIdx = 0;
  const jobDir = path.join(DATA_DIR, 'tmp', `render_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(jobDir, { recursive: true });
  let layerCount = 0; let baseLabel = null;
  if (includeVideo) {
    filters.push(`color=c=black:s=${W}x${H}:r=${fps}:d=${dur.toFixed(3)}[base0]`);
    baseLabel = 'base0';
  }
  let pngCount = 0;
  const writePng = async (buf) => { const p = path.join(jobDir, `layer_${++pngCount}.png`); await fs.promises.writeFile(p, buf); return p; };
  const addInput = (args) => { const idx = inputIdx++; inputs.push(...args); return idx; };

  const addOverlayLayer = (label, segStart, segDur) => {
    const k = ++layerCount; const next = `base${k}`;
    filters.push(`[${baseLabel}][${label}]overlay=x=0:y=0:eof_action=pass:enable='between(t,${segStart.toFixed(3)},${(segStart + segDur).toFixed(3)})'[${next}]`);
    baseLabel = next;
  };

  if (includeVideo) {
    const videoTracks = project.tracks.filter(t => t.kind === 'video').map(t => t.id).reverse(); // V1, V2, V3
    const scaleToCanvas = `scale=${W}:${H}:force_original_aspect_ratio=decrease`;
    for (const trackId of videoTracks) {
      const clips = project.clips.filter(c => c.trackId === trackId).sort((a, b) => a.start - b.start);
      for (const clip of clips) {
        const clipStartS = clip.start / projFps; const clipEndS = (clip.start + clip.duration) / projFps;
        const visStartAbs = Math.max(clipStartS, tStart); const visEndAbs = Math.min(clipEndS, tEnd);
        const segDur = visEndAbs - visStartAbs; if (segDur <= 0.01) continue;
        const segStart = visStartAbs - tStart;
        const offsetIn = visStartAbs - clipStartS; const offsetOut = clipEndS - visEndAbs;
        const rawFadeIn = Math.max(clip.fadeIn || 0, clip.transitionIn ? (clip.transitionIn.duration || 0) : 0) / projFps;
        const rawFadeOut = Math.max(clip.fadeOut || 0, clip.transitionOut ? (clip.transitionOut.duration || 0) : 0) / projFps;
        const fadeIn = Math.min(segDur / 2, Math.max(0, rawFadeIn - offsetIn));
        const fadeOut = Math.min(segDur / 2, Math.max(0, rawFadeOut - offsetOut));
        const clipOpacity = (clip.opacity ?? 100) / 100 * ((clip.transform?.opacity ?? 100) / 100);

        if (clip.kind === 'title') {
          if (!clip.title) continue;
          const png = await writePng(await titleLayerPng(clip.title, W, H));
          const idx = addInput(['-loop', '1', '-framerate', String(fps), '-t', (segDur + 0.15).toFixed(3), '-i', png]);
          const chain = [`[${idx}:v]trim=duration=${segDur.toFixed(3)},setpts=PTS-STARTPTS,format=rgba`];
          if (clipOpacity < 0.999) chain.push(`colorchannelmixer=aa=${clipOpacity.toFixed(3)}`);
          if (fadeIn > 0.01) chain.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1`);
          if (fadeOut > 0.01) chain.push(`fade=t=out:st=${Math.max(0, segDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1`);
          chain.push(`setpts=PTS-STARTPTS+${segStart.toFixed(3)}/TB`);
          const lab = `v${++pngCount}`; filters.push(`${chain.join(',')}[${lab}]`);
          addOverlayLayer(lab, segStart, segDur);
          continue;
        }

        const media = project.media.find(m => m.id === clip.mediaId);
        if (!media) continue;
        const mpath = mediaPathFor(project, media);
        if (!mpath) throw new Error(`Media offline: ${media.name}. Re-link or re-import the file before rendering.`);

        const speed = Math.max(0.05, clip.speed || 1);
        const srcStart = (clip.sourceIn || 0) / projFps + offsetIn * speed;
        const grade = combineGrades(clip.gradeNodes);
        const plan = evalFusion(clip.fusion);
        const fx = [...gradeFilters(grade), ...fxToFilters(plan.baseFilters)];
        const tScale = ((clip.transform?.scale ?? 100) / 100) * ((plan.baseTransform?.scale ?? 100) / 100);
        const angle = (clip.transform?.rotation || 0) + (plan.baseTransform?.angle || 0);
        const xOff = ((clip.transform?.positionX || 0) + (plan.baseTransform?.x || 0)) * W / 100;
        const yOff = ((clip.transform?.positionY || 0) + (plan.baseTransform?.y || 0)) * H / 100;
        const baseOpacity = clipOpacity * (plan.baseOpacity ?? 1);

        const makeMediaLayer = async (layerM, fxs, opacity, tScaleV, xOffV, yOffV, angleV) => {
          let idx;
          let isImage = media.kind === 'image';
          if (isImage) idx = addInput(['-loop', '1', '-framerate', String(fps), '-t', (segDur + 0.15).toFixed(3), '-i', mpath]);
          else idx = addInput(['-i', mpath]);
          const chain = [];
          if (isImage) chain.push(`[${idx}:v]trim=duration=${segDur.toFixed(3)},setpts=PTS-STARTPTS`);
          else {
            chain.push(`[${idx}:v]trim=start=${srcStart.toFixed(4)}:duration=${(segDur * speed).toFixed(4)},setpts=PTS-STARTPTS`);
            if (Math.abs(speed - 1) > 0.001) chain.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(3)}`);
            chain.push(`trim=duration=${segDur.toFixed(3)}`, `fps=${fps}`);
          }
          // For a full-frame clip with scale 1, cover the canvas and crop (no letterbox), like Resolve's default fit/fill.
          if (tScaleV === 1 && Math.abs(angleV) < 0.01) chain.push(`scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`);
          else { chain.push(scaleToCanvas, `scale=iw*${tScaleV.toFixed(4)}:ih*${tScaleV.toFixed(4)}`); }
          chain.push('format=rgba');
          if (fxs.length) chain.push(...fxs);
          if (Math.abs(angleV) > 0.01) chain.push(`rotate=${(angleV * Math.PI / 180).toFixed(5)}:ow=rotw(iw):oh=roth(ih):c=none`);
          if (opacity < 0.999) chain.push(`colorchannelmixer=aa=${opacity.toFixed(3)}`);
          if (fadeIn > 0.01) chain.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1`);
          if (fadeOut > 0.01) chain.push(`fade=t=out:st=${Math.max(0, segDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1`);
          chain.push(`setpts=PTS-STARTPTS+${segStart.toFixed(3)}/TB`);
          const lab = `v${++pngCount}`; filters.push(`${chain.join(',')}[${lab}]`);
          const k = ++layerCount; const next = `base${k}`;
          filters.push(`[${baseLabel}][${lab}]overlay=x=(W-w)/2+${xOffV.toFixed(1)}:y=(H-h)/2+${yOffV.toFixed(1)}:eof_action=pass:enable='between(t,${segStart.toFixed(3)},${(segStart + segDur).toFixed(3)})'[${next}]`);
          baseLabel = next;
        };

        await makeMediaLayer(media, fx, baseOpacity, tScale, xOff, yOff, angle);

        for (const layer of plan.layers || []) {
          const lOp = (layer.opacity ?? 1) * clipOpacity;
          if (lOp <= 0.002) continue;
          if (layer.kind === 'source') {
            const lt = layer.transform || { scale: 100, x: 0, y: 0, angle: 0 };
            await makeMediaLayer(media, [...gradeFilters(grade), ...fxToFilters(layer.filters || eFilters())], lOp, (lt.scale / 100) * ((clip.transform?.scale ?? 100) / 100), xOff + lt.x * W / 100, yOff + lt.y * H / 100, angle + (lt.angle || 0));
          } else if (layer.kind === 'text' && layer.text) {
            const png = await writePng(await fxTextLayerPng(layer, W, H));
            const idx = addInput(['-loop', '1', '-framerate', String(fps), '-t', (segDur + 0.15).toFixed(3), '-i', png]);
            const chain = [`[${idx}:v]trim=duration=${segDur.toFixed(3)},setpts=PTS-STARTPTS,format=rgba,colorchannelmixer=aa=${lOp.toFixed(3)}`];
            if (fadeIn > 0.01) chain.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1`);
            if (fadeOut > 0.01) chain.push(`fade=t=out:st=${Math.max(0, segDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1`);
            chain.push(`setpts=PTS-STARTPTS+${segStart.toFixed(3)}/TB`);
            const lab = `v${++pngCount}`; filters.push(`${chain.join(',')}[${lab}]`); addOverlayLayer(lab, segStart, segDur);
          } else if (layer.kind === 'solid') {
            const hex = String(layer.color || '#000000').replace('#', '').slice(0, 6).padEnd(6, '0');
            const k = ++layerCount; const lab = `sol${k}`;
            const chain = [`color=c=0x${hex}:s=${W}x${H}:r=${fps}:d=${segDur.toFixed(3)},format=rgba,colorchannelmixer=aa=${lOp.toFixed(3)}`];
            if (fadeIn > 0.01) chain.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}:alpha=1`);
            if (fadeOut > 0.01) chain.push(`fade=t=out:st=${Math.max(0, segDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}:alpha=1`);
            chain.push(`setpts=PTS-STARTPTS+${segStart.toFixed(3)}/TB`);
            filters.push(`${chain.join(',')}[${lab}]`); addOverlayLayer(lab, segStart, segDur);
          }
        }
      }
    }

    // Burned-in subtitles
    if (settings.burnSubtitles && Array.isArray(project.captions)) {
      for (const cue of project.captions.filter(c => c.enabled !== false)) {
        const cs = cue.start / projFps, ce = cue.end / projFps;
        const vs = Math.max(cs, tStart), ve = Math.min(ce, tEnd); const sd = ve - vs; if (sd <= 0.02) continue;
        const png = await writePng(await captionPng(cue.text, W, H));
        const idx = addInput(['-loop', '1', '-framerate', String(fps), '-t', (sd + 0.15).toFixed(3), '-i', png]);
        const lab = `v${++pngCount}`; const ss = vs - tStart;
        filters.push(`[${idx}:v]trim=duration=${sd.toFixed(3)},setpts=PTS-STARTPTS,format=rgba,setpts=PTS-STARTPTS+${ss.toFixed(3)}/TB[${lab}]`);
        addOverlayLayer(lab, ss, sd);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Audio mix
  // -------------------------------------------------------------------------
  const audioLabels = []; let audioCount = 0;
  if (settings.exportAudio !== false) {
    const strips = project.mixer?.strips || []; const anySolo = strips.some(s => s.solo);
    const master = project.mixer?.master || { faderDb: 0, muted: false, limiter: true };
    if (!master.muted) {
      for (const clip of project.clips) {
        if (clip.kind !== 'audio' && !clip.includeAudio) continue;
        const clipStartS = clip.start / projFps; const clipEndS = (clip.start + clip.duration) / projFps;
        const visStartAbs = Math.max(clipStartS, tStart); const visEndAbs = Math.min(clipEndS, tEnd); const segDur = visEndAbs - visStartAbs; if (segDur <= 0.01) continue;
        const strip = strips.find(s => s.trackId === clip.trackId) || strips[0];
        const track = project.tracks.find(t => t.id === clip.trackId);
        if (track?.muted || strip?.muted) continue;
        if (anySolo && !strip?.solo) continue;
        const media = project.media.find(m => m.id === clip.mediaId); if (!media) continue;
        if (!(media.kind === 'audio' || media.hasAudio || media.kind === 'video')) continue;
        const mpath = mediaPathFor(project, media); if (!mpath) continue;
        const idx = addInput(['-i', mpath]);
        const segStart = visStartAbs - tStart; const offsetIn = visStartAbs - clipStartS; const offsetOut = clipEndS - visEndAbs;
        const speed = Math.max(0.05, clip.speed || 1); const srcStart = (clip.sourceIn || 0) / projFps + offsetIn * speed;
        const rawFi = (clip.fadeIn || 0) / projFps, rawFo = (clip.fadeOut || 0) / projFps;
        const fi = Math.min(segDur / 2, Math.max(0, rawFi - offsetIn)); const fo = Math.min(segDur / 2, Math.max(0, rawFo - offsetOut));
        const db = (clip.volume || 0) + (strip?.faderDb ?? 0);
        const chain = [`[${idx}:a]atrim=start=${srcStart.toFixed(4)}:duration=${(segDur * speed).toFixed(4)},asetpts=PTS-STARTPTS`];
        if (Math.abs(speed - 1) > 0.001) {
          let sp = speed; while (sp > 2) { chain.push('atempo=2'); sp /= 2; } while (sp < 0.5) { chain.push('atempo=0.5'); sp /= 0.5; }
          if (Math.abs(sp - 1) > 0.001) chain.push(`atempo=${sp.toFixed(3)}`);
        }
        chain.push('aresample=48000', 'aformat=channel_layouts=stereo', `atrim=duration=${segDur.toFixed(3)}`, 'asetpts=PTS-STARTPTS');
        if (Math.abs(db) > 0.05) chain.push(`volume=${db.toFixed(2)}dB`);
        if (strip?.eqEnabled && strip.eqBands) {
          strip.eqBands.forEach((b, i) => {
            if (Math.abs(b.gain) < 0.05) return;
            if (i === 0) chain.push(`bass=g=${b.gain.toFixed(2)}:f=${b.freq}:width_type=q:w=${b.q || 1}`);
            else if (i === strip.eqBands.length - 1) chain.push(`treble=g=${b.gain.toFixed(2)}:f=${b.freq}:width_type=q:w=${b.q || 1}`);
            else chain.push(`equalizer=f=${b.freq}:t=q:w=${b.q || 1}:g=${b.gain.toFixed(2)}`);
          });
        }
        if (strip?.compEnabled) chain.push(`acompressor=threshold=${Math.pow(10, (strip.threshold ?? -18) / 20).toFixed(4)}:ratio=${strip.ratio ?? 3}:attack=${strip.attack ?? 10}:release=${strip.release ?? 160}:makeup=${Math.pow(10, (strip.makeup ?? 0) / 20).toFixed(3)}`);
        if (fi > 0.01) chain.push(`afade=t=in:st=0:d=${fi.toFixed(3)}`);
        if (fo > 0.01) chain.push(`afade=t=out:st=${Math.max(0, segDur - fo).toFixed(3)}:d=${fo.toFixed(3)}`);
        const pan = clamp(strip?.pan ?? 0, -1, 1); const theta = (pan + 1) * Math.PI / 4; const gl = Math.cos(theta).toFixed(3), gr = Math.sin(theta).toFixed(3);
        if (Math.abs(pan) > 0.01) chain.push(`pan=stereo|c0=${gl}*c0|c1=${gr}*c1`);
        const delayMs = Math.round(segStart * 1000);
        if (delayMs > 0) chain.push(`adelay=${delayMs}|${delayMs}`);
        chain.push(`atrim=duration=${dur.toFixed(3)}`);
        const lab = `a${++audioCount}`; filters.push(`${chain.join(',')}[${lab}]`); audioLabels.push(lab);
      }
    }
    const masterDb = master.faderDb ?? 0;
    if (audioLabels.length) {
      const mixChain = [`${audioLabels.map(l => `[${l}]`).join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0`];
      if (master.limiter !== false) mixChain.push('alimiter=limit=0.95:attack=5:release=50');
      if (Math.abs(masterDb) > 0.05) mixChain.push(`volume=${masterDb.toFixed(2)}dB`);
      mixChain.push(`atrim=duration=${dur.toFixed(3)}`, 'asetpts=PTS-STARTPTS');
      filters.push(`${mixChain.join(',')}[aout]`);
    } else {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${dur.toFixed(3)}[aout]`);
    }
  }

  // -------------------------------------------------------------------------
  // Codec arguments
  // -------------------------------------------------------------------------
  const quality = settings.quality || 'High';
  const crfMap = { Draft: 29, Standard: 24, High: 18, Master: 14 };
  const x264Preset = { Draft: 'veryfast', Standard: 'medium', High: 'slow', Master: 'slow' }[quality] || 'medium';
  const bitrate = Number(settings.bitrateKbps) > 0 ? Math.round(Number(settings.bitrateKbps)) : 0;
  const audioBr = Math.max(64, Math.round(Number(settings.audioBitrateKbps) || 192));
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', ...inputs, '-filter_complex', filters.join(';')];
  if (!includeVideo) args.push('-vn', '-map', '[aout]');
  else { args.push('-map', `[${baseLabel}]`); if (settings.exportAudio !== false) args.push('-map', '[aout]'); else args.push('-an'); }

  const codec = settings.codec || (format === 'webm' ? 'vp9' : format === 'mov' ? 'prores' : 'h264');
  if (includeVideo) {
    const evenW = Math.round(W / 2) * 2, evenH = Math.round(H / 2) * 2;
    if (codec === 'prores') {
      args.push('-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le');
    } else if (codec === 'dnxhr') {
      const dnxProfile = ['dnxhr_hqx', 'dnxhr_hq', 'dnxhr_sq'].includes(String(settings.dnxProfile)) ? String(settings.dnxProfile) : 'dnxhr_hqx';
      const tenBit = dnxProfile === 'dnxhr_hqx';
      const rate = dnxProfile === 'dnxhr_sq' ? '90M' : dnxProfile === 'dnxhr_hq' ? '180M' : (evenW * evenH >= 3840 * 2160 ? '440M' : '180M');
      args.push('-c:v', 'dnxhd', '-profile:v', dnxProfile, '-pix_fmt', tenBit ? 'yuv422p10le' : 'yuv422p', '-b:v', rate, '-vendor', 'avid');
    } else if (codec === 'av1') {
      // Software AV1 (libaom). Fast presets on purpose: AV1 encoding is much slower than H.264.
      args.push('-c:v', 'libaom-av1', '-cpu-used', quality === 'Draft' ? '8' : quality === 'Standard' ? '7' : '6', '-row-mt', '1', '-g', '120', '-pix_fmt', 'yuv420p');
      if (bitrate) args.push('-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.25)}k`, '-bufsize', `${bitrate * 2}k`);
      else args.push('-crf', String({ Draft: 46, Standard: 38, High: 30, Master: 20 }[quality] || 32), '-b:v', '0');
    } else if (codec === 'vp9') {
      args.push('-c:v', 'libvpx-vp9', '-b:v', bitrate ? `${bitrate}k` : '0', '-crf', String({ Draft: 38, Standard: 32, High: 27, Master: 19 }[quality] || 30), '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', '-pix_fmt', 'yuv420p');
    } else if (codec === 'h265') {
      args.push('-c:v', 'libx265', '-preset', x264Preset, '-crf', String(crfMap[quality] ?? 18), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-x265-params', 'log-level=error');
      if (bitrate) args.push('-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.25)}k`, '-bufsize', `${bitrate * 2}k`);
    } else {
      args.push('-c:v', 'libx264', '-preset', x264Preset, '-crf', String(crfMap[quality] ?? 18), '-pix_fmt', 'yuv420p', '-profile:v', 'high');
      if (bitrate) args.push('-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.25)}k`, '-bufsize', `${bitrate * 2}k`);
    }
    args.push('-r', String(fps));
  }
  const audioSr = [44100, 48000].includes(Number(settings.audioSampleRate)) ? Number(settings.audioSampleRate) : 48000;
  const pcmCodec = Number(settings.pcmBitDepth) === 16 ? 'pcm_s16le' : 'pcm_s24le';
  if (settings.exportAudio !== false) {
    if (format === 'wav') args.push('-c:a', pcmCodec, '-ar', String(audioSr));
    else if (format === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', `${Math.max(128, audioBr)}k`, '-ar', String(audioSr));
    else if (format === 'webm' || codec === 'vp9') args.push('-c:a', 'libopus', '-b:a', `${Math.min(256, audioBr)}k`, '-ar', String(audioSr));
    else if (format === 'mov' && (codec === 'prores' || codec === 'dnxhr' || settings.audioCodec === 'pcm')) args.push('-c:a', pcmCodec, '-ar', String(audioSr));
    else if (settings.audioCodec === 'pcm') args.push('-c:a', pcmCodec, '-ar', String(audioSr));
    else if (settings.audioCodec === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', `${Math.max(128, audioBr)}k`, '-ar', String(audioSr));
    else args.push('-c:a', 'aac', '-b:a', `${audioBr}k`, '-ar', String(audioSr));
  }
  if (format === 'mp4' || format === 'mov') args.push('-movflags', '+faststart');
  args.push('-t', dur.toFixed(3));
  const ext = format === 'wav' || format === 'mp3' ? format : format === 'webm' ? 'webm' : format === 'mov' ? 'mov' : 'mp4';
  const expectVideo = includeVideo; const expectAudio = settings.exportAudio !== false && !(settings.exportVideo === false && false);
  return { args, duration: dur, dir: jobDir, ext, filters, W, H, fps, expectVideo, expectAudio: settings.exportAudio !== false, codec, format: format };
}

/**
 * Bakes a grade to a 3D .cube LUT (17³, 33³ or 65³) by pushing the identity RGB lattice through the same
 * FFmpeg filter chain the exporter uses (including linked user LUTs), then writing a validated .cube text.
 */
export async function exportGradeCube(project, { clipId, nodeId, size, title } = {}) {
  if (!project || !Array.isArray(project.clips)) throw Object.assign(new Error('A project document is required.'), { status: 400 });
  const clip = project.clips.find(c => c.id === clipId);
  if (!clip || clip.kind === 'audio' || clip.kind === 'title') throw Object.assign(new Error('Select a picture clip to export its grade as a .cube LUT.'), { status: 400 });
  let grade;
  if (nodeId) {
    const node = (clip.gradeNodes || []).find(n => n.id === nodeId);
    if (!node) throw Object.assign(new Error('The selected color node was not found on this clip.'), { status: 400 });
    grade = combineGrades([{ enabled: true, grade: { ...defaultGrade(), ...(node.grade || {}) } }]);
  } else grade = combineGrades(clip.gradeNodes || []);
  const filters = gradeFilters(grade);
  const N = [17, 33, 65].includes(Number(size)) ? Number(size) : 33;
  const total = N ** 3;
  const inRgb = Buffer.alloc(total * 3);
  let k = 0;
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    inRgb[k++] = Math.round(255 * r / (N - 1)); inRgb[k++] = Math.round(255 * g / (N - 1)); inRgb[k++] = Math.round(255 * b / (N - 1));
  }
  let outRgb = inRgb;
  if (filters.length) {
    const dir = path.join(DATA_DIR, 'tmp', `lutexport_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    fs.mkdirSync(dir, { recursive: true });
    const rawPath = path.join(dir, 'lattice.rgb');
    try {
      fs.writeFileSync(rawPath, inRgb);
      const args = ['-hide_banner', '-v', 'error', '-nostdin', '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', `${total}x1`, '-framerate', '1', '-i', rawPath, '-vf', `${filters.join(',')},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'];
      const { stdout, stderr } = await execFileAsync(ffmpegPath, args, { encoding: 'buffer', maxBuffer: total * 3 + 4 * 1024 * 1024 });
      const outBuf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
      if (outBuf.length !== total * 3) throw new Error(`FFmpeg produced ${outBuf.length} bytes for the LUT lattice, expected ${total * 3}. ${String(stderr || '').trim().slice(-300)}`);
      outRgb = outBuf;
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
  }
  const rawTitle = String(title || `${clip.name} Grade`).replace(/[\u0000-\u001f"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Resolve Studio Grade';
  const lines = [`TITLE "${rawTitle}"`, '# Baked by Resolve Studio from a Color grade', `LUT_3D_SIZE ${N}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0', ''];
  for (let i = 0; i < total; i++) lines.push(`${(outRgb[i * 3] / 255).toFixed(6)} ${(outRgb[i * 3 + 1] / 255).toFixed(6)} ${(outRgb[i * 3 + 2] / 255).toFixed(6)}`);
  const content = `${lines.join('\n')}\n`;
  const check = parseCube(content);
  if (check.kind !== '3d' || check.size !== N) throw new Error('Baked LUT failed its own validation.');
  return { title: rawTitle, kind: '3d', size: N, rows: check.rows, bytes: Buffer.byteLength(content, 'utf8'), content };
}

const jobs = new Map();
export function getJob(id) { return jobs.get(id); }
export function listJobs() { return [...jobs.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')); }
export function cancelJob(id) {
  const job = jobs.get(id); if (!job) return null;
  if (job.child) { try { job.child.kill('SIGKILL'); } catch { /* ignore */ } }
  job.status = 'Cancelled'; job.completedAt = new Date().toISOString(); job.progress = Math.min(job.progress, 99);
  return job;
}

export async function startRenderJob(project, settings, range, projectId) {
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const id = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const base = safeName(settings.fileName || `${project.name}_v01`);
  const job = {
    id, projectId: projectId || project.id, projectName: project.name, presetName: settings.presetName || 'Custom Export',
    fileName: base, format: settings.format, codec: settings.codec, resolution: `${settings.width}×${settings.height}`, fps: settings.fps,
    status: 'Queued', progress: 0, createdAt: new Date().toISOString(), settings,
  };
  jobs.set(id, job);
  runJob(job, project, settings, range).catch(err => { job.status = 'Failed'; job.error = err?.message || String(err); job.completedAt = new Date().toISOString(); });
  return job;
}

async function runJob(job, project, settings, range) {
  await new Promise(r => setTimeout(r, 250));
  job.status = 'Rendering'; job.startedAt = new Date().toISOString();
  let plan;
  try { plan = await buildRenderPlan(project, settings, range); }
  catch (err) { job.status = 'Failed'; job.error = err.message; job.completedAt = new Date().toISOString(); throw err; }
  const outName = `${safeName(settings.fileName || job.fileName)}_${job.id.slice(-5)}.${plan.ext}`;
  const outPath = path.join(EXPORT_DIR, outName);
  job.url = `/assets/exports/${outName}`; job.fileName = outName;
  const args = [...plan.args, outPath];
  job.command = args.join(' ');
  job.logTail = job.command.slice(0, 1200);
  const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  job.child = child; let stderr = '';
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
      if (m) { const sec = Number(m[1]) / 1e6; job.progress = Math.max(job.progress, Math.min(99, Math.round(sec / plan.duration * 100))); }
    }
  });
  child.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 8000) stderr = stderr.slice(-8000); });
  await new Promise((resolve) => {
    child.on('close', (code) => {
      job.child = null;
      try { fs.rmSync(plan.dir, { recursive: true, force: true }); } catch { /* ignore */ }
      if (job.status === 'Cancelled') { try { fs.rmSync(outPath, { force: true }); } catch { /* ignore */ } resolve(); return; }
      if (code === 0 && fs.existsSync(outPath)) {
        job.size = fs.statSync(outPath).size;
        job.log = `${job.command}\n\n${stderr}`.slice(-12000);
        job.logTail = (stderr.trim().split('\n').slice(-8).join('\n') || job.command).slice(0, 1600);
        // Automatic output verification with ffprobe before the job is marked complete.
        verifyOutput(outPath, plan, settings).then((verification) => {
          job.verification = verification;
          if (verification.ok) { job.status = 'Completed'; job.progress = 100; job.completedAt = new Date().toISOString(); }
          else { job.status = 'Failed'; job.completedAt = new Date().toISOString(); job.error = `Output verification failed: ${verification.problems.join('; ')}`; try { fs.rmSync(outPath, { force: true }); } catch { /* ignore */ } }
          resolve();
        }).catch((err) => { job.status = 'Failed'; job.completedAt = new Date().toISOString(); job.error = `Output verification error: ${err.message}`; resolve(); });
      } else {
        job.log = `${job.command}\n\n${stderr}`.slice(-12000);
        job.logTail = (stderr.trim().split('\n').slice(-8).join('\n') || job.command).slice(0, 1600);
        job.status = 'Failed'; job.completedAt = new Date().toISOString(); job.error = stderr.trim().split('\n').slice(-6).join('\n') || `FFmpeg exited with code ${code}`;
        resolve();
      }
    });
    child.on('error', (err) => { job.status = 'Failed'; job.error = err.message; job.completedAt = new Date().toISOString(); resolve(); });
  });
}


// ---------------------------------------------------------------------------
// Output verification (ffprobe) and loudness analysis (EBU R128)
// ---------------------------------------------------------------------------
const CODEC_FAMILY = { h264: 'h264', h265: 'hevc', prores: 'prores', dnxhr: 'dnxhd', vp9: 'vp9', av1: 'av1', aac: 'aac', pcm: 'pcm_', opus: 'opus', mp3: 'mp3' };
export async function probeOutput(filePath) {
  const { stdout } = await execFileAsync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath], { maxBuffer: 1024 * 1024 * 8 });
  return JSON.parse(stdout);
}
function parseRate(r) { const [a, b] = String(r || '0/1').split('/').map(Number); return b ? a / b : (Number(a) || 0); }

export async function verifyOutput(filePath, plan, settings) {
  const problems = []; const out = { ok: false, checkedAt: new Date().toISOString(), problems, expected: { width: plan.W, height: plan.H, fps: plan.fps, durationSec: Number(plan.duration.toFixed(3)), video: !!plan.expectVideo, audio: !!plan.expectAudio } };
  let info;
  try { info = await probeOutput(filePath); } catch (err) { problems.push(`ffprobe cannot read the output (${err.message})`); return out; }
  const streams = info.streams || []; const fmt = info.format || {};
  const v = streams.find(x => x.codec_type === 'video'); const a = streams.find(x => x.codec_type === 'audio');
  out.format = fmt.format_name || ''; out.durationSec = Number(fmt.duration) || 0; out.size = Number(fmt.size) || (fs.existsSync(filePath) ? fs.statSync(filePath).size : 0);
  if (v) out.video = { codec: v.codec_name, profile: v.profile || '', width: Number(v.width), height: Number(v.height), fps: Number(parseRate(v.avg_frame_rate || v.r_frame_rate).toFixed(3)), frames: Number(v.nb_frames) || undefined, pixFmt: v.pix_fmt || '' };
  if (a) out.audio = { codec: a.codec_name, sampleRate: Number(a.sample_rate), channels: Number(a.channels), channelLayout: a.channel_layout || '' };
  const tol = Math.max(0.25, 3 / Math.max(1, plan.fps));
  if (!(out.durationSec > 0)) problems.push('duration is missing');
  else if (Math.abs(out.durationSec - plan.duration) > tol) problems.push(`duration ${out.durationSec.toFixed(3)} s differs from the timeline range ${plan.duration.toFixed(3)} s`);
  if (plan.expectVideo) {
    if (!v) problems.push('no video stream in the output');
    else {
      const wantFam = CODEC_FAMILY[plan.codec] || plan.codec;
      if (wantFam && !String(v.codec_name).startsWith(wantFam)) problems.push(`video codec is ${v.codec_name}, expected ${plan.codec}`);
      if (Math.abs(Number(v.width) - plan.W) > 1 || Math.abs(Number(v.height) - plan.H) > 1) problems.push(`video is ${v.width}×${v.height}, expected ${plan.W}×${plan.H}`);
      const vf = parseRate(v.avg_frame_rate || v.r_frame_rate); if (Math.abs(vf - plan.fps) > 0.06) problems.push(`frame rate is ${vf.toFixed(3)} fps, expected ${plan.fps}`);
    }
  }
  if (plan.expectAudio) {
    if (!a) problems.push('no audio stream in the output');
    else {
      const sr = [44100, 48000, 32000, 22050, 24000].includes(Number(settings.audioSampleRate)) ? Number(settings.audioSampleRate) : 48000;
      const audioFmt = plan.format === 'wav' ? 'pcm' : plan.format === 'mp3' ? 'mp3' : plan.format === 'webm' || plan.codec === 'vp9' ? 'opus' : (plan.format === 'mov' && ['prores', 'dnxhr'].includes(plan.codec)) || settings.audioCodec === 'pcm' ? 'pcm' : settings.audioCodec === 'mp3' ? 'mp3' : 'aac';
      const wantFam = CODEC_FAMILY[audioFmt] || audioFmt;
      if (wantFam && !String(a.codec_name).startsWith(wantFam)) problems.push(`audio codec is ${a.codec_name}, expected ${audioFmt}`);
      if (Number(a.sample_rate) !== sr) problems.push(`audio sample rate is ${a.sample_rate} Hz, expected ${sr} Hz`);
    }
  }
  if ((plan.expectVideo || plan.expectAudio) && out.durationSec > 0) {
    const vDur = v ? Number(v.duration) : 0; const aDur = a ? Number(a.duration) : 0;
    if (v && a && aDur > 0.2 && vDur > 0.2) { out.avDeltaSec = Number(Math.abs(vDur - aDur).toFixed(3)); if (out.avDeltaSec > Math.max(0.2, 2 / plan.fps)) problems.push(`audio/video length differ by ${out.avDeltaSec.toFixed(3)} s`); }
  }
  out.ok = problems.length === 0;
  return out;
}

/** Renders the timeline audio mix to a temporary WAV (same FFmpeg graph as exports) and returns the file path. */
export async function renderAudioMixToWav(project, range) {
  const projFps = project.settings?.fps || 24;
  const settings = { format: 'wav', codec: 'pcm', width: 1920, height: 1080, fps: projFps, quality: 'Master', exportVideo: false, exportAudio: true, audioCodec: 'pcm', audioBitrateKbps: 1536, burnSubtitles: false, audioSampleRate: 48000, pcmBitDepth: 24 };
  const plan = await buildRenderPlan(project, settings, range || null);
  const wavPath = path.join(plan.dir, 'mix.wav');
  const args = [...plan.args, wavPath];
  await new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] }); let stderr = '';
    child.stderr.on('data', d => { stderr += d.toString(); if (stderr.length > 6000) stderr = stderr.slice(-6000); });
    child.on('close', code => code === 0 && fs.existsSync(wavPath) ? resolve() : reject(new Error(stderr.trim().split('\n').slice(-4).join('\n') || `Audio mix failed (code ${code})`)));
    child.on('error', reject);
  });
  return { wavPath, dir: plan.dir, duration: plan.duration };
}

/** Measures EBU R128 loudness of the actual timeline audio mix. */
export async function analyzeLoudness(project, range) {
  const mix = await renderAudioMixToWav(project, range);
  try {
    let stderr = '';
    try {
      const run = await execFileAsync(ffmpegPath, ['-hide_banner', '-nostats', '-i', mix.wavPath, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 1024 * 1024 * 16 });
      stderr = String(run.stderr || '');
    } catch (err) { stderr = String(err.stderr || err.message || ''); if (!/Integrated loudness/.test(stderr)) throw err; }
    if (!/Integrated loudness/.test(stderr)) throw new Error('Loudness analysis produced no ebur128 summary.');
    const get = (re, fallback = null) => { const m = stderr.match(re); return m ? Number(m[1]) : fallback; };
    const integrated = get(/Integrated loudness:\s*\n\s*I:\s*(-?(?:[\d.]+|inf))\s*LUFS/);
    const lra = get(/Loudness range:\s*\n\s*LRA:\s*(-?(?:[\d.]+|inf))\s*LU/);
    const truePeak = get(/True peak:\s*\n\s*Peak:\s*(-?(?:[\d.]+|inf))\s*dBFS/);
    return {
      integratedLufs: Number.isFinite(integrated) ? integrated : (integrated === null ? -70 : -70),
      lra: Number.isFinite(lra) ? lra : 0,
      truePeakDbfs: Number.isFinite(truePeak) ? truePeak : -70,
      durationSec: Number(mix.duration.toFixed(3)), standard: 'EBU R128 (ffmpeg ebur128, peak=true)', measuredAt: new Date().toISOString(),
    };
  } finally { try { fs.rmSync(mix.dir, { recursive: true, force: true }); } catch { /* ignore */ } }
}

export function jobLogText(job) {
  if (!job) return '';
  const v = job.verification ? `\n\nVERIFICATION\n${JSON.stringify(job.verification, null, 2)}` : '';
  const head = [`Job: ${job.id}`, `File: ${job.fileName}`, `Status: ${job.status}`, `Preset: ${job.presetName}`, `Created: ${job.createdAt}`, job.startedAt ? `Started: ${job.startedAt}` : '', job.completedAt ? `Finished: ${job.completedAt}` : '', job.error ? `Error: ${job.error}` : ''].filter(Boolean).join('\n');
  return `${head}\n\n${job.log || job.logTail || ''}${v}\n`;
}
