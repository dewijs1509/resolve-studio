// Client-side .cube LUT cache and sampling used by the preview renderer.
// The server validates and stores the cube files; this module only decodes the float table and samples it.

export interface LutTable {
  id: string; name: string;
  kind: '1d' | '3d'; size: number;
  domainMin: [number, number, number]; domainMax: [number, number, number];
  data: Float32Array;
}

export const EMPTY_LUT_SWATCH: [string, string, string] = ['#1b222c', '#3b4756', '#aeb9c6'];

const cache = new Map<string, LutTable>();
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Returns the LUT id for an imported LUT grade reference ('user:<id>'), or null for built-in/none. */
export function lutIdFromRef(ref?: string | null): string | null {
  return ref && ref.startsWith('user:') ? ref.slice(5) : null;
}

export function putLut(table: LutTable): void { cache.set(table.id, table); }
export function getLut(id: string): LutTable | null { return cache.get(id) || null; }
export function dropLut(id: string): void { cache.delete(id); }

/** Decodes the server's base64 little-endian float32 payload into a Float32Array. */
export function decodeLutFloats(base64: string): Float32Array {
  const bin = atob(base64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / 4));
}

type RGB = [number, number, number];

/** Trilinear (3D) or per-channel linear (1D) LUT sample for normalized RGB inputs. Output is not clamped. */
export function sampleLut(lut: LutTable, r: number, g: number, b: number, out: RGB = [0, 0, 0]): RGB {
  const { data, size: n, kind, domainMin: dmin, domainMax: dmax } = lut;
  if (kind === '1d') {
    const input = [r, g, b];
    for (let c = 0; c < 3; c++) {
      const span = dmax[c] - dmin[c] || 1;
      let t = (input[c] - dmin[c]) / span; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const p = t * (n - 1); const i0 = Math.floor(p); const i1 = Math.min(n - 1, i0 + 1); const f = p - i0;
      // FFmpeg lut1d layout: LUT_1D_SIZE rows of RGB output triples (one row per input level per channel).
      out[c] = data[i0 * 3 + c] * (1 - f) + data[i1 * 3 + c] * f;
    }
    return out;
  }
  const spanR = dmax[0] - dmin[0] || 1, spanG = dmax[1] - dmin[1] || 1, spanB = dmax[2] - dmin[2] || 1;
  let pr = ((r - dmin[0]) / spanR) * (n - 1); pr = pr < 0 ? 0 : pr > n - 1 ? n - 1 : pr;
  let pg = ((g - dmin[1]) / spanG) * (n - 1); pg = pg < 0 ? 0 : pg > n - 1 ? n - 1 : pg;
  let pb = ((b - dmin[2]) / spanB) * (n - 1); pb = pb < 0 ? 0 : pb > n - 1 ? n - 1 : pb;
  const r0 = Math.floor(pr), g0 = Math.floor(pg), b0 = Math.floor(pb);
  const r1 = Math.min(n - 1, r0 + 1), g1 = Math.min(n - 1, g0 + 1), b1 = Math.min(n - 1, b0 + 1);
  const fr = pr - r0, fg = pg - g0, fb = pb - b0;
  // .cube layout: red varies fastest, then green, then blue.
  const at = (ri: number, gi: number, bi: number, c: number) => data[((bi * n + gi) * n + ri) * 3 + c];
  for (let c = 0; c < 3; c++) {
    const c00 = at(r0, g0, b0, c) * (1 - fr) + at(r1, g0, b0, c) * fr;
    const c10 = at(r0, g1, b0, c) * (1 - fr) + at(r1, g1, b0, c) * fr;
    const c01 = at(r0, g0, b1, c) * (1 - fr) + at(r1, g0, b1, c) * fr;
    const c11 = at(r0, g1, b1, c) * (1 - fr) + at(r1, g1, b1, c) * fr;
    const c0 = c00 * (1 - fg) + c10 * fg; const c1 = c01 * (1 - fg) + c11 * fg;
    out[c] = c0 * (1 - fb) + c1 * fb;
  }
  return out;
}

/** Applies a LUT in place to RGBA pixel data (alpha is preserved). */
export function applyLutToImageData(img: ImageData, lut: LutTable): void {
  const d = img.data; const px: RGB = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    sampleLut(lut, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, px);
    d[i] = Math.round(clamp01(px[0]) * 255); d[i + 1] = Math.round(clamp01(px[1]) * 255); d[i + 2] = Math.round(clamp01(px[2]) * 255);
  }
}

/** Reads the layer canvas, applies the LUT to every pixel and writes it back. */
export function applyLutToCanvas(ctx: CanvasRenderingContext2D, w: number, h: number, lut: LutTable): void {
  const img = ctx.getImageData(0, 0, w, h);
  applyLutToImageData(img, lut);
  ctx.putImageData(img, 0, 0);
}

/** Three representative colours sampled through the LUT, for a real library swatch. */
export function lutSwatch(lut: LutTable): [string, string, string] {
  const pts: Array<[number, number, number]> = [[0.1, 0.1, 0.1], [0.56, 0.4, 0.28], [0.93, 0.88, 0.8]];
  const out: [string, string, string] = ['#14171c', '#3a424d', '#cfd6de']; const px: RGB = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    sampleLut(lut, pts[i][0], pts[i][1], pts[i][2], px);
    out[i] = `rgb(${Math.round(clamp01(px[0]) * 255)}, ${Math.round(clamp01(px[1]) * 255)}, ${Math.round(clamp01(px[2]) * 255)})`;
  }
  return out;
}
