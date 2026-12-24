import type { Grade, GradeNode } from '../types';
import { defaultGrade } from './defaults';
import { clamp } from './time';

export function combineGradeNodes(nodes: GradeNode[]): Grade {
  const out = defaultGrade();
  const enabled = (nodes || []).filter(n => n.enabled);
  if (!enabled.length) return out;
  let hasWindow = false; let windowNode: Grade['window'] | null = null;
  for (const n of enabled) {
    const g = n.grade;
    out.temperature += g.temperature; out.tint += g.tint; out.exposure += g.exposure;
    out.highlights += g.highlights; out.shadows += g.shadows; out.whites += g.whites; out.blacks += g.blacks;
    out.hue += g.hue;
    out.contrast = (1 + out.contrast / 100) * (1 + g.contrast / 100) * 100 - 100;
    out.saturation = (1 + out.saturation / 100) * (1 + g.saturation / 100) * 100 - 100;
    out.vibrance += g.vibrance;
    for (let i = 0; i < 3; i++) { out.lift[i] += g.lift[i]; out.gamma[i] += g.gamma[i]; out.gain[i] += g.gain[i]; }
    if (g.lut && g.lut !== 'none') out.lut = g.lut;
    if (g.window?.enabled) { hasWindow = true; windowNode = g.window; }
  }
  out.temperature = clamp(out.temperature, -100, 100); out.tint = clamp(out.tint, -100, 100);
  out.exposure = clamp(out.exposure, -3, 3); out.contrast = clamp(out.contrast, -100, 200); out.saturation = clamp(out.saturation, -100, 200);
  out.highlights = clamp(out.highlights, -100, 100); out.shadows = clamp(out.shadows, -100, 100); out.whites = clamp(out.whites, -100, 100); out.blacks = clamp(out.blacks, -100, 100);
  out.vibrance = clamp(out.vibrance, -100, 100); out.hue = clamp(out.hue, -180, 180);
  out.lut = out.lut || 'none';
  if (hasWindow && windowNode) { out.window = { ...windowNode, enabled: true }; }
  return out;
}

export function gradeIsNeutral(g: Grade): boolean {
  return Math.abs(g.temperature) + Math.abs(g.tint) + Math.abs(g.exposure * 10) + Math.abs(g.contrast) + Math.abs(g.saturation) +
    Math.abs(g.highlights) + Math.abs(g.shadows) + Math.abs(g.whites) + Math.abs(g.blacks) + Math.abs(g.hue) +
    Math.abs(g.lift[0] + g.lift[1] + g.lift[2]) * 100 + Math.abs(g.gamma[0] + g.gamma[1] + g.gamma[2]) * 100 + Math.abs(g.gain[0] + g.gain[1] + g.gain[2]) * 100 < 0.5;
}

/** Approximate the grade with canvas 2D filters. Used by viewers and scopes. */
export function gradeCss(g: Grade): string {
  const gain = (g.gain[0] + g.gain[1] + g.gain[2]) / 3;
  const lift = (g.lift[0] + g.lift[1] + g.lift[2]) / 3;
  const gamma = (g.gamma[0] + g.gamma[1] + g.gamma[2]) / 3;
  const exposure = Math.pow(2, g.exposure * 0.65);
  const brightness = clamp(exposure * (1 + gain * 0.55 + gamma * 0.3 + (g.whites - g.blacks) / 360 + g.shadows / 520), 0.05, 3.5);
  const contrast = clamp(1 + g.contrast / 100 * 0.65 + (g.highlights - g.shadows) / 480 - lift * 0.35, 0.1, 3);
  const saturate = clamp(1 + g.saturation / 100 * 0.85 + g.vibrance / 180, 0, 3);
  const sepia = clamp(Math.max(0, g.temperature) / 180 + Math.max(0, -g.temperature) / 520, 0, 1);
  const hue = g.hue + (g.temperature < 0 ? -14 : 0) * (Math.abs(g.temperature) / 100);
  const parts = [`brightness(${brightness.toFixed(3)})`, `contrast(${contrast.toFixed(3)})`, `saturate(${saturate.toFixed(3)})`];
  if (sepia > 0.005) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (Math.abs(hue) > 0.2) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  return parts.join(' ');
}

export interface ColorOverlay { color: string; mode: GlobalCompositeOperation; alpha: number; }
/** Soft-light / screen tint washes that approximate temperature, tint and colour balance in the viewer. */
export function gradeOverlays(g: Grade): ColorOverlay[] {
  const out: ColorOverlay[] = [];
  if (g.temperature > 0.5) out.push({ color: '#ff8a3d', mode: 'soft-light', alpha: clamp(g.temperature / 100 * 0.32, 0, 0.4) });
  if (g.temperature < -0.5) out.push({ color: '#3c7dff', mode: 'soft-light', alpha: clamp(-g.temperature / 100 * 0.32, 0, 0.4) });
  if (g.tint > 0.5) out.push({ color: '#e35ca8', mode: 'soft-light', alpha: clamp(g.tint / 100 * 0.2, 0, 0.28) });
  if (g.tint < -0.5) out.push({ color: '#45c47a', mode: 'soft-light', alpha: clamp(-g.tint / 100 * 0.2, 0, 0.28) });
  const [lr, lg, lb] = g.lift; const [gr, gg, gb] = g.gamma; const [kr, kg, kb] = g.gain;
  // Lift: tinted lift via screen. Gain: tinted push via soft-light.
  if (Math.abs(lr) + Math.abs(lg) + Math.abs(lb) > 0.01) {
    const r = clamp(0.5 + lr, 0, 1), gg2 = clamp(0.5 + lg, 0, 1), b = clamp(0.5 + lb, 0, 1);
    const strength = clamp((Math.abs(lr) + Math.abs(lg) + Math.abs(lb)) * 0.6, 0, 0.35);
    out.push({ color: `rgb(${Math.round(r * 255)},${Math.round(gg2 * 255)},${Math.round(b * 255)})`, mode: 'soft-light', alpha: strength });
  }
  if (Math.abs(gr) + Math.abs(gg) + Math.abs(gb) > 0.01) {
    const r = clamp(0.5 + gr, 0, 1), gg2 = clamp(0.5 + gg, 0, 1), b = clamp(0.5 + gb, 0, 1);
    out.push({ color: `rgb(${Math.round(r * 255)},${Math.round(gg2 * 255)},${Math.round(b * 255)})`, mode: 'soft-light', alpha: clamp((Math.abs(gr) + Math.abs(gg) + Math.abs(gb)) * 0.5, 0, 0.3) });
  }
  if (Math.abs(kr) + Math.abs(kg) + Math.abs(kb) > 0.01) {
    const r = clamp(0.5 + kr, 0, 1), gg2 = clamp(0.5 + kg, 0, 1), b = clamp(0.5 + kb, 0, 1);
    out.push({ color: `rgb(${Math.round(r * 255)},${Math.round(gg2 * 255)},${Math.round(b * 255)})`, mode: 'overlay', alpha: clamp((Math.abs(kr) + Math.abs(kg) + Math.abs(kb)) * 0.75, 0, 0.32) });
  }
  if (g.shadows > 0.5) out.push({ color: '#8098b8', mode: 'soft-light', alpha: clamp(g.shadows / 100 * 0.22, 0, 0.3) });
  if (g.highlights > 0.5) out.push({ color: '#ffe5bd', mode: 'soft-light', alpha: clamp(g.highlights / 100 * 0.18, 0, 0.25) });
  return out;
}

export function gradeShortLabel(g: Grade): string {
  if (gradeIsNeutral(g)) return 'Neutral';
  const bits: string[] = [];
  if (Math.abs(g.temperature) > 8) bits.push(g.temperature > 0 ? 'Warm' : 'Cool');
  if (Math.abs(g.tint) > 10) bits.push(g.tint > 0 ? 'Magenta' : 'Green');
  if (Math.abs(g.exposure) > 0.05) bits.push(`${g.exposure > 0 ? '+' : ''}${g.exposure.toFixed(1)} EV`);
  if (Math.abs(g.contrast) > 8) bits.push(g.contrast > 0 ? 'Punch' : 'Soft');
  if (g.saturation < -20) bits.push('Muted');
  if (g.saturation > 20) bits.push('Vivid');
  return bits.slice(0, 2).join(' · ') || 'Graded';
}

/** Builds the FFmpeg filter chain for a grade. */
export function gradeToFfmpeg(g: Grade): string[] {
  const f: string[] = [];
  const gainAvg = (g.gain[0] + g.gain[1] + g.gain[2]) / 3; const liftAvg = (g.lift[0] + g.lift[1] + g.lift[2]) / 3; const gamAvg = (g.gamma[0] + g.gamma[1] + g.gamma[2]) / 3;
  const brightness = g.exposure * 0.13 + (g.whites - g.blacks) / 600 + gainAvg * 0.22 + liftAvg * 0.14;
  const contrast = 1 + g.contrast / 100 * 0.65 + (g.highlights - g.shadows) / 520;
  const saturation = 1 + g.saturation / 100 * 0.85 + g.vibrance / 200;
  const gamma = clamp(1 - gamAvg * 0.35 + g.shadows / 350, 0.3, 3);
  if (Math.abs(brightness) + Math.abs(contrast - 1) + Math.abs(saturation - 1) + Math.abs(gamma - 1) > 0.004) {
    f.push(`eq=contrast=${contrast.toFixed(3)}:brightness=${brightness.toFixed(3)}:saturation=${saturation.toFixed(3)}:gamma=${gamma.toFixed(3)}`);
  }
  if (Math.abs(g.temperature) > 0.5) {
    const kelvin = clamp(6500 - g.temperature * 28, 1800, 12000);
    f.push(`colortemperature=temperature=${Math.round(kelvin)}:pl=0.5`);
  }
  const rs = clamp(g.lift[0] * 0.8 + g.shadows / 420, -1, 1), gs = clamp(g.lift[1] * 0.8 + g.shadows / 420 + g.tint / 520, -1, 1), bs = clamp(g.lift[2] * 0.8 + g.shadows / 420, -1, 1);
  const rm = clamp(g.gamma[0] * 0.7 + g.tint / 500, -1, 1), gm = clamp(g.gamma[1] * 0.7 - g.tint / 500, -1, 1), bm = clamp(g.gamma[2] * 0.7, -1, 1);
  const rh = clamp(g.gain[0] * 0.8 + g.highlights / 420, -1, 1), gh = clamp(g.gain[1] * 0.8 + g.highlights / 420 + g.tint / 600, -1, 1), bh = clamp(g.gain[2] * 0.8 + g.highlights / 420, -1, 1);
  if ([rs, gs, bs, rm, gm, bm, rh, gh, bh].some(v => Math.abs(v) > 0.01)) {
    f.push(`colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}:rm=${rm.toFixed(3)}:gm=${gm.toFixed(3)}:bm=${bm.toFixed(3)}:rh=${rh.toFixed(3)}:gh=${gh.toFixed(3)}:bh=${bh.toFixed(3)}`);
  }
  if (Math.abs(g.hue) > 0.5) f.push(`hue=h=${g.hue.toFixed(1)}`);
  return f;
}
