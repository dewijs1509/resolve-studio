import type {
  ClipTransition, EqBand, ExportSettings, FusionComp, FusionNode, FusionNodeType, Grade, GradeNode,
  MixerStrip, MixerState, ProjectSettings, TitleStyle, Track,
} from '../types';
import { uid } from './time';

export const RESOLVE_ORANGE = '#e8612c';
export const CLIP_COLORS = ['#3c7fb8', '#4c8fbf', '#5a9bd4', '#3d8f8a', '#7c6fd6', '#b8694e', '#c49b4a', '#5d8f6a', '#b05b8e', '#67748f'];
export const TRACK_COLORS: Record<string, string> = {
  V3: '#5b7fc7', V2: '#4f95bd', V1: '#3b82b8', A1: '#3a9d7a', A2: '#3a8f9d', A3: '#b5873f', A4: '#8a6bbd',
};
export const MARKER_COLORS: Record<string, string> = {
  Red: '#ef5350', Orange: '#ff8a3d', Yellow: '#f2c94c', Green: '#52c48a', Cyan: '#45c7d6', Blue: '#5b9cf5', Purple: '#a57bf0', Pink: '#ef6fb2', White: '#edf0f4',
};

export function defaultGrade(overrides: Partial<Grade> = {}): Grade {
  return {
    temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    saturation: 0, vibrance: 0, hue: 0, lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0], lut: 'none',
    window: { enabled: false, shape: 'ellipse', x: 0.5, y: 0.5, w: 0.55, h: 0.65, feather: 0.35, invert: false },
    ...overrides,
  };
}

export function createGradeNode(name = 'Node 01', overrides: Partial<Grade> = {}, x = 0, y = 0): GradeNode {
  return { id: uid('node'), name, enabled: true, grade: defaultGrade(overrides), x, y };
}

export interface LutLook {
  id: string; name: string; family: string; description: string; swatch: string[]; grade: Partial<Grade>;
}
export const LUT_LOOKS: LutLook[] = [
  { id: 'film-teal-orange', name: 'Kodak 2383 · Teal & Orange', family: 'Film Emulation', description: 'Warm highlights, cool shadows, rich contrast.', swatch: ['#0e2a3a', '#e59a55', '#f2d3a2'], grade: { temperature: 18, contrast: 16, saturation: 12, shadows: -6, highlights: 8, lift: [0, 0.025, 0.045], gain: [0.045, 0.015, -0.03], gamma: [0.02, 0.0, -0.015] } },
  { id: 'cine-warm', name: 'Golden Hour', family: 'Creative', description: 'Warm amber mids with soft rolled highlights.', swatch: ['#3a1f1a', '#d4773f', '#ffd69a'], grade: { temperature: 30, contrast: 8, saturation: 8, highlights: -12, shadows: 10, gain: [0.05, 0.02, -0.03], gamma: [0.025, 0.01, -0.025], lift: [0.02, 0.005, -0.01] } },
  { id: 'bleach-bypass', name: 'Bleach Bypass', family: 'Creative', description: 'Desaturated, high-contrast silver-halide look.', swatch: ['#1c2328', '#8d9a9c', '#e7e3d5'], grade: { saturation: -48, contrast: 32, shadows: -12, highlights: 14, gain: [0.02, 0.02, 0.01], lift: [-0.02, -0.015, -0.01] } },
  { id: 'nightfall', name: 'Nightfall', family: 'Creative', description: 'Deep blue shadows and cool highlights.', swatch: ['#07111f', '#234a7a', '#8ab6e0'], grade: { temperature: -32, tint: 6, contrast: 14, saturation: -8, shadows: -14, highlights: 6, lift: [-0.03, -0.01, 0.05], gain: [-0.04, 0.0, 0.055] } },
  { id: 'mono-contrast', name: 'Mono Contrast', family: 'Monochrome', description: 'Clean black-and-white with deep blacks.', swatch: ['#0b0c0e', '#7a7f86', '#f1f2f4'], grade: { saturation: -100, contrast: 26, shadows: -8, highlights: 8 } },
  { id: 'faded-film', name: 'Faded 16mm', family: 'Film Emulation', description: 'Lifted blacks, low contrast, gentle warmth.', swatch: ['#2c2b2e', '#a58e78', '#ecdcc8'], grade: { temperature: 12, contrast: -18, saturation: -14, highlights: -8, shadows: 22, blacks: 16, lift: [0.045, 0.035, 0.025], gain: [-0.01, 0.005, -0.02] } },
  { id: 'emerald', name: 'Emerald Forest', family: 'Creative', description: 'Cool greens with protected skin-tone warmth.', swatch: ['#0a2622', '#2e8071', '#b3d9b8'], grade: { temperature: -8, tint: -12, contrast: 10, saturation: 6, shadows: -6, gamma: [-0.02, 0.035, 0.005], lift: [-0.02, 0.03, 0.015] } },
  { id: 'crimson', name: 'Crimson Dusk', family: 'Creative', description: 'Magenta shadows, bold red mids.', swatch: ['#240b1e', '#9c2b4c', '#ffb38e'], grade: { tint: 16, temperature: 14, contrast: 16, saturation: 10, gain: [0.05, -0.02, -0.01], lift: [0.04, -0.02, 0.035], gamma: [0.02, -0.025, 0.01] } },
];

export function bakeLut(grade: Grade, lutId: string): Grade {
  const look = LUT_LOOKS.find(l => l.id === lutId);
  if (!look) return { ...grade, lut: 'none' };
  const g = look.grade; const base = defaultGrade(grade);
  const add = (a: number, b = 0) => a + b;
  const add3 = (a: [number, number, number], b?: [number, number, number]): [number, number, number] => b ? [a[0] + b[0], a[1] + b[1], a[2] + b[2]] : [...a];
  return {
    ...grade,
    lut: lutId,
    temperature: Math.max(-100, Math.min(100, add(base.temperature, g.temperature || 0))),
    tint: Math.max(-100, Math.min(100, add(base.tint, g.tint || 0))),
    contrast: Math.max(-100, Math.min(100, add(base.contrast, g.contrast || 0))),
    saturation: Math.max(-100, Math.min(100, add(base.saturation, g.saturation || 0))),
    highlights: Math.max(-100, Math.min(100, add(base.highlights, g.highlights || 0))),
    shadows: Math.max(-100, Math.min(100, add(base.shadows, g.shadows || 0))),
    whites: Math.max(-100, Math.min(100, add(base.whites, g.whites || 0))),
    blacks: Math.max(-100, Math.min(100, add(base.blacks, g.blacks || 0))),
    lift: add3(base.lift, g.lift), gamma: add3(base.gamma, g.gamma), gain: add3(base.gain, g.gain),
  };
}

export function titleStylePreset(styleId: TitleStyle['styleId']): Omit<TitleStyle, 'text' | 'subtext'> {
  switch (styleId) {
    case 'lowerThird': return { styleId, size: 'small', x: 0.08, y: 0.78, align: 'left', color: '#ffffff', accent: '#f0a24b' };
    case 'minimal': return { styleId, size: 'small', x: 0.5, y: 0.86, align: 'center', color: '#f2f3f5', accent: '#cfd3da' };
    case 'editorial': return { styleId, size: 'medium', x: 0.08, y: 0.42, align: 'left', color: '#f6f3ed', accent: '#f0a24b' };
    case 'chapter': return { styleId, size: 'medium', x: 0.08, y: 0.26, align: 'left', color: '#ffffff', accent: '#f0a24b' };
    default: return { styleId: 'cinematic', size: 'large', x: 0.5, y: 0.46, align: 'center', color: '#ffffff', accent: '#f0a24b' };
  }
}

export function defaultTransition(type: ClipTransition['type'] = 'Cross Dissolve', duration = 12): ClipTransition {
  return { type, duration };
}

export function defaultTransform() {
  return { scale: 100, positionX: 0, positionY: 0, rotation: 0, opacity: 100 };
}

export function createMixerStrip(track: Track, idx: number): MixerStrip {
  const eqBands: EqBand[] = [
    { freq: 100, gain: 0, q: 0.9 }, { freq: 800, gain: 0, q: 1.0 }, { freq: 3500, gain: 0, q: 1.2 }, { freq: 10000, gain: 0, q: 0.8 },
  ];
  const defaults: Record<string, { fader: number; eq: number[] }> = {
    A1: { fader: 0, eq: [0, 0, 0, 0] }, A2: { fader: -2.5, eq: [0, 1.0, 0.5, 0] },
    A3: { fader: -1, eq: [0, 0, 0, 0] }, A4: { fader: -4, eq: [-1.5, 0, 0, 0] },
  };
  const d = defaults[track.name] || { fader: 0, eq: [0, 0, 0, 0] };
  return {
    id: `strip_${track.id}`, trackId: track.id, name: track.label || track.name, color: track.color || TRACK_COLORS[track.name] || '#3a9d7a',
    faderDb: d.fader, pan: 0, muted: false, solo: false, eqEnabled: true,
    eqBands: eqBands.map((b, i) => ({ ...b, gain: d.eq[i] ?? 0 })),
    compEnabled: false, threshold: -18, ratio: 3, attack: 10, release: 160, makeup: 0, output: 'Main',
    ...(idx === 0 ? {} : {}),
  };
}

export function defaultMixer(tracks: Track[]): MixerState {
  const audioTracks = tracks.filter(t => t.kind === 'audio');
  return { strips: audioTracks.map((t, i) => createMixerStrip(t, i)), master: { faderDb: 0, muted: false, limiter: true }, busName: 'Main 1' };
}

export const DEFAULT_TRACKS: Track[] = [
  { id: 'V3', name: 'V3', label: 'Titles & Graphics', kind: 'video', color: '#5b7fc7' },
  { id: 'V2', name: 'V2', label: 'Titles / B-Roll', kind: 'video', color: '#4f95bd' },
  { id: 'V1', name: 'V1', label: 'Picture', kind: 'video', color: '#3b82b8' },
  { id: 'A1', name: 'A1', label: 'Dialogue', kind: 'audio', color: '#3a9d7a' },
  { id: 'A2', name: 'A2', label: 'Music', kind: 'audio', color: '#3a8f9d' },
  { id: 'A3', name: 'A3', label: 'SFX', kind: 'audio', color: '#b5873f' },
  { id: 'A4', name: 'A4', label: 'Ambience', kind: 'audio', color: '#8a6bbd' },
];

export const DEFAULT_SETTINGS: ProjectSettings = {
  width: 1920, height: 1080, fps: 24, colorScience: 'DaVinci YRGB', workingSpace: 'Rec.709 Gamma 2.4',
  timelineResolution: '1920 × 1080', previewQuality: 'Full', proxyEnabled: true, proxyResolution: 'Half',
  optimizedMedia: false, lutFolder: 'Resolve LUTs', audioSampleRate: 48000, audioBitDepth: 24,
};

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  presetName: 'H.264 · YouTube 1080p', fileName: 'First_Light_Edit_v01', format: 'mp4', codec: 'h264',
  width: 1920, height: 1080, fps: 24, quality: 'High', bitrateKbps: 12000, exportVideo: true, exportAudio: true,
  audioCodec: 'aac', audioBitrateKbps: 192, audioSampleRate: 48000, pcmBitDepth: 24, dnxProfile: 'dnxhr_hqx', rangeMode: 'Entire Timeline', burnSubtitles: false,
  colorSpace: 'Rec.709 Gamma 2.4', hardwareAcceleration: 'Software',
};

export const EXPORT_PRESETS: { name: string; hint: string; settings: Partial<ExportSettings> }[] = [
  { name: 'H.264 · YouTube 1080p', hint: 'MP4 · 1920×1080 · 24 fps · 12 Mb/s', settings: { format: 'mp4', codec: 'h264', width: 1920, height: 1080, quality: 'High', bitrateKbps: 12000, audioCodec: 'aac' } },
  { name: 'H.264 · Master 1080p', hint: 'MP4 · CRF 14 · slow', settings: { format: 'mp4', codec: 'h264', width: 1920, height: 1080, quality: 'Master', bitrateKbps: undefined, audioCodec: 'aac', audioBitrateKbps: 256 } },
  { name: 'H.265 · UHD 4K', hint: 'MP4 · 3840×2160 · HEVC', settings: { format: 'mp4', codec: 'h265', width: 3840, height: 2160, quality: 'High', bitrateKbps: 35000, audioCodec: 'aac' } },
  { name: 'Apple ProRes 422 HQ', hint: 'MOV · 10-bit 4:2:2 · PCM', settings: { format: 'mov', codec: 'prores', width: 1920, height: 1080, quality: 'Master', bitrateKbps: undefined, audioCodec: 'pcm', audioBitrateKbps: 1536 } },
  { name: 'DNxHR HQX · 1080p', hint: 'MOV · 10-bit 4:2:2 · Avid DNxHR', settings: { format: 'mov', codec: 'dnxhr', dnxProfile: 'dnxhr_hqx', width: 1920, height: 1080, quality: 'High', bitrateKbps: undefined, audioCodec: 'pcm', audioBitrateKbps: 1536 } },
  { name: 'H.264 · DCI 4K', hint: 'MP4 · 4096×2160 · 45 Mb/s', settings: { format: 'mp4', codec: 'h264', width: 4096, height: 2160, quality: 'High', bitrateKbps: 45000, audioCodec: 'aac' } },
  { name: 'AV1 · MP4 1080p', hint: 'MP4 · AV1 (libaom, slow) · AAC', settings: { format: 'mp4', codec: 'av1', width: 1920, height: 1080, quality: 'Standard', bitrateKbps: undefined, audioCodec: 'aac' } },
  { name: 'VP9 · WebM 1080p', hint: 'WebM · VP9 · Opus', settings: { format: 'webm', codec: 'vp9', width: 1920, height: 1080, quality: 'Standard', bitrateKbps: undefined, audioCodec: 'opus' } },
  { name: 'Vertical · Social 1080×1920', hint: 'MP4 · 9:16 · H.264', settings: { format: 'mp4', codec: 'h264', width: 1080, height: 1920, quality: 'High', bitrateKbps: 10000 } },
  { name: 'Audio Only · WAV 24-bit', hint: 'WAV · PCM · 48 kHz', settings: { format: 'wav', codec: 'pcm', exportVideo: false, exportAudio: true, audioCodec: 'pcm', quality: 'Master' } },
  { name: 'Audio Only · MP3 320', hint: 'MP3 · 320 kb/s · 48 kHz', settings: { format: 'mp3', codec: 'mp3', exportVideo: false, exportAudio: true, audioCodec: 'mp3', audioBitrateKbps: 320, quality: 'High' } },
];

export function createFusionNode(type: FusionNodeType, x: number, y: number, name?: string): FusionNode {
  const count = type === 'MediaIn' ? 'MediaIn1' : type === 'MediaOut' ? 'MediaOut1' : type === 'Text+' ? 'Text1' : type === 'Blur' ? 'Blur1' : type === 'ColorCorrector' ? 'ColorCorrector1' : type === 'Transform' ? 'Transform1' : type === 'Merge' ? 'Merge1' : type === 'Glow' ? 'Glow1' : type === 'Tracker' ? 'Tracker1' : 'Background1';
  const params: Record<string, string | number | boolean> = {};
  if (type === 'Blur') Object.assign(params, { amount: 14, blend: 100 });
  if (type === 'Glow') Object.assign(params, { amount: 22, blend: 45 });
  if (type === 'ColorCorrector') Object.assign(params, { exposure: 0, contrast: 0, saturation: 0, temperature: 0 });
  if (type === 'Transform') Object.assign(params, { size: 100, aspect: 100, centerX: 0, centerY: 0, angle: 0 });
  if (type === 'Text+') Object.assign(params, { text: 'YOUR TITLE', size: 64, color: '#ffffff', x: 0.5, y: 0.5, tracking: 0 });
  if (type === 'Background') Object.assign(params, { color: '#121a26', alpha: 100 });
  if (type === 'Merge') Object.assign(params, { blend: 100, centerX: 0, centerY: 0, size: 100 });
  return { id: uid('fn'), type, name: name || count, x, y, enabled: true, params };
}

export function createDefaultFusionComp(): FusionComp {
  const mediaIn = createFusionNode('MediaIn', 70, 150);
  const mediaOut = createFusionNode('MediaOut', 420, 150);
  return { nodes: [mediaIn, mediaOut], edges: [{ id: uid('edge'), from: mediaIn.id, to: mediaOut.id, toPort: 'input' }], activeNodeId: mediaOut.id };
}

export function nowIso(): string {
  return new Date().toISOString();
}
