# Testing and verification report

All results below were produced by running commands in this workspace (Linux container, Node v24.22.1, 2 CPU cores, no external network, production build served on port 3000). Nothing in this file is projected or assumed; items that were not executed are listed under **Not verified** and in the README limitations.

Last full run: 2026-12-24.

---

## 1. How to run the automated suite

```bash
npm install        # once
npm test           # node --test tests/*.test.mjs   (~35 s, no network)
npm run typecheck  # tsc --noEmit
npm run build      # tsc --noEmit && vite build
```

- `tests/interchange.test.mjs` — unit tests for `server/interchange.mjs`: timecode helpers, SRT/VTT ordering and timestamps, hidden/zero-length cue filtering, CMX3600 EDL event order, channels, reels, comments, effects and markers, FCPXML escaping/balance/format/asset/spine/lane structure, empty-timeline outputs, MIME types and unknown-format error.
- `tests/projects.test.mjs` — unit tests for `server/projects.mjs` using a temporary project id (cleaned up): atomic write + timestamp, autosave backup of replaced version (with throttle), forced backup, backup contents, restore keeps replaced state, path-traversal rejection, missing backup errors, corrupt-JSON recovery from newest valid backup with `.corrupt-*` copy kept, deletion.
- `tests/api.test.mjs` — starts a real server process (`NODE_ENV=production`, private port derived from PID) and exercises the HTTP API end to end. It generates real fixtures with the bundled FFmpeg, uploads them, renders real files and runs `ffprobe` verification. Every project, backup folder, uploaded file, proxy, thumbnail and export it creates is deleted in `test.after`.
- `tests/luts.test.mjs` — real `.cube` LUT suite (5 tests): parser unit tests (valid 3D/1D cubes, BOM/CRLF/comments, 13 malformed inputs), HTTP import/list/fetch/delete and invalid uploads (wrong row count, non-numeric value, bad size, empty, binary NUL, non-`.cube` extension, missing file, duplicate-name suffix), real exports with 3D `lut3d` (swap R/B) and 1D `lut1d` (halve G, quarter B) checked via FFmpeg log, averaged frame pixels and ffprobe verification, missing-LUT failure for both a render job and a grade bake after deleting the file, and grade → 33³ `.cube` bake (header/rows, warm mid-grey shift, black/white points, neutral identity 17³, render round trip of the numeric grade vs. the baked LUT within ±16/255). All LUT files, exports, uploaded media and temp files it creates are removed in `test.after`.
- `tests/helpers.mjs` — FFmpeg/ffprobe paths, fixture generator, sleep helper.

### Last automated result

```
ℹ tests 34
ℹ pass 34
ℹ fail 0
ℹ duration_ms 31101
```

The 5 new `.cube` LUT tests were also run alone (`node --test tests/luts.test.mjs`): 5 pass, 0 fail, ~4.3 s (parser 0.37 s, import/list/validation API 0.07 s, 3D+1D LUT exports 1.62 s, delete/missing-LUT failure 0.28 s, grade bake + round-trip renders 1.39 s).

Per-test timings from that run (includes process start, FFmpeg work and polling):

| Test | Time |
| --- | --- |
| health / capabilities | 0.3 s |
| interchange endpoint (4 kinds + 2 errors) | 0.03 s |
| project lifecycle: autosave backup, manual backup, restore, traversal rejection | 0.03 s |
| media import: 9 real-format files probed, thumbnails/proxies served, proxy is H.264 | 4.4 s |
| offline status + relink | 0.3 s |
| EBU R128 loudness (4 s range and full demo timeline) | 0.53 s |
| export H.264 720p AAC (1.5 s) | 3.5 s |
| export H.265 720p AAC (1 s) | 3.5 s |
| export ProRes 422 HQ MOV + 24-bit PCM (1 s) | 4.6 s |
| export DNxHR HQX 1080p MOV + 24-bit PCM (0.5 s) | 3.5 s |
| export AV1 (libaom) 320×180 MP4 (0.5 s) | 0.71 s |
| export WAV 44.1 kHz 16-bit (2 s) | 0.36 s |
| export MP3 320 kb/s (2 s) | 0.36 s |
| burn-in subtitles on/off: pixel-diff check + verification (two 1 s renders) | 2.2 s |
| render log endpoint | 0.71 s |
| error handling: empty timeline, bad requests, missing-media job fails with no partial file | 4.3 s |
| interchange unit tests (7 tests) | < 0.1 s total |
| project store unit tests (6 tests) | < 0.1 s total |
| `.cube` LUT tests (parser, API, 3D/1D render, delete/missing, grade bake round trip) | ~4.3 s total |

What each export test asserts: job reaches `Completed`; `verification.ok === true`; `verification.problems` is empty; video codec family, width and height match; audio codec and sample rate match; duration is within tolerance; output file exists in `data/exports/`. ProRes and DNxHR additionally assert `yuv422p10le`; WAV asserts `pcm_s16le` at 44,100 Hz; audio-only outputs have no video stream.

Subtitle burn-in test: with all title clips removed, the same 1 s range (frames 72–95, inside caption cue 1) is rendered with `burnSubtitles: true` and `false`. The test checks that the burn-in command has more generated caption PNG inputs, decodes the middle frame of both exports to grayscale and requires changed pixels (diff bytes > 20, absolute sum > 100).

LUT tests: uploads use multipart `POST /api/luts` and exports post the project document to `/api/export` with a 320×180 H.264 Draft preset on a 0.5 s solid `#E63C28` PNG clip. Frame colours are decoded with FFmpeg and averaged. A 3D 3³ swap-R/B cube must turn the red source blue-dominant (`lut3d=file=…:interp=trilinear` in the render log); a 1D 2-row cube must halve green and quarter blue (`lut1d=file=…`). Deleting a referenced LUT must fail both `/api/luts/export-grade` (HTTP 400) and a render job (`Failed`, error names the missing LUT, no output file). The baked 33³ cube is parsed, checked for non-identity warm shift and dark/bright endpoints, uploaded again, and rendered against a clip with the original numeric grade; averaged pixels must match within ±16/255. A neutral grade bakes an exact identity cube.

Error-handling test: a demo copy whose V1 clips point to a non-existent media id produces a `Failed` job with an error message and no file in `data/exports/`; empty timelines return HTTP 400 for export and loudness; unknown job ids return 404 for job and log.

---

## 2. Test fixtures (real formats, generated locally)

External network is blocked in this container (requests to public sample-footage hosts return 403/404), so no camera-original footage could be downloaded. The suite instead encodes **real professional container/codec files with the bundled FFmpeg** and imports them through the real upload endpoint:

| File | How it is produced | What the test checks after import |
| --- | --- | --- |
| `camera_prores_720.mov` | `prores_ks -profile:v 3` (ProRes 422 HQ), `yuv422p10le`, 1280×720 25 fps 1 s, PCM 48 kHz stereo | kind video, codec PRORES, 1280×720, proxy ready, hasAudio, thumbnail 200, proxy 200, proxy probe = `h264` |
| `camera_dnxhr_1080.mov` | `dnxhd -profile:v dnxhr_hqx -b:v 180M`, 1920×1080 24 fps 0.5 s, 24-bit PCM | kind video, codec DNXHD, 1920×1080, proxy ready |
| `camera_hevc_720.mp4` | `libx265`, 1280×720 24 fps 1 s, AAC | kind video, codec HEVC, proxy ready |
| `camera_offline.mxf` | `mpeg2video`, `yuv422p`, MXF muxer, 1280×720 25 fps 1 s, PCM | kind video, codec MPEG2VIDEO, proxy ready |
| `audio_dialogue.wav` | `aevalsrc` multi-tone, `pcm_s24le`, 48 kHz stereo 1.5 s | kind audio, codec PCM_S24LE |
| `audio_music.aiff` | AIFF, `pcm_s16be`, 44.1 kHz 1.5 s | kind audio, codec PCM_S16BE |
| `still_plate.png` / `.tiff` / `.jpg` | 1280×720 stills | kind image, codec PNG / TIFF / MJPEG, 1280×720 |

Fixture generation itself takes about 3 s (measured as part of the 4.4 s media-import test incl. upload/probing/proxy). These files are synthetic test patterns and tones, not camera recordings; this limitation is stated in the README.

Manual real-format project (not part of `npm test`, performed once through the live studio/API, then deleted): 9 files (same formats, plus an extra JPEG), built into a 7.0 s timeline with 4 video clips on V1 (ProRes 422 HQ, DNxHR HQX, HEVC, MPEG-2 MXF), 2 image overlays on V2 (PNG PiP at 38 % with offset, TIFF scaled 120 %), audio on A1 (24-bit WAV dialogue with fades) and A2 (AIFF music with fades), audio embedded in all video clips, one graded clip (teal/orange look) and 2 burned-in caption cues. Results:

| Measurement | Result |
| --- | --- |
| Timeline loudness (EBU R128, whole timeline, 7.0 s) | −14.1 LUFS integrated, LRA 8.8 LU, true peak −6.4 dBFS, duration 7.00 s |
| 1080p H.264 + AAC, Standard quality, burn-in subtitles, 168 frames | Completed in **26.9 s**, 1.48 MB, ffprobe verify ok, `h264 1920×1080 24 fps`, `aac 48 kHz`, duration 7.000 s, problems `[]` |
| UHD 4K H.264 + AAC, Draft, 1 s range (24 frames) | Completed in **21.3 s**, 0.09 MB, ffprobe verify ok, `h264 3840×2160 24 fps`, `aac 48 kHz`, duration 1.000 s |

---

## 3. Additional manual API smoke run (demo project)

Run against the production server on port 3000 with the *First Light* demo project, short In/Out ranges (1–2 s) and default 24 fps. These are one-off measurements, not the automated suite.

| Case | Result | Time | Output |
| --- | --- | --- | --- |
| H.264 1280×720 Draft AAC, 36 frames (1.5 s) | Completed, verify ok | 2.8 s | 77,597 bytes |
| H.265 1280×720 Draft AAC, 24 frames | Completed, verify ok | 3.2 s | 55,796 bytes |
| ProRes 1280×720 MOV, 24-bit PCM, 24 frames | Completed, verify ok, `prores yuv422p10le` | 3.6 s | 8.67 MB |
| DNxHR HQX 1920×1080 MOV, 24-bit PCM, 24 frames | Completed, verify ok, `dnxhd yuv422p10le` | 5.2 s | 22.31 MB |
| AV1 640×360 Draft AAC, 24 frames | Completed, verify ok | 1.6 s | 24,759 bytes |
| VP9 1280×720 WebM Opus, 24 frames | Completed, verify ok | 2.8 s | 54,372 bytes |
| WAV 44,100 Hz 16-bit, 48 frames (2 s) | First run failed verification with a wrong expected codec label; fixed in `verifyOutput`; re-run Completed, verify ok, `pcm_s16le 44100 Hz` | 0.36 s (re-run) | — |
| MP3 320 kb/s, 48 frames | Completed, verify ok, duration 2.04 s | 0.4 s | 82,703 bytes |
| Loudness, demo range frames 0–96 (4 s) | First run returned −70 LUFS because resolved `stderr` was not captured; fixed in `analyzeLoudness`; re-run: −24.3 LUFS, LRA 0.7 LU, true peak −14.5 dBFS, 4.00 s | 0.13 s | — |
| Interchange endpoint | SRT 369 chars, VTT 377 chars, EDL 2,532 chars, FCPXML 5,072 chars for the demo project | < 0.1 s | — |

The two bugs found by these runs (WAV expected-codec label, loudness stderr capture) are fixed in `server/exporter.mjs` and covered by the automated tests.

---

## 4. User-interface verification (headless Chromium, 1600×1000)

Performed with Playwright against the production build on the preview URL, loading a temporary "QA Real Formats" project (described above) and the demo project. All screenshots were used for visual checks and then removed from the workspace. No page errors (`pageerror`) occurred on reload or during the interactions.

| Check | Observed result |
| --- | --- |
| App load / reload | Title "QA Real Formats — Resolve Studio"; all 9 workspace tabs render; 0 page errors |
| Deliver controls | Format list MP4/MOV/WebM/WAV/MP3; codec options for MP4 show H.264, H.265 and AV1; resolution options include 1920×1080, DCI 2K 2048×1080, UHD 4K 3840×2160, DCI 4K 4096×2160, 720p, vertical, square; fps includes 23.976; audio codec/bitrate/sample-rate selects; 11 preset buttons incl. "DNxHR HQX · 1080p", "H.264 · DCI 4K", "AV1 · MP4 1080p", "Audio Only · MP3 320" |
| Deliver UI render | Set 1280×720 Draft and clicked "Add to Render Queue" on the 7 s real-format project → toast "Render queued…", job Completed, Job Monitor showed "Output verified by ffprobe", 7.000 s, `h264 · High · 1280×720 · 24 fps · yuv420p`, `aac · 48000 Hz · 2 ch`, A/V delta 0.000 s, container `mov,mp4,m4a,3gp,3g2,mj2 · 472 KB` |
| Render Log link | `GET /api/export/jobs/<id>/log` → HTTP 200, `text/plain; charset=utf-8`, 6,310 chars, starts with "Job: … File: … Status: Completed …" |
| Color LUTs tab | Color → LUTs showed Import .cube, empty state, Export .cube and built-in looks; importing a 3D 2³ test cube (`ui_swap_rb.cube`, 115 bytes) via the file input added card `UI Swap RB · 3D 2³ · 1 KB` (swatch sampled through the LUT) and toast “Imported LUT “UI Swap RB” (3D 2³).”; GET `/api/luts` listed it with id `lut_65f7acc58db7` |
| Color LUT apply in preview | Clicking the card showed ACTIVE NODE `UI Swap RB`, viewer chip badge `UI SWAP RB`, node-graph badge `UI SWAP RB` and toast “UI Swap RB applied to A001_C003 · Ridge at First Light.” Program-canvas channel means (full frame, frame 40): with LUT R 61.17 / G 62.01 / B 62.07; after Remove LUT R 62.09 / G 62.01 / B 61.15; after re-applying R 61.17 / G 62.01 / B 62.07 — the R↔B swap is visible in the preview |
| Color export .cube (UI) | Export .cube triggered a browser download named `First_Light_Short_Film_A001_C003_Ridge_at_First_Light_Node_01_Teal_Orange_33.cube` (970,476 bytes; toast “3D 33³, 948 KB”). The retrieved file passed `parseCube`: TITLE, `LUT_3D_SIZE 33`, 35,937 rows, non-identity samples (mid-grey 0.4627 / 0.5137 / 0.5373) |
| Color delete + missing LUT (UI) | Deleting the referenced LUT removed the card and API entry, toast “Deleted “UI Swap RB”. 1 color node still reference it…”; chip, node graph and viewer overlay switched to `MISSING LUT` / `Missing LUT`, the warning named the LUT id, and its “Remove missing LUT” button cleared the link and warning |
| Interchange buttons | Clicking Subtitles · SRT, Subtitles · VTT, EDL · CMX3600 and FCPXML 1.10 fired browser downloads with suggested names `QA_Real_Formats.srt/.vtt/.edl/.fcpxml`; toasts confirmed exports. (The headless browser's download temp folder is outside the sandbox, so file contents were verified via the API instead.) |
| Project Manager history | Opened project switcher, clicked "Version history and backups" on the QA project → panel showed existing backup (0 clips · 0 media · 5.3 KB) and note; clicked "Back up now" → toast "Version backup saved.", new entry "8 clips · 9 media · 26.8 KB", list count 2; "Open" loaded the project (top bar "QA Real Formats · 2 projects") |
| Fairlight loudness | Fairlight → Bus → "Measure timeline mix" → grid showed Integrated −14.1 LUFS, Loudness range 8.8 LU, True peak −6.4 dBFS, Mix duration 7.00 s; target −14; "Normalize master to target" → toast "Master fader set to 0.1 dB (+0.1 dB against -14.1 LUFS). Measure again to confirm."; saved project master fader = 0.1 |
| Offline media | Renamed the project's MXF in `data/media` to `.offlinebak`, reloaded → Media workspace showed alert bar "1 media file is offline — The source file is missing from data/media. Relink it to restore playback and export." with "Relink camera offline" button, 1 OFFline badge and 1 card with `.offline` class |
| Relink | Clicked Relink, chose the replacement MXF in the file chooser → server re-imported it (`upload_…mxf`, new proxy and thumbnail generated), offline bar disappeared, badges 0, toast "Relinked “camera_offline.mxf”. The media is online again.", persisted project media keeps id `med_my1ftozh_v4pjh` with new file/URL/proxy/thumb, and timeline clip `qa_c4` stays linked to that id |

Earlier-phase UI checks still apply to unchanged features (trim dragging in Edit and Cut, Color look application, Fusion node insert/undo, Fairlight mute, AI Studio local tools, save/reopen, H.264 export frame inspection, still-image import, MCP bridge, modals). They were not all re-run in this pass; the app was reloaded and all workspaces were re-opened during this pass without page errors.

---

## 5. Master-prompt test checklist

| # | Required test | Status and evidence |
| --- | --- | --- |
| 1 | Import real video and audio files | Done with locally FFmpeg-encoded professional formats (ProRes, DNxHR, HEVC, MXF, WAV, AIFF, stills) through the real API; **not** camera-original files (network blocked) |
| 2 | Generate thumbnails and waveforms | Thumbnails verified (HTTP 200, image content type) and proxies probed as H.264 in the automated test; audio waveforms are drawn by the existing UI (not newly automated this pass) |
| 3 | Create and save a project | Automated API lifecycle test + earlier UI save test |
| 4 | Close and reopen the project | Earlier UI reload test; in this pass project open from Project Manager and persisted media/clip state verified |
| 5 | Edit multiple video tracks | Timeline supports V1–V3; the real-format project used V1 (4 sources) + V2 overlays (2 images) and exported correctly; interactive multi-track editing was verified in earlier phases |
| 6 | Edit multiple audio tracks | Real-format project used A1 dialogue, A2 music and embedded clip audio; mixed and exported with verified AAC/PCM |
| 7 | Ripple, roll, slip and slide edits | Implemented; trim-drag was verified earlier. Ripple/roll/slip/slide were not individually re-automated this pass |
| 8 | Apply transitions | Alpha-fade transitions exist (not a two-clip transition engine); not re-automated this pass |
| 9 | Apply color grading | Grade node with built-in look applied to the ProRes clip in the real-format project and rendered; Color UI look application verified earlier |
| 10 | Create and render Fusion compositions | Fusion graphs are evaluated by the exporter (existing); the QA real-format project used caption/title overlays, not a Fusion composition. Fusion rendering was verified in earlier phases and is unchanged |
| 11 | Apply audio effects | Mixer EQ, compressor, limiter, gain and fades are included in the FFmpeg mix (visible in render logs); loudness measurement and master normalisation verified this pass |
| 12 | Generate subtitles | SRT and VTT generation verified by unit tests and API; burn-in verified by pixel diff |
| 13 | Undo and redo | Verified earlier (trim undo, look undo, Fusion add undo); not re-run this pass |
| 14 | Proxy workflows | Automatic proxy generation on import verified for ProRes, DNxHR, HEVC and MXF; proxies served and probed as H.264. Manual proxy management does not exist |
| 15 | Export 1080p H.264 | Verified: real-format 7 s project at 1920×1080 with burn-in (26.9 s) and demo tests; ffprobe verified |
| 16 | Export 4K where supported | UHD 4K (3840×2160) H.264 1 s export verified (21.3 s). DCI 4K (4096×2160) option exists but was not exported in testing |
| 17 | Verify exported A/V synchronisation | `verifyOutput` checks A/V duration delta; tested outputs reported delta 0.000 s and no problems |
| 18 | Verify frame rate and duration | `verifyOutput` asserts fps (within ±0.05), width/height, expected duration (tolerance max(0.25 s, 3/fps)) on every export; all tests passed |
| 19 | Test long timelines | Full demo timeline is 27.5 s (earlier exported via UI); real-format project 7 s. No multi-minute/hour-long timeline test was run — CPU export time grows roughly linearly |
| 20 | Missing media and recovery | Offline detection + relink verified in API and UI; export with missing media fails cleanly without partial file; corrupt project JSON recovers from newest valid backup |

---

## 6. Desktop packaging (Electron shell) and release v1.0.0

- **Local (Linux container)**: `npm run build` passes and `npm test` reports 34 tests, 34 pass, 0 fail. `npx electron-builder --linux --dir --publish never` packages `release/linux-unpacked` with the app as plain files under `resources/app` (`"asar": false`). The packaged server was started with Node 24 from `release/linux-unpacked/resources/app/server/index.mjs` with `RESOLVE_STUDIO_DATA_DIR=/tmp/rs-pkg-data`, `HOST=127.0.0.1`, port 3124: `/api/health` returned 200, the demo project seeded (11 clips, 9 media, 9 media files in the temp data dir) and FFmpeg resolved to `release/linux-unpacked/resources/app/node_modules/ffmpeg-static/ffmpeg`. The Electron window itself could not start in this container (no GTK/glib/Xvfb libraries, no root access), so the GUI smoke test runs in GitHub Actions.
- **Data folder override (source tree)**: `RESOLVE_STUDIO_DATA_DIR=/tmp/rs-data-override node server/index.mjs` on port 3123 returned `dataDir` = the temp folder, 11 clips / 9 media and wrote all files there; the repository `data/` folder was not touched.
- **GitHub Actions run 51579546132** (workflow "Release installers", tag `v1.0.0`, commit `06b8c95`, 2026-12-24) — all 4 jobs **success**:
  - **Smoke test web app and packaged Linux app** (ubuntu-24.04): headless Electron smoke on the source tree passed (window title "First Light — Short Film — Resolve Studio", 9 `.wn-page` workspaces, brand text, `/api/health` ok with `capabilities.luts`), and the packaged Linux app smoke passed after switching to `"asar": false`. The first attempt (`bf4a4c6`) failed the packaged smoke with `spawn ENOTDIR` because `child_process.fork` cannot run `server/index.mjs` from inside `app.asar`; fixed in `06b8c95`.
  - **Prepare GitHub release**: created release `v1.0.0` from `RELEASE_NOTES.md`.
  - **Windows installer (.exe)** (windows-latest): built and uploaded `Resolve-Studio-1.0.0-win-x64.exe` (251,525,045 bytes, sha256 `257917d3…ce71c`).
  - **macOS disk images (.dmg)** (macos-latest): built and uploaded `Resolve-Studio-1.0.0-mac-arm64.dmg` (240,324,564 bytes) and `Resolve-Studio-1.0.0-mac-x64.dmg` (244,467,082 bytes).
- **Not verified here**: installing and opening the `.exe` on a real Windows PC, mounting the `.dmg` and opening the app on Apple Silicon or Intel macOS, SmartScreen/ Gatekeeper prompts and drag-to-Applications behaviour. Both installers are unsigned and not notarised.

---

## 7. Not verified / not tested

- **Camera-original footage** (Sony/Canon/ARRI/Blackmagic files, BRAW, R3D, EXR, 10-bit HEVC/ProRes camera files): no network and no sample camera files available; not tested.
- **Native macOS / Apple Silicon / Metal / VideoToolbox**: not built, not run. See `docs/MACOS_NATIVE.md`.
- **Desktop apps on Windows/macOS**: the `.exe` and `.dmg` installers were built by GitHub Actions, not installed or opened by hand (see section 6). The Electron UI smoke test ran on Linux (source + packaged) only.
- **Android APK, iOS IPA, public hosted website**: not built or deployed; no such assets exist.
- **Hardware encoders** (NVENC, Quick Sync, VideoToolbox): not present in the bundled FFmpeg build; software encoding only.
- **DCI 4K export, H.265 4K export, DNxHR HQ/SQ profiles, 23.976 fps export, 4:2:2 H.264/H.265, HDR output**: options exist (or are documented as absent), but only the combinations listed above were executed.
- **VP9/AV1 at 1080p or 4K**: only AV1 320×180 / 640×360 and VP9 720p were measured; larger frames will be much slower on 2 CPU cores.
- **External AI provider chat and Whisper transcription**: no API key in this environment; not tested. Local AI tools were verified in earlier phases and untouched.
- **Invalid `.cube` through the browser file picker**: invalid uploads were rejected in API tests only (the picker is the browser-native file dialog); a 1D LUT card/apply was covered through API and export tests, not clicked in the browser.
- **Real mouse drag gestures** for Fusion wiring, Color wheel drag, Fairlight fader drag, media drag-and-drop: not individually automated. Actions were exercised through buttons/commands and the store.
- **Real-time playback smoothness** and 4K playback performance: not measured (headless Chromium in a container).
- **Undo/redo, transitions, Fusion preview, interactive multi-track edits**: verified in earlier phases, not re-run in this pass after the Phase 2 changes (the Phase 2 changes did not touch the timeline engine, Fusion evaluator or preview playback code).

---

## 8. State after testing

Temporary projects ("QA Real Formats", "API Lifecycle Test"), their backups, imported test media/proxies/thumbnails, test exports, test fixtures and the UI test LUT were deleted; `data/luts/index.json` is empty and no `.cube` files remain. The demo project was reseeded after the browser LUT check (which modified `c_ridge`'s active node) and is back to its pristine state (11 clips, 9 media, 5 captions, 7 markers, `c_ridge` node 1 with the baked `film-teal-orange` look, Fusion graph on `c_ridge` only) and the studio is served from the fresh production build on port 3000.
