// Builds the seeded demo project. All IDs are stable so automation scripts can drive it.
import fs from 'node:fs';
import path from 'node:path';

const COLORS = { V1: '#3b82b8', V2: '#4f95bd', V3: '#5b7fc7', title: '#8b6ee8', audio: '#3d8f8a' };

function fileSize(mediaDir, fileName) { try { return fs.statSync(path.join(mediaDir, fileName)).size; } catch { return undefined; } }

export function buildDemoProject(mediaDir) {
  const m = (fileName) => `/assets/media/${fileName}`;
  const t = (name) => `/assets/thumbs/${name}`;
  const baseVideo = { width: 1280, height: 720, fps: 24, codec: 'H.264', audioCodec: 'AAC', sampleRate: 48000, channels: 2, bitrate: 8200000, colorSpace: 'Rec.709', proxyStatus: 'none', hasAudio: true, addedAt: '2026-12-18T09:12:00.000Z', camera: 'Mylan Resolve Studio Cine 6K', iso: 800, shutter: '1/48', aperture: 'T2.0', whiteBalance: '5600K' };
  const media = [
    { ...baseVideo, id: 'm_ridge', name: 'A001_C003 · Ridge at First Light', fileName: 'A001_C003_ridge_first_light.mp4', url: m('A001_C003_ridge_first_light.mp4'), thumbUrl: t('ridge.jpg'), kind: 'video', duration: 6.5, size: fileSize(mediaDir, 'A001_C003_ridge_first_light.mp4'), folderId: 'bin_picture', tags: ['landscape', 'sunrise', 'hero', 'exterior'], favorite: true, description: 'Dawn breaks over the northern ridge as a lone hiker crosses the saddle. Hero opening shot.', lens: 'Atlas Orion 40mm', focalLength: '40mm', scene: '1', take: '3', reel: 'A001', camera: 'Mylan Resolve Studio Cine 6K · 6K Open Gate' },
    { ...baseVideo, id: 'm_neon', name: 'A002_C011 · Rain on Meridian St', fileName: 'A002_C011_rain_meridian.mp4', url: m('A002_C011_rain_meridian.mp4'), thumbUrl: t('neon.jpg'), kind: 'video', duration: 5.5, size: fileSize(mediaDir, 'A002_C011_rain_meridian.mp4'), folderId: 'bin_picture', tags: ['city', 'night', 'neon', 'rain', 'exterior'], favorite: true, description: 'A figure with an umbrella crosses Meridian Street in the rain. Anamorphic flares, magenta and cyan practicals.', lens: 'Atlas Orion 32mm', focalLength: '32mm', scene: '1', take: '11', reel: 'A002', iso: 1600, whiteBalance: '4300K' },
    { ...baseVideo, id: 'm_ocean', name: 'A003_C002 · Tide Against Basalt', fileName: 'A003_C002_tide_basalt.mp4', url: m('A003_C002_tide_basalt.mp4'), thumbUrl: t('ocean.jpg'), kind: 'video', duration: 5.5, size: fileSize(mediaDir, 'A003_C002_tide_basalt.mp4'), folderId: 'bin_picture', tags: ['ocean', 'sunset', 'waves', 'exterior'], description: 'Waves break over black volcanic rock at golden hour. Sea spray catches the backlight.', lens: 'Atlas Orion 50mm', focalLength: '50mm', scene: '2', take: '2', reel: 'A003', iso: 400 },
    { ...baseVideo, id: 'm_camera', name: 'B001_C007 · The Operator', fileName: 'B001_C007_the_operator.mp4', url: m('B001_C007_the_operator.mp4'), thumbUrl: t('camera.jpg'), kind: 'video', duration: 4.5, size: fileSize(mediaDir, 'B001_C007_the_operator.mp4'), folderId: 'bin_picture', tags: ['camera', 'crew', 'b-roll', 'golden hour'], description: 'Cinema camera on sticks silhouetted against the setting sun. Dust drifts through the frame.', lens: 'Atlas Orion 85mm', focalLength: '85mm', scene: '2', take: '7', reel: 'B001', iso: 320, aperture: 'T1.8' },
    { ...baseVideo, id: 'm_desert', name: 'A004_C019 · Last Road Out', fileName: 'A004_C019_last_road_out.mp4', url: m('A004_C019_last_road_out.mp4'), thumbUrl: t('desert.jpg'), kind: 'video', duration: 5.5, size: fileSize(mediaDir, 'A004_C019_last_road_out.mp4'), folderId: 'bin_picture', tags: ['desert', 'road', 'dusk', 'car', 'exterior'], favorite: true, description: 'Tail lights recede down an empty highway at blue hour. Final image of the film.', lens: 'Atlas Orion 40mm', focalLength: '40mm', scene: '3', take: '19', reel: 'A004', iso: 1000, whiteBalance: '4800K' },
    { ...baseVideo, id: 'm_forest', name: 'A005_C004 · Forest From Above', fileName: 'A005_C004_forest_from_above.mp4', url: m('A005_C004_forest_from_above.mp4'), thumbUrl: t('forest.jpg'), kind: 'video', duration: 6.0, size: fileSize(mediaDir, 'A005_C004_forest_from_above.mp4'), folderId: 'bin_selects', tags: ['forest', 'aerial', 'river', 'selects'], description: 'Aerial over misty pine forest and a winding river at dawn. Alternate opener — reserved as a select.', lens: 'Atlas Orion 24mm', focalLength: '24mm', scene: '3', take: '4', reel: 'A005', iso: 640, camera: 'Mylan Resolve Studio Cine 6K · Drone' },
    { id: 'm_music', name: 'MUS_First_Light · Temp Score', fileName: 'music_first_light.m4a', url: m('music_first_light.m4a'), thumbUrl: t('music_first_light.jpg'), kind: 'audio', duration: 28, width: 0, height: 0, fps: 0, codec: 'AAC', audioCodec: 'AAC', sampleRate: 44100, channels: 2, bitrate: 192000, size: fileSize(mediaDir, 'music_first_light.m4a'), folderId: 'bin_sound', tags: ['music', 'score', 'temp', 'synth'], addedAt: '2026-12-18T09:20:00.000Z', proxyStatus: 'none', hasAudio: true, favorite: true, description: 'Original synthesized temp score generated for this demo project. Replace with a licensed cue before delivery.' },
    { id: 'm_amb', name: 'AMB_Wind_and_Water · Ambience Bed', fileName: 'amb_wind_and_water.m4a', url: m('amb_wind_and_water.m4a'), thumbUrl: t('amb_wind_and_water.jpg'), kind: 'audio', duration: 28, width: 0, height: 0, fps: 0, codec: 'AAC', audioCodec: 'AAC', sampleRate: 44100, channels: 2, bitrate: 192000, size: fileSize(mediaDir, 'amb_wind_and_water.m4a'), folderId: 'bin_sound', tags: ['ambience', 'wind', 'water', 'atmos'], addedAt: '2026-12-18T09:21:00.000Z', proxyStatus: 'none', hasAudio: true, description: 'Layered wind and water bed for the ridge and ocean scenes.' },
    { id: 'm_sfx', name: 'SFX_Neon_Riser · Transition', fileName: 'sfx_neon_riser.m4a', url: m('sfx_neon_riser.m4a'), thumbUrl: t('sfx_neon_riser.jpg'), kind: 'audio', duration: 2.5, width: 0, height: 0, fps: 0, codec: 'AAC', audioCodec: 'AAC', sampleRate: 44100, channels: 2, bitrate: 192000, size: fileSize(mediaDir, 'sfx_neon_riser.m4a'), folderId: 'bin_sound', tags: ['sfx', 'riser', 'transition', 'sweetener'], addedAt: '2026-12-18T09:22:00.000Z', proxyStatus: 'none', hasAudio: true, description: 'Short synthesized riser shaped to peak on the cut to Meridian Street.' },
  ];

  const grade = (o = {}) => ({ temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, saturation: 0, vibrance: 0, hue: 0, lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0], lut: 'none', window: { enabled: false, shape: 'ellipse', x: 0.5, y: 0.5, w: 0.55, h: 0.65, feather: 0.35, invert: false }, ...o });
  const node = (id, name, g, x, y, enabled = true) => ({ id, name, enabled, grade: g, x, y });
  const transform = () => ({ scale: 100, positionX: 0, positionY: 0, rotation: 0, opacity: 100 });

  const ridgeNodes = [
    node('gn_ridge_1', 'Node 01 · Teal & Orange', grade({ temperature: 16, contrast: 14, saturation: 8, highlights: 6, shadows: -4, lift: [0, 0.022, 0.04], gain: [0.045, 0.014, -0.03], gamma: [0.02, 0.004, -0.012], lut: 'film-teal-orange' }), 20, 40),
    node('gn_ridge_2', 'Node 02 · Sky Polish', grade({ exposure: 0.1, contrast: 5, vibrance: 10, highlights: -8 }), 205, 40),
    node('gn_ridge_3', 'Node 03 · Vignette', grade({}), 390, 40, false),
  ];
  const neonNodes = [node('gn_neon_1', 'Node 01 · Neon Night', grade({ temperature: -14, contrast: 12, saturation: 10, shadows: -5, lift: [-0.02, -0.005, 0.035], gain: [-0.025, 0.005, 0.04], gamma: [0.01, -0.01, 0.03] }), 20, 40)];
  const oceanNodes = [node('gn_ocean_1', 'Node 01 · Golden Coast', grade({ temperature: 12, contrast: 8, saturation: 6, gain: [0.035, 0.015, -0.02], gamma: [0.01, 0.005, -0.015] }), 20, 40)];
  const plainNodes = (id) => [node(id, 'Node 01', grade(), 20, 40)];

  const fusionRidge = {
    nodes: [
      { id: 'fn_in', type: 'MediaIn', name: 'MediaIn1', x: 40, y: 130, enabled: true, params: {} },
      { id: 'fn_cc', type: 'ColorCorrector', name: 'ColorCorrector1', x: 230, y: 130, enabled: true, params: { exposure: 0.06, contrast: 8, saturation: 4, temperature: 8 } },
      { id: 'fn_glow', type: 'Glow', name: 'Glow1', x: 420, y: 130, enabled: true, params: { amount: 14, blend: 25 } },
      { id: 'fn_out', type: 'MediaOut', name: 'MediaOut1', x: 610, y: 130, enabled: true, params: {} },
    ],
    edges: [
      { id: 'fe_1', from: 'fn_in', to: 'fn_cc', toPort: 'input' },
      { id: 'fe_2', from: 'fn_cc', to: 'fn_glow', toPort: 'input' },
      { id: 'fe_3', from: 'fn_glow', to: 'fn_out', toPort: 'input' },
    ],
    activeNodeId: 'fn_cc',
  };

  const title = (text, subtext, styleId, size, x, y, align) => ({ text, subtext, styleId, size, x, y, align, color: '#ffffff', accent: '#f0a24b' });
  const titleBase = { color: COLORS.title, opacity: 100, volume: 0, speed: 1, transform: transform(), gradeNodes: [node('gn_title', 'Node 01', grade(), 20, 40)] };

  const clips = [
    {
      id: 'c_ridge', name: 'A001_C003 · Ridge at First Light', kind: 'video', mediaId: 'm_ridge', trackId: 'V1', start: 0, duration: 156, sourceIn: 0,
      color: '#3c7fb8', opacity: 100, volume: 0, fadeIn: 12, fadeOut: 0, speed: 1, includeAudio: false, transform: transform(),
      gradeNodes: ridgeNodes, activeGradeNodeId: 'gn_ridge_1', fusion: fusionRidge, transitionIn: { type: 'Dip to Black', duration: 14 },
    },
    {
      id: 'c_neon', name: 'A002_C011 · Rain on Meridian St', kind: 'video', mediaId: 'm_neon', trackId: 'V1', start: 156, duration: 132, sourceIn: 0,
      color: '#4c8fbf', opacity: 100, volume: 0, fadeIn: 2, fadeOut: 0, speed: 1, includeAudio: false, transform: transform(),
      gradeNodes: neonNodes, activeGradeNodeId: 'gn_neon_1', transitionIn: { type: 'Cross Dissolve', duration: 8 },
    },
    {
      id: 'c_ocean', name: 'A003_C002 · Tide Against Basalt', kind: 'video', mediaId: 'm_ocean', trackId: 'V1', start: 288, duration: 132, sourceIn: 0,
      color: '#3d8f8a', opacity: 100, volume: 0, fadeIn: 2, fadeOut: 0, speed: 1, includeAudio: false, transform: transform(),
      gradeNodes: oceanNodes, activeGradeNodeId: 'gn_ocean_1',
    },
    {
      id: 'c_camera', name: 'B001_C007 · The Operator', kind: 'video', mediaId: 'm_camera', trackId: 'V1', start: 420, duration: 108, sourceIn: 0,
      color: '#b8694e', opacity: 100, volume: 0, fadeIn: 2, fadeOut: 0, speed: 1, includeAudio: false, transform: transform(),
      gradeNodes: plainNodes('gn_camera_1'), activeGradeNodeId: 'gn_camera_1',
    },
    {
      id: 'c_desert', name: 'A004_C019 · Last Road Out', kind: 'video', mediaId: 'm_desert', trackId: 'V1', start: 528, duration: 132, sourceIn: 0,
      color: '#7c6fd6', opacity: 100, volume: 0, fadeIn: 2, fadeOut: 24, speed: 1, includeAudio: false, transform: transform(),
      gradeNodes: plainNodes('gn_desert_1'), activeGradeNodeId: 'gn_desert_1', transitionOut: { type: 'Dip to Black', duration: 20 },
    },
    {
      ...structuredClone(titleBase), id: 't_main_title', name: 'Title · FIRST LIGHT', kind: 'title', trackId: 'V2', start: 8, duration: 92, sourceIn: 0, fadeIn: 14, fadeOut: 16,
      title: title('FIRST LIGHT', 'A SHORT FILM BY YOUR NAME', 'cinematic', 'large', 0.5, 0.42, 'center'),
    },
    {
      ...structuredClone(titleBase), id: 't_lower', name: 'Lower Third · Meridian Street', kind: 'title', trackId: 'V3', start: 170, duration: 78, sourceIn: 0, fadeIn: 10, fadeOut: 12,
      title: title('MERIDIAN STREET', '02:14 AM · RAIN / SCENE 1 · TAKE 11', 'lowerThird', 'small', 0.075, 0.77, 'left'),
    },
    {
      ...structuredClone(titleBase), id: 't_end_title', name: 'Title · Every Frame', kind: 'title', trackId: 'V2', start: 432, duration: 86, sourceIn: 0, fadeIn: 12, fadeOut: 14,
      title: title('EVERY FRAME\nTELLS A TRUTH', 'RESOLVE STUDIO', 'editorial', 'medium', 0.07, 0.34, 'left'),
    },
    {
      id: 'c_music', name: 'MUS_First_Light · Temp Score', kind: 'audio', mediaId: 'm_music', trackId: 'A2', start: 0, duration: 640, sourceIn: 0,
      color: '#3a8f9d', opacity: 100, volume: 0, fadeIn: 18, fadeOut: 40, speed: 1, transform: transform(), gradeNodes: plainNodes('gn_audio_1'),
    },
    {
      id: 'c_sfx', name: 'SFX_Neon_Riser', kind: 'audio', mediaId: 'm_sfx', trackId: 'A3', start: 126, duration: 30, sourceIn: 0,
      color: '#b5873f', opacity: 100, volume: -2, fadeIn: 0, fadeOut: 2, speed: 1, transform: transform(), gradeNodes: plainNodes('gn_audio_2'),
    },
    {
      id: 'c_amb', name: 'AMB_Wind_and_Water', kind: 'audio', mediaId: 'm_amb', trackId: 'A4', start: 0, duration: 640, sourceIn: 0,
      color: '#8a6bbd', opacity: 100, volume: -3, fadeIn: 20, fadeOut: 44, speed: 1, transform: transform(), gradeNodes: plainNodes('gn_audio_3'),
    },
  ];

  const tracks = [
    { id: 'V3', name: 'V3', label: 'Titles & Graphics', kind: 'video', color: '#5b7fc7' },
    { id: 'V2', name: 'V2', label: 'Titles / B-Roll', kind: 'video', color: '#4f95bd' },
    { id: 'V1', name: 'V1', label: 'Picture', kind: 'video', color: '#3b82b8' },
    { id: 'A1', name: 'A1', label: 'Dialogue', kind: 'audio', color: '#3a9d7a', muted: false },
    { id: 'A2', name: 'A2', label: 'Music', kind: 'audio', color: '#3a8f9d' },
    { id: 'A3', name: 'A3', label: 'SFX', kind: 'audio', color: '#b5873f' },
    { id: 'A4', name: 'A4', label: 'Ambience', kind: 'audio', color: '#8a6bbd' },
  ];

  const strip = (trackId, name, color, faderDb, eq = [0, 0, 0, 0], comp = null) => ({
    id: `strip_${trackId}`, trackId, name, color, faderDb, pan: 0, muted: false, solo: false, eqEnabled: true,
    eqBands: [{ freq: 100, gain: eq[0], q: 0.9 }, { freq: 800, gain: eq[1], q: 1.0 }, { freq: 3500, gain: eq[2], q: 1.2 }, { freq: 10000, gain: eq[3], q: 0.8 }],
    compEnabled: !!comp, threshold: comp?.threshold ?? -18, ratio: comp?.ratio ?? 3, attack: comp?.attack ?? 10, release: comp?.release ?? 160, makeup: comp?.makeup ?? 0, output: 'Main',
  });
  const mixer = {
    strips: [
      strip('A1', 'Dialogue', '#3a9d7a', 0, [0, 0, 0, 0], { threshold: -16, ratio: 3, attack: 8, release: 160, makeup: 2 }),
      strip('A2', 'Music', '#3a8f9d', -2.5, [0, 1.0, 0.5, 1.2]),
      strip('A3', 'SFX', '#b5873f', -2, [0, 0, 0, 0]),
      strip('A4', 'Ambience', '#8a6bbd', -6, [-2, 0, 0, 0], { threshold: -20, ratio: 2, attack: 20, release: 250, makeup: 0 }),
    ],
    master: { faderDb: -1, muted: false, limiter: true }, busName: 'Main 1',
  };

  const transcripts = {
    m_ridge: { mediaId: 'm_ridge', language: 'English', source: 'demo', updatedAt: '2026-12-18T09:40:00.000Z', segments: [
      { id: 'tr_1', start: 0.4, end: 2.3, text: 'Every journey starts before sunrise.', speaker: 'Narrator' },
      { id: 'tr_2', start: 2.7, end: 4.6, text: 'We climb to find a wider view.', speaker: 'Narrator' },
      { id: 'tr_3', start: 5.0, end: 6.4, text: 'First light arrives without warning.', speaker: 'Narrator' },
    ] },
    m_neon: { mediaId: 'm_neon', language: 'English', source: 'demo', updatedAt: '2026-12-18T09:41:00.000Z', segments: [
      { id: 'tr_4', start: 0.3, end: 2.5, text: 'The city keeps its own time after midnight.', speaker: 'Narrator' },
      { id: 'tr_5', start: 2.9, end: 5.1, text: 'Rain turns every street into a mirror.', speaker: 'Narrator' },
    ] },
    m_ocean: { mediaId: 'm_ocean', language: 'English', source: 'demo', updatedAt: '2026-12-18T09:42:00.000Z', segments: [
      { id: 'tr_6', start: 0.2, end: 2.6, text: 'The tide has been editing this coastline for centuries.', speaker: 'Narrator' },
      { id: 'tr_7', start: 2.9, end: 5.3, text: 'It never repeats the same cut twice.', speaker: 'Narrator' },
    ] },
    m_camera: { mediaId: 'm_camera', language: 'English', source: 'demo', updatedAt: '2026-12-18T09:43:00.000Z', segments: [
      { id: 'tr_8', start: 0.2, end: 2.1, text: 'A camera is only a witness.', speaker: 'Narrator' },
      { id: 'tr_9', start: 2.4, end: 4.2, text: 'The operator chooses where to look.', speaker: 'Narrator' },
    ] },
    m_desert: { mediaId: 'm_desert', language: 'English', source: 'demo', updatedAt: '2026-12-18T09:44:00.000Z', segments: [
      { id: 'tr_10', start: 0.3, end: 2.6, text: 'One road left. One last chance to disappear.', speaker: 'Narrator' },
      { id: 'tr_11', start: 3.0, end: 5.3, text: 'Headlights against the edge of the map.', speaker: 'Narrator' },
    ] },
  };

  const captions = [
    { id: 'cap_1', start: 72, end: 142, text: 'Every journey starts before sunrise.', enabled: true },
    { id: 'cap_2', start: 166, end: 252, text: 'The city keeps its own time after midnight.', enabled: true },
    { id: 'cap_3', start: 300, end: 382, text: 'The tide has been editing this coastline for centuries.', enabled: true },
    { id: 'cap_4', start: 440, end: 508, text: 'A camera is only a witness.', enabled: true },
    { id: 'cap_5', start: 548, end: 632, text: 'Headlights against the edge of the map.', enabled: true },
  ];

  const stillGrade = (name, lut, extra = {}) => {
    const base = grade();
    const merged = { ...base, ...extra, lut };
    return merged;
  };
  const gradeStills = [
    { id: 'gs_1', name: 'First Light · Teal & Orange', clipName: 'Ridge at First Light', thumbUrl: '/assets/thumbs/look_ridge.jpg', createdAt: '2026-12-18T10:02:00.000Z', grade: stillGrade('Teal & Orange', 'film-teal-orange', { temperature: 16, contrast: 16, saturation: 10, lut: 'film-teal-orange', gain: [0.045, 0.014, -0.03], gamma: [0.02, 0.004, -0.012], lift: [0, 0.022, 0.04] }) },
    { id: 'gs_2', name: 'Neon Night · Cool Cyan', clipName: 'Rain on Meridian St', thumbUrl: '/assets/thumbs/look_neon.jpg', createdAt: '2026-12-18T10:04:00.000Z', grade: stillGrade('Neon Night', 'nightfall', { temperature: -14, contrast: 12, saturation: 12, lift: [-0.02, -0.005, 0.035], gain: [-0.025, 0.005, 0.04] }) },
    { id: 'gs_3', name: 'Golden Coast · Warm', clipName: 'Tide Against Basalt', thumbUrl: '/assets/thumbs/look_ocean.jpg', createdAt: '2026-12-18T10:06:00.000Z', grade: stillGrade('Golden Coast', 'cine-warm', { temperature: 14, contrast: 8, saturation: 8, gain: [0.035, 0.015, -0.02] }) },
  ];

  const shotList = [
    { id: 'sh_1', scene: '1', shot: '1A', description: 'Ridge at first light — lone hiker crosses the saddle.', lens: 'Atlas Orion 40mm', focalLength: '40mm', fps: '24', movement: 'Slow push-in', status: 'Wrapped', mediaId: 'm_ridge', notes: 'Hero opener. Hiker enters frame left at 00:00:01:12.' },
    { id: 'sh_2', scene: '1', shot: '1B', description: 'Meridian St — rain, neon practicals, umbrella silhouette.', lens: 'Atlas Orion 32mm', focalLength: '32mm', fps: '24', movement: 'Handheld drift', status: 'Wrapped', mediaId: 'm_neon', notes: 'Anamorphic flare from cyan sign. Keep reflections in lower third.' },
    { id: 'sh_3', scene: '2', shot: '2A', description: 'Basalt cove — waves breaking at golden hour.', lens: 'Atlas Orion 50mm', focalLength: '50mm', fps: '24', movement: 'Locked off + pan', status: 'Wrapped', mediaId: 'm_ocean', notes: 'Spray backlit. Protect highlights on the sun disc.' },
    { id: 'sh_4', scene: '2', shot: '2B', description: 'Behind the scenes — operator and cinema camera at sunset.', lens: 'Atlas Orion 85mm', focalLength: '85mm', fps: '24', movement: 'Static', status: 'Wrapped', mediaId: 'm_camera', notes: 'Shoot wide open for dust bokeh.' },
    { id: 'sh_5', scene: '3', shot: '3A', description: 'Desert highway — blue hour, tail lights receding.', lens: 'Atlas Orion 40mm', focalLength: '40mm', fps: '24', movement: 'Crane down', status: 'Shot', mediaId: 'm_desert', notes: 'Final image. Fade to black over 20 frames.' },
    { id: 'sh_6', scene: '3', shot: '3B', description: 'Aerial forest and river at dawn — alternate opener.', lens: 'Atlas Orion 24mm', focalLength: '24mm', fps: '24', movement: 'Drone orbit', status: 'Ready', mediaId: 'm_forest', notes: 'Select in bin 03. Could replace ridge in a softer cut.' },
    { id: 'sh_7', scene: '3', shot: '3C', description: 'Pick-up — hiker silhouette against sunrise, tighter framing.', lens: 'Atlas Orion 50mm', focalLength: '50mm', fps: '24', movement: 'Static', status: 'Planned', notes: 'Golden hour call time 06:10. Needs ND 1.2 and haze.' },
  ];
  const notes = [
    { id: 'nt_1', category: 'Story', title: 'Cut direction — “less postcard, more journey”', body: 'Keep the opening quiet. Let the ridge hold for at least six seconds before the city arrives. Every cut should feel like a new chapter of one walk, not a montage of pretty frames.', author: 'Director', date: '2026-12-18', pinned: true },
    { id: 'nt_2', category: 'Camera', title: 'Lens character', body: 'Atlas Orion set throughout. Keep flare and falloff in the grade. Do not over-correct edge softness in Fusion.', author: 'DoP', date: '2026-12-18', pinned: false },
    { id: 'nt_3', category: 'Sound', title: 'Temp score is not cleared', body: 'MUS_First_Light is a synthesized placeholder for editorial only. Commission or license the final cue before delivery.', author: 'Post Supervisor', date: '2026-12-19', pinned: true },
    { id: 'nt_4', category: 'Lighting', title: 'Ridge shot — contrast ratio', body: 'Sun disc is intentionally near clipping. Grade node 02 pulls highlights back by 8. Keep this protected in the final master.', author: 'DoP', date: '2026-12-18', pinned: false },
    { id: 'nt_5', category: 'Schedule', title: 'Pick-up shot 3C', body: 'Weather window looks clear Thursday 06:10. Call time 05:20 for camera build. Haze on standby; sun should be 4° above the ridge.', author: '1st AD', date: '2026-12-21', pinned: false },
  ];
  const cameraReports = [
    { id: 'cr_1', reel: 'A001–A002', date: '2026-12-16', location: 'Northern Ridge / Meridian Street', camera: 'Mylan Resolve Studio Cine 6K', operator: 'A. Rivera', lensSet: 'Atlas Orion 32 / 40mm', clips: 14, status: 'Approved', notes: 'Dawn ridge captured cleanly. Night exteriors required 1600 ISO and 1/48 shutter. Rain tower used for 1B.' },
    { id: 'cr_2', reel: 'A003–B001', date: '2026-12-17', location: 'Basalt Cove / Dune Flats', camera: 'Mylan Resolve Studio Cine 6K', operator: 'A. Rivera', lensSet: 'Atlas Orion 50 / 85mm', clips: 11, status: 'Approved', notes: 'Golden hour window was 38 minutes. Camera silhouette shot at T1.8, focus on matte box edge.' },
    { id: 'cr_3', reel: 'A004–A005', date: '2026-12-18', location: 'Route 9 / Pine Basin', camera: 'Mylan Resolve Studio Cine 6K + Drone', operator: 'J. Okafor', lensSet: 'Atlas Orion 24 / 40mm', clips: 16, status: 'Submitted', notes: 'Blue hour tail-light plate at 1000 ISO. Aerial forest selects in bin 03. Pick-up 3C still open.' },
  ];

  // Remove unused helper warnings (stillGrade used, COLORS partly used)
  void COLORS; void stillGrade;

  return {
    schemaVersion: 1, id: 'demo-first-light', name: 'First Light — Short Film', createdAt: '2026-12-18T08:30:00.000Z', updatedAt: new Date().toISOString(),
    settings: { width: 1920, height: 1080, fps: 24, colorScience: 'DaVinci YRGB', workingSpace: 'Rec.709 Gamma 2.4', timelineResolution: '1920 × 1080', previewQuality: 'Full', proxyEnabled: true, proxyResolution: 'Half', optimizedMedia: false, lutFolder: 'Resolve LUTs', audioSampleRate: 48000, audioBitDepth: 24 },
    bins: [
      { id: 'bin_picture', name: '01 · Picture', color: '#3b82b8', parentId: null },
      { id: 'bin_sound', name: '02 · Sound', color: '#3a9d7a', parentId: null },
      { id: 'bin_selects', name: '03 · Selects', color: '#c49b4a', parentId: null },
    ],
    media, tracks, clips, mixer, transcripts, captions, gradeStills, shotList, notes, cameraReports,
    markers: [
      { id: 'mk_1', time: 0, color: 'Green', name: 'Opening — First Light', note: 'Hero shot. Fade up from black over 14 frames.', source: 'user' },
      { id: 'mk_2', time: 126, color: 'Yellow', name: 'Riser starts', note: 'SFX peaks exactly on the cut at 00:00:06:12.', source: 'user' },
      { id: 'mk_3', time: 156, color: 'Cyan', name: 'Rain sequence', note: 'City chapter. Lower third on V3.', source: 'user' },
      { id: 'mk_4', time: 288, color: 'Blue', name: 'Tide / ocean', note: 'Breathing room after the city. Music continues.', source: 'user' },
      { id: 'mk_5', time: 420, color: 'Orange', name: 'The Operator', note: 'End title begins on V2 at frame 432.', source: 'user' },
      { id: 'mk_6', time: 528, color: 'Purple', name: 'Last Road Out', note: 'Final image. Fade to black.', source: 'user', duration: 132 },
      { id: 'mk_7', time: 660, color: 'White', name: 'End of timeline', note: 'Duration 27.5 s at 24 fps.', source: 'user' },
    ],
    aiHistory: [
      { id: 'ai_0', role: 'assistant', content: 'Welcome to Mylan Resolve Studio Intelligence. I can edit this timeline in plain language, search footage, build subtitles, detect scenes and organise bins.\n\nTry: “Add a marker at 12 seconds named Sound Design”, “Trim the selected clip by 6 frames”, “Add a title card at 8 seconds”, or ask for editing suggestions.', time: '09:00' },
    ],
  };
}
