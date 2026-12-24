// Real .cube LUT library: parsing/validation, disk registry and lookup helpers.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './projects.mjs';

export const LUTS_DIR = path.join(DATA_DIR, 'luts');
const INDEX_FILE = path.join(LUTS_DIR, 'index.json');
export const MAX_LUT_BYTES = 20 * 1024 * 1024;
const MAX_3D_SIZE = 65;
const MAX_1D_SIZE = 65536;
const LUT_ID_RE = /^lut_[a-z0-9]{4,32}$/;

export class LutError extends Error {
  constructor(message, status = 400) { super(message); this.name = 'LutError'; this.status = status; }
}

function parseNumbers(raw, count, label, lineNo) {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length !== count) throw new LutError(`Line ${lineNo}: ${label} needs ${count} numbers, found ${parts.length}.`);
  const nums = parts.map(tok => {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(tok)) throw new LutError(`Line ${lineNo}: “${tok.slice(0, 24)}” is not a valid number.`);
    const n = Number(tok);
    if (!Number.isFinite(n)) throw new LutError(`Line ${lineNo}: “${tok.slice(0, 24)}” is not a finite number.`);
    return n;
  });
  return nums;
}

/**
 * Parses and validates an Adobe/Resolve .cube LUT (1D or 3D).
 * Returns { title, kind, size, domainMin, domainMax, rows, data } where data is a flat Float32Array (R,G,B triples).
 */
export function parseCube(text) {
  if (typeof text !== 'string') throw new LutError('LUT file is not text.');
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!src.trim()) throw new LutError('LUT file is empty.');
  if (Buffer.byteLength(src, 'utf8') > MAX_LUT_BYTES) throw new LutError(`LUT file is larger than the ${Math.round(MAX_LUT_BYTES / 1024 / 1024)} MB limit.`);
  if (src.includes('\0')) throw new LutError('LUT file contains binary data; only text .cube files are supported.');

  let title = '';
  let kind = null; let size = 0;
  const domainMin = [0, 0, 0]; const domainMax = [1, 1, 1];
  const values = [];
  let sawData = false;
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1; const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (/^[A-Za-z_]/.test(line)) {
      if (sawData) throw new LutError(`Line ${lineNo}: keyword after LUT data is not allowed.`);
      const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(.*)$/); const kw = m[1].toUpperCase(); const rest = m[2];
      if (kw === 'TITLE') { title = rest.trim().replace(/^"(.*)"$/, '$1').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120); }
      else if (kw === 'LUT_3D_SIZE' || kw === 'LUT_1D_SIZE') {
        if (kind) throw new LutError(`Line ${lineNo}: both LUT_3D_SIZE and LUT_1D_SIZE are present; use one LUT type per file.`);
        if (!/^\d+$/.test(rest.trim())) throw new LutError(`Line ${lineNo}: ${kw} needs one positive integer.`);
        const n = Number(rest.trim()); const max = kw === 'LUT_3D_SIZE' ? MAX_3D_SIZE : MAX_1D_SIZE;
        if (!Number.isInteger(n) || n < 2 || n > max) throw new LutError(`Line ${lineNo}: ${kw} ${n} is out of range (2–${max}).`);
        kind = kw === 'LUT_3D_SIZE' ? '3d' : '1d'; size = n;
      } else if (kw === 'DOMAIN_MIN' || kw === 'DOMAIN_MAX') {
        const nums = parseNumbers(rest, 3, kw, lineNo); const target = kw === 'DOMAIN_MIN' ? domainMin : domainMax;
        for (let c = 0; c < 3; c++) target[c] = nums[c];
      } else if (kw === 'LUT_3D_INPUT_RANGE' || kw === 'LUT_1D_INPUT_RANGE') {
        const nums = parseNumbers(rest, 2, kw, lineNo);
        if (!(nums[1] > nums[0])) throw new LutError(`Line ${lineNo}: ${kw} maximum must be greater than the minimum.`);
        for (let c = 0; c < 3; c++) { domainMin[c] = nums[0]; domainMax[c] = nums[1]; }
      } else {
        throw new LutError(`Line ${lineNo}: unsupported keyword “${kw}”.`);
      }
      continue;
    }
    sawData = true;
    const nums = parseNumbers(line, 3, 'LUT data row', lineNo);
    if (nums.some(v => Math.abs(v) > 1000)) throw new LutError(`Line ${lineNo}: LUT values are out of range (limit ±1000).`);
    values.push(nums[0], nums[1], nums[2]);
  }
  if (!kind) throw new LutError('Missing LUT_3D_SIZE or LUT_1D_SIZE header.');
  for (let c = 0; c < 3; c++) if (!(domainMax[c] > domainMin[c])) throw new LutError('DOMAIN_MAX must be greater than DOMAIN_MIN for every channel.');
  const expected = kind === '3d' ? size ** 3 : size;
  const found = values.length / 3;
  if (found !== expected) throw new LutError(`Expected ${expected} LUT data rows for ${kind === '3d' ? 'LUT_3D_SIZE' : 'LUT_1D_SIZE'} ${size}, found ${found}.`);
  return {
    title: title || '', kind, size,
    domainMin: [...domainMin], domainMax: [...domainMax], rows: expected,
    data: Float32Array.from(values),
  };
}

function ensureLutsDir() { fs.mkdirSync(LUTS_DIR, { recursive: true }); }

function readIndex() {
  ensureLutsDir();
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    return Array.isArray(raw) ? raw.filter(m => m && typeof m.id === 'string' && LUT_ID_RE.test(m.id)) : [];
  } catch { return []; }
}

function writeIndex(list) {
  ensureLutsDir();
  const tmp = `${INDEX_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, INDEX_FILE);
}

/** Metadata for every LUT whose .cube file still exists on disk. */
export function listLuts() {
  const raw = readIndex();
  const list = raw.filter(m => fs.existsSync(path.join(LUTS_DIR, `${m.id}.cube`)));
  if (list.length !== raw.length) writeIndex(list);
  return list.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
}

export function getLutMeta(id) {
  if (!LUT_ID_RE.test(String(id || ''))) return null;
  const meta = readIndex().find(m => m.id === id);
  if (!meta || !fs.existsSync(path.join(LUTS_DIR, `${id}.cube`))) return null;
  return meta;
}

/** Absolute path of the stored .cube file for a LUT id, or null when it is missing. */
export function lutFilePath(id) {
  if (!LUT_ID_RE.test(String(id || ''))) return null;
  const file = path.join(LUTS_DIR, `${id}.cube`);
  return fs.existsSync(file) ? file : null;
}

/** Re-reads and validates the stored .cube file; returns parsed table + metadata. */
export function readLutData(id) {
  const meta = getLutMeta(id); if (!meta) return null;
  const text = fs.readFileSync(path.join(LUTS_DIR, `${id}.cube`), 'utf8');
  const parsed = parseCube(text);
  return { meta, ...parsed };
}

function uniqueName(desired, existing) {
  const taken = new Set(existing.map(m => String(m.name || '').toLowerCase()));
  if (!taken.has(desired.toLowerCase())) return desired;
  for (let n = 2; n < 1000; n++) { const candidate = `${desired} (${n})`; if (!taken.has(candidate.toLowerCase())) return candidate; }
  return `${desired} (${Date.now().toString(36)})`;
}

/** Validates an uploaded .cube buffer, stores it under data/luts and registers it. */
export function saveLut({ buffer, originalName = 'import.cube' } = {}) {
  if (!buffer || !buffer.length) throw new LutError('The uploaded LUT file is empty.');
  if (buffer.length > MAX_LUT_BYTES) throw new LutError(`LUT file is larger than the ${Math.round(MAX_LUT_BYTES / 1024 / 1024)} MB limit.`);
  const baseName = path.basename(String(originalName || 'import.cube'));
  if (path.extname(baseName).toLowerCase() !== '.cube') throw new LutError('Only .cube files can be imported. Select a file with the .cube extension.');
  const text = buffer.toString('utf8');
  if (text.includes('\uFFFD')) throw new LutError('LUT file is not valid UTF-8 text.');
  const parsed = parseCube(text);
  const stem = (parsed.title || path.basename(baseName, path.extname(baseName)) || 'Imported LUT').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Imported LUT';
  const index = readIndex();
  const name = uniqueName(stem, index.filter(m => fs.existsSync(path.join(LUTS_DIR, `${m.id}.cube`))));
  const id = `lut_${crypto.randomBytes(6).toString('hex')}`;
  ensureLutsDir();
  fs.writeFileSync(path.join(LUTS_DIR, `${id}.cube`), buffer);
  const meta = {
    id, name, title: parsed.title || name, kind: parsed.kind, size: parsed.size,
    domainMin: parsed.domainMin, domainMax: parsed.domainMax, rows: parsed.rows,
    bytes: buffer.length, fileName: baseName.slice(0, 120), uploadedAt: new Date().toISOString(),
  };
  index.push(meta); writeIndex(index);
  return meta;
}

/** Removes a LUT from the index and deletes its stored .cube file. Returns false when unknown. */
export function deleteLut(id) {
  if (!getLutMeta(id)) return false;
  const index = readIndex();
  writeIndex(index.filter(m => m.id !== id));
  try { fs.rmSync(path.join(LUTS_DIR, `${id}.cube`), { force: true }); } catch { /* ignore */ }
  return true;
}

/** Human-readable label for a grade LUT reference (used in errors and the UI). */
export function lutDisplayName(ref) {
  if (!ref || ref === 'none') return 'None';
  if (String(ref).startsWith('user:')) { const id = String(ref).slice(5); return getLutMeta(id)?.name || id; }
  return String(ref);
}
