// Shared document model for Mylan Resolve Studio.
// Every workspace reads and writes this one project document.

export type WorkspaceId = 'media' | 'cut' | 'edit' | 'fusion' | 'color' | 'fairlight' | 'deliver' | 'ai' | 'cinema';
export type MediaKind = 'video' | 'audio' | 'image';
export type ClipKind = 'video' | 'audio' | 'title';
export type ToolMode = 'select' | 'blade' | 'trim' | 'ripple' | 'roll' | 'slip' | 'slide' | 'zoom';

export interface Bin {
  id: string;
  name: string;
  color: string;
  parentId: string | null;
}

export interface MediaItem {
  id: string;
  name: string;
  fileName: string;
  url: string;
  proxyUrl?: string;
  thumbUrl: string;
  kind: MediaKind;
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  audioCodec?: string;
  sampleRate?: number;
  channels?: number;
  bitrate?: number;
  size?: number;
  folderId: string | null;
  tags: string[];
  addedAt: string;
  proxyStatus: 'ready' | 'pending' | 'none' | 'failed';
  description?: string;
  camera?: string;
  lens?: string;
  iso?: number;
  shutter?: string;
  aperture?: string;
  focalLength?: string;
  whiteBalance?: string;
  colorSpace?: string;
  hasAudio?: boolean;
  favorite?: boolean;
  scene?: string;
  take?: string;
  reel?: string;
  originalName?: string;
}

export interface GradeWindow {
  enabled: boolean;
  shape: 'ellipse' | 'rectangle';
  x: number; // 0..1 centre
  y: number; // 0..1 centre
  w: number; // 0..1
  h: number; // 0..1
  feather: number; // 0..1
  invert: boolean;
}

export interface Grade {
  temperature: number; // -100..100
  tint: number; // -100..100
  exposure: number; // stops, -3..3
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  whites: number; // -100..100
  blacks: number; // -100..100
  saturation: number; // -100..100
  vibrance: number; // -100..100
  hue: number; // degrees
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];
  lut: string; // built-in look id or 'none'
  window: GradeWindow;
}

export interface GradeNode {
  id: string;
  name: string;
  enabled: boolean;
  grade: Grade;
  x: number;
  y: number;
}

export interface ClipTransform {
  scale: number; // percent
  positionX: number; // percent of frame width
  positionY: number; // percent of frame height
  rotation: number; // degrees
  opacity: number; // 0..100
}

export interface TitleStyle {
  text: string;
  subtext?: string;
  styleId: 'cinematic' | 'lowerThird' | 'minimal' | 'editorial' | 'chapter';
  size: 'small' | 'medium' | 'large';
  x: number; // 0..1
  y: number; // 0..1
  align: 'left' | 'center' | 'right';
  color: string;
  accent?: string;
}

export interface ClipTransition {
  type: 'Cross Dissolve' | 'Dip to Black' | 'Dip to White' | 'Film Dissolve' | 'Wipe' | 'Edge Wipe' | 'Iris';
  duration: number; // frames
}

export type FusionNodeType = 'MediaIn' | 'Background' | 'Text+' | 'Blur' | 'ColorCorrector' | 'Transform' | 'Merge' | 'MediaOut' | 'Tracker' | 'Glow';

export interface FusionNode {
  id: string;
  type: FusionNodeType;
  name: string;
  x: number;
  y: number;
  enabled: boolean;
  params: Record<string, string | number | boolean>;
}

export interface FusionEdge {
  id: string;
  from: string;
  to: string;
  toPort: 'input' | 'background' | 'foreground';
}

export interface FusionComp {
  nodes: FusionNode[];
  edges: FusionEdge[];
  activeNodeId?: string;
}

export interface TimelineClip {
  id: string;
  name: string;
  kind: ClipKind;
  mediaId?: string;
  trackId: string;
  start: number; // timeline frames
  duration: number; // frames
  sourceIn: number; // source frames
  color: string;
  opacity: number; // 0..100
  volume: number; // dB
  fadeIn: number; // frames
  fadeOut: number; // frames
  speed: number;
  locked?: boolean;
  linkGroup?: string;
  includeAudio?: boolean;
  transform: ClipTransform;
  gradeNodes: GradeNode[];
  activeGradeNodeId?: string;
  fusion?: FusionComp;
  transitionIn?: ClipTransition;
  transitionOut?: ClipTransition;
  title?: TitleStyle;
  notes?: string;
}

export interface Track {
  id: string;
  name: string;
  label: string;
  kind: 'video' | 'audio';
  color: string;
  muted?: boolean;
  solo?: boolean;
  locked?: boolean;
  hidden?: boolean;
}

export interface Marker {
  id: string;
  time: number; // timeline frame
  color: 'Red' | 'Orange' | 'Yellow' | 'Green' | 'Cyan' | 'Blue' | 'Purple' | 'Pink' | 'White';
  name: string;
  note?: string;
  duration?: number;
  frame?: number;
  source?: 'user' | 'scene-detect' | 'ai';
}

export interface EqBand {
  freq: number;
  gain: number;
  q: number;
}

export interface MixerStrip {
  id: string;
  trackId: string;
  name: string;
  color: string;
  faderDb: number;
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
  eqEnabled: boolean;
  eqBands: EqBand[];
  compEnabled: boolean;
  threshold: number;
  ratio: number;
  attack: number;
  release: number;
  makeup: number;
  output: string;
}

export interface MixerState {
  strips: MixerStrip[];
  master: { faderDb: number; muted: boolean; limiter: boolean };
  busName: string;
}

export interface TranscriptSegment {
  id: string;
  start: number; // seconds
  end: number;
  text: string;
  speaker?: string;
}

export interface TranscriptDoc {
  mediaId: string;
  language: string;
  segments: TranscriptSegment[];
  source: 'demo' | 'ai' | 'manual';
  updatedAt: string;
}

export interface CaptionCue {
  id: string;
  start: number; // timeline frames
  end: number;
  text: string;
  enabled: boolean;
}

export interface GradeStill {
  id: string;
  name: string;
  thumbUrl: string;
  grade: Grade;
  createdAt: string;
  clipName?: string;
}

export interface Shot {
  id: string;
  scene: string;
  shot: string;
  description: string;
  lens: string;
  focalLength: string;
  fps: string;
  movement: string;
  status: 'Planned' | 'Ready' | 'Shot' | 'Wrapped';
  mediaId?: string;
  notes: string;
}

export interface ProductionNote {
  id: string;
  category: 'Story' | 'Camera' | 'Lighting' | 'Sound' | 'Continuity' | 'Schedule';
  title: string;
  body: string;
  author: string;
  date: string;
  pinned: boolean;
}

export interface CameraReport {
  id: string;
  reel: string;
  date: string;
  location: string;
  camera: string;
  operator: string;
  lensSet: string;
  clips: number;
  status: 'Draft' | 'Submitted' | 'Approved';
  notes: string;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  colorScience: string;
  workingSpace: string;
  timelineResolution: string;
  previewQuality: 'Full' | 'Half' | 'Quarter';
  proxyEnabled: boolean;
  proxyResolution: 'Half' | 'Quarter';
  optimizedMedia: boolean;
  lutFolder: string;
  audioSampleRate: number;
  audioBitDepth: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  time: string;
  actions?: string[];
}

export interface Project {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: ProjectSettings;
  bins: Bin[];
  media: MediaItem[];
  tracks: Track[];
  clips: TimelineClip[];
  markers: Marker[];
  mixer: MixerState;
  transcripts: Record<string, TranscriptDoc>;
  captions: CaptionCue[];
  gradeStills: GradeStill[];
  shotList: Shot[];
  notes: ProductionNote[];
  cameraReports: CameraReport[];
  aiHistory: ChatMessage[];
  notesProject?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  clipCount: number;
  mediaCount: number;
  width: number;
  height: number;
  fps: number;
  thumbUrl?: string;
}

export interface ExportSettings {
  presetName: string;
  fileName: string;
  format: 'mp4' | 'mov' | 'webm' | 'wav' | 'mp3';
  codec: 'h264' | 'h265' | 'prores' | 'dnxhr' | 'av1' | 'vp9' | 'aac' | 'pcm' | 'mp3';
  dnxProfile?: 'dnxhr_hqx' | 'dnxhr_hq' | 'dnxhr_sq';
  audioSampleRate?: 44100 | 48000;
  pcmBitDepth?: 16 | 24;
  width: number;
  height: number;
  fps: number;
  quality: 'Draft' | 'Standard' | 'High' | 'Master';
  bitrateKbps?: number;
  exportVideo: boolean;
  exportAudio: boolean;
  audioCodec: 'aac' | 'pcm' | 'opus' | 'mp3';
  audioBitrateKbps: number;
  rangeMode: 'Entire Timeline' | 'In to Out';
  burnSubtitles: boolean;
  colorSpace: string;
  hardwareAcceleration: 'Software' | 'Auto';
}

export interface RenderJob {
  id: string;
  projectId: string;
  projectName: string;
  presetName: string;
  fileName: string;
  format: string;
  codec: string;
  resolution: string;
  fps: number;
  status: 'Queued' | 'Rendering' | 'Completed' | 'Failed' | 'Cancelled';
  progress: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  url?: string;
  size?: number;
  logTail?: string;
  log?: string;
  command?: string;
  settings?: ExportSettings;
  verification?: OutputVerification;
}

export interface OutputVerification {
  ok: boolean; checkedAt: string; problems: string[]; format?: string; durationSec?: number; size?: number; avDeltaSec?: number;
  expected: { width: number; height: number; fps: number; durationSec: number; video: boolean; audio: boolean };
  video?: { codec: string; profile?: string; width: number; height: number; fps: number; frames?: number; pixFmt?: string };
  audio?: { codec: string; sampleRate: number; channels: number; channelLayout?: string };
}

export interface ProjectBackup { file: string; savedAt: string; size: number; name: string; clipCount: number; mediaCount: number; }

export interface LutMeta {
  id: string; name: string; title: string; kind: '1d' | '3d'; size: number;
  domainMin: number[]; domainMax: number[]; rows: number; bytes: number; fileName: string; uploadedAt: string;
}

export interface ExportedGradeLut { title: string; kind: '3d'; size: number; rows: number; bytes: number; content: string; }

export interface LoudnessResult { integratedLufs: number; lra: number; truePeakDbfs: number; durationSec: number; standard: string; measuredAt: string; }

export interface AIConfig {
  provider: 'none' | 'openai' | 'anthropic' | 'google' | 'ollama' | 'custom';
  baseUrl: string;
  model: string;
  hasKey: boolean;
  configured: boolean;
  transcriptionModel?: string;
}

export interface AutomationCommand {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  source?: string;
  createdAt?: number;
}

export interface AutomationResult {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface CommandResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  message?: string;
}
