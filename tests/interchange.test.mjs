// Unit tests for SRT / VTT / CMX3600 EDL / FCPXML generation (no server needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSRT, buildVTT, buildEDL, buildFCPXML, buildInterchange, framesToClock, _internals } from '../server/interchange.mjs';

const fps25 = {
  name: 'Unit <Test> & "Quotes"',
  settings: { width: 1920, height: 1080, fps: 25 },
  tracks: [
    { id: 'V1', name: 'V1', kind: 'video' }, { id: 'V2', name: 'V2', kind: 'video' },
    { id: 'A1', name: 'A1', kind: 'audio' }, { id: 'A2', name: 'A2', kind: 'audio' }, { id: 'A3', name: 'A3', kind: 'audio' },
  ],
  media: [
    { id: 'm1', name: 'Clip <1> & "Two"', fileName: 'clip_1.mov', kind: 'video', duration: 10, hasAudio: true },
    { id: 'm2', name: 'Score', fileName: 'score.wav', kind: 'audio', duration: 10, hasAudio: true },
  ],
  clips: [
    { id: 'c1', name: 'Clip <1> & "Two"', kind: 'video', mediaId: 'm1', trackId: 'V1', start: 25, duration: 50, sourceIn: 10, fadeIn: 5, transitionIn: { type: 'Cross Dissolve', duration: 12 } },
    { id: 'c2', name: 'Layer B', kind: 'video', mediaId: 'm1', trackId: 'V2', start: 25, duration: 25, sourceIn: 0 },
    { id: 'c3', name: 'Dialogue', kind: 'audio', mediaId: 'm2', trackId: 'A1', start: 25, duration: 50, sourceIn: 0 },
    { id: 'c4', name: 'Music', kind: 'audio', mediaId: 'm2', trackId: 'A2', start: 25, duration: 50, sourceIn: 0 },
    { id: 'c5', name: 'Lower third', kind: 'title', trackId: 'V3', start: 60, duration: 20, title: { text: 'Hello <world>' } },
  ],
  captions: [
    { id: 'cap1', start: 25, end: 50, text: 'Hello & <world>' },
    { id: 'cap2', start: 0, end: 10, text: 'Hidden cue', enabled: false },
    { id: 'cap3', start: 5, end: 5, text: 'Zero length' },
    { id: 'cap4', start: 60, end: 80, text: '  Second   cue \n line two  ' },
  ],
  markers: [{ time: 30, color: '#e2b64d', name: 'Look <here>', note: 'A & B' }],
};

test('timecode helpers: clock, SRT and VTT timestamps', () => {
  assert.equal(framesToClock(90061, 24), '01:02:32:13');
  assert.equal(framesToClock(0, 24), '00:00:00:00');
  assert.equal(framesToClock(25, 25), '00:00:01:00');
  assert.equal(_internals.framesToSrtTime(25, 25), '00:00:01,000');
  assert.equal(_internals.framesToSrtTime(30, 24), '00:00:01,250');
  assert.equal(_internals.framesToVttTime(30, 24), '00:00:01.250');
});

test('SRT: ordered cues, frame-accurate times, hidden and zero-length captions dropped, text preserved', () => {
  const srt = buildSRT(fps25);
  assert.match(srt, /^1\n00:00:01,000 --> 00:00:02,000\nHello & <world>\n/);
  assert.match(srt, /\n2\n00:00:02,400 --> 00:00:03,200\nSecond {3}cue\n line two\n/);
  assert.ok(!srt.includes('Hidden cue'));
  assert.ok(!srt.includes('Zero length'));
  assert.ok(!srt.includes('--> -->'));
  // Sequence numbers must be contiguous 1..n
  const nums = srt.trim().split('\n\n').map(block => block.split('\n')[0]);
  assert.deepEqual(nums, ['1', '2']);
});

test('VTT: header, dot-separated timestamps and same cues as SRT', () => {
  const vtt = buildVTT(fps25);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.match(vtt, /\n1\n00:00:01\.000 --> 00:00:02\.000\nHello & <world>\n/);
  assert.match(vtt, /\n2\n00:00:02\.400 --> 00:00:03\.200\n/);
  assert.ok(!/,000/.test(vtt.replace(/^[^\n]*\n/, '')));
  assert.ok(!vtt.includes('Hidden cue'));
});

test('EDL: CMX3600 header, ordered events, channels, comments, effects and markers', () => {
  const edl = buildEDL(fps25);
  const lines = edl.split('\n');
  assert.equal(lines[0], 'TITLE: Unit <Test> & "Quotes"');
  assert.equal(lines[1], 'FCM: NON-DROP FRAME');
  const eventLines = lines.filter(l => /^\d{3}  /.test(l));
  assert.equal(eventLines.length, 5);
  // Ordering: at frame 25 video tracks come before audio tracks.
  assert.match(eventLines[0], /^001  .* V\s+C\s+00:00:00:10 00:00:02:10 00:00:01:00 00:00:03:00$/);
  assert.match(eventLines[1], /^002  .* V\s+C\s+00:00:00:00 00:00:01:00 00:00:01:00 00:00:02:00$/);
  assert.match(eventLines[2], /^003  .* A\s+C\s+00:00:00:00 00:00:02:00 00:00:01:00 00:00:03:00$/);
  assert.match(eventLines[3], /^004  .* A2\s+C\s+00:00:00:00 00:00:02:00 00:00:01:00 00:00:03:00$/);
  assert.match(eventLines[4], /^005  BL\s+V\s+C\s+00:00:00:00 00:00:00:20 00:00:02:10 00:00:03:05$/);
  assert.ok(edl.includes('* FROM CLIP NAME: CLIP <1> & "TWO"'));
  assert.ok(edl.includes('* SOURCE FILE: clip_1.mov'));
  assert.ok(edl.includes('* EFFECT: Cross Dissolve (12 FRAMES)'));
  assert.ok(edl.includes('* MARKER 00:00:01:05 #E2B64D Look <here> — A & B'));
  assert.ok(!edl.includes('\n\n\n'));
});

test('FCPXML: well-formed skeleton, escaping, format, assets, spine clips, title and audio lanes', () => {
  const xml = buildFCPXML(fps25);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10">'));
  assert.ok(xml.trimEnd().endsWith('</fcpxml>'));
  assert.ok(xml.includes('<format id="r1" name="FFVideoFormat1080p25" frameDuration="1/25s" width="1920" height="1080"'));
  assert.ok(xml.includes('<project name="Unit &lt;Test&gt; &amp; &quot;Quotes&quot;">'));
  assert.ok(xml.includes('<asset id="r2" name="Clip &lt;1&gt; &amp; &quot;Two&quot;"'));
  assert.ok(xml.includes('src="file://media/clip_1.mov"'));
  assert.ok(xml.includes('<sequence format="r1" duration="80/25s" tcStart="0s" tcFormat="NDF"'));
  assert.ok(xml.includes('<asset-clip ref="r2" offset="25/25s" name="Clip &lt;1&gt; &amp; &quot;Two&quot;" start="10/25s" duration="50/25s" tcFormat="NDF"/>'));
  assert.ok(xml.includes('lane="1" offset="25/25s" name="Layer B"'));
  assert.ok(xml.includes('<title ref="r_title" lane="3" offset="60/25s" name="Lower third"'));
  assert.ok(xml.includes('Hello &lt;world&gt;'));
  assert.ok(xml.includes('lane="-1" offset="25/25s" name="Dialogue"'));
  assert.ok(xml.includes('lane="-1" offset="25/25s" name="Music"'));
  // No unescaped project/clip names may leak into the XML.
  assert.ok(!xml.includes('Clip <1> & "Two"'));
  // Balanced core tags.
  for (const tag of ['fcpxml', 'resources', 'library', 'event', 'project', 'sequence', 'spine']) {
    assert.equal((xml.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length, (xml.match(new RegExp(`</${tag}>`, 'g')) || []).length, `${tag} tags must balance`);
  }
});

test('empty timeline produces valid but empty outputs', () => {
  const empty = { name: 'Empty', settings: { width: 1280, height: 720, fps: 24 }, clips: [], captions: [], markers: [], media: [], tracks: [] };
  assert.equal(buildSRT(empty), '');
  assert.equal(buildVTT(empty), 'WEBVTT\n\n');
  const edl = buildEDL(empty);
  assert.match(edl, /^TITLE: Empty\nFCM: NON-DROP FRAME\n/);
  const xml = buildFCPXML(empty);
  assert.ok(xml.includes('<gap offset="0s" duration="1s" name="Empty Timeline"/>'));
  assert.ok(xml.includes('duration="0/24s"'));
});

test('buildInterchange: file names, MIME types and unknown-format error', () => {
  const srt = buildInterchange('srt', fps25);
  assert.equal(srt.fileName, 'Unit_Test_Quotes.srt');
  assert.equal(srt.mime, 'application/x-subrip');
  assert.equal(buildInterchange('vtt', fps25).mime, 'text/vtt');
  assert.equal(buildInterchange('edl', fps25).fileName, 'Unit_Test_Quotes.edl');
  assert.equal(buildInterchange('fcpxml', fps25).mime, 'application/xml');
  assert.throws(() => buildInterchange('aaf', fps25), (err) => err.status === 400 && /Unknown interchange format/.test(err.message));
});
