// Shared helpers for tests: real FFmpeg binaries, fixture generation and small async utilities.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const ffmpegPath = require('ffmpeg-static');
export const ffprobePath = require('ffprobe-static').path;

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function ffmpeg(args, cwd) {
  const r = spawnSync(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { cwd, encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${(r.stderr || '').slice(0, 500)}`);
}

/**
 * Generates real professional-format files with FFmpeg (no network needed):
 * ProRes 422 HQ MOV, DNxHR HQX MOV, HEVC MP4, MPEG-2 MXF, 24-bit WAV, AIFF, TIFF, PNG and JPEG.
 * These are synthetically encoded real containers/codecs, not camera-original footage.
 */
export function generateFixtures(dir) {
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=1',
    '-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', 'camera_prores_720.mov'], dir);
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=24:duration=0.5', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=0.5',
    '-c:v', 'dnxhd', '-profile:v', 'dnxhr_hqx', '-pix_fmt', 'yuv422p10le', '-b:v', '180M', '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', 'camera_dnxhr_1080.mov'], dir);
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '30', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', 'camera_hevc_720.mp4'], dir);
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=550:sample_rate=48000:duration=1',
    '-c:v', 'mpeg2video', '-pix_fmt', 'yuv422p', '-b:v', '15M', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-f', 'mxf', 'camera_offline.mxf'], dir);
  ffmpeg(['-f', 'lavfi', '-i', 'aevalsrc=0.22*sin(2*PI*180*t)+0.1*sin(2*PI*540*t):s=48000:d=1.5:c=stereo', '-c:a', 'pcm_s24le', 'audio_dialogue.wav'], dir);
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=262:sample_rate=44100:duration=1.5', '-ac', '2', '-c:a', 'pcm_s16be', 'audio_music.aiff'], dir);
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=1:duration=1', '-frames:v', '1', 'still_plate.png'], dir);
  ffmpeg(['-i', 'still_plate.png', 'still_plate.tiff'], dir);
  ffmpeg(['-i', 'still_plate.png', '-q:v', '2', 'still_plate.jpg'], dir);
  return ['camera_prores_720.mov', 'camera_dnxhr_1080.mov', 'camera_hevc_720.mp4', 'camera_offline.mxf', 'audio_dialogue.wav', 'audio_music.aiff', 'still_plate.png', 'still_plate.tiff', 'still_plate.jpg'];
}
