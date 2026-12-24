# Architecture

Mylan Resolve Studio (v1.0.5) is a local web application with three layers:

```
┌──────────────────────────── Browser ────────────────────────────┐
│ React 19 + TypeScript + Zustand                                 │
│   workspaces/  Media Cut Edit Fusion Color Fairlight Deliver    │
│                AI Studio Cinematography                         │
│   components/  TopBar, Viewer, Timeline, MediaPool, Inspector,  │
│                Modals, UI primitives                            │
│   lib/         playback, grade, luts, fusion, edit,              │
│                editorCommands, aiLocal, sceneDetect,             │
│                automation, api, time ...                         │
└───────────────┬─────────────────────────────────┬───────────────┘
                │ JSON / multipart HTTP          │ poll + result
                ▼                                 ▼
┌──────────────────── Node / Express server ─────────────────────┐
│ server/index.mjs  routes, static dist or Vite middleware       │
│   projects.mjs   store, atomic writes, backups, crash recovery │
│   media.mjs      uploads, ffprobe, thumbs, proxies, offline    │
│   exporter.mjs   render queue, FFmpeg graphs, verification,   │
│                  loudness analysis, render logs, grade→.cube   │
│   luts.mjs       .cube parser/validator + data/luts library    │
│   interchange.mjs SRT / WebVTT / CMX3600 EDL / FCPXML 1.10     │
│   ai.mjs         OpenAI-compatible chat + transcription proxy  │
│   automation.mjs command queue + token auth                    │
│   settings.mjs   data/settings.json                            │
│   paths.mjs      data dir override + asar unpack paths         │
└───────────────┬────────────────────────────────────────────────┘
                │ stdio JSON-RPC 2.0
                ▼
   automation/mcp-server.mjs  (MCP bridge for external assistants)
```

## 1. Project document

A project is one JSON file in `data/projects/`. Every workspace reads and writes the same document, so a grade set in Color, a node graph in Fusion, a caption in AI Studio and a render in Deliver all see identical state.

Top-level fields (schema version 1):

| Field | Content |
| --- | --- |
| `id`, `name`, `createdAt`, `updatedAt`, `schemaVersion` | Identity and timestamps. |
| `settings` | `width`, `height`, `fps`, `colorScience`, `workingSpace`, `previewQuality` (Full/Half/Quarter), `proxyEnabled`, `proxyResolution`, `audioSampleRate`, `audioBitDepth`. |
| `bins`, `media` | Bins; media items with file info (`url`, `thumbUrl`, `kind`, `duration`, codec/audio fields) plus camera metadata (`camera`, `lens`, `iso`, `shutter`, `aperture`, `whiteBalance`, `scene`, `take`, `reel`), tags and favourite flag. |
| `tracks` | Ordered timeline tracks: V3–V1 (Titles & Graphics, Titles / B-Roll, Picture) and A1–A4 (Dialogue, Music, SFX, Ambience). |
| `clips` | Timeline clips. **All timing is integer frames at the project fps** (`start`, `duration`, `sourceIn`). Each clip carries `trackId`, `kind` (`video`, `audio`, `title`), visual fields (`opacity`, `fadeIn`, `fadeOut`, `speed`, `transform`), audio fields (`volume`, `includeAudio`), `transitionIn` and `gradeNodes`. |
| `gradeNodes` | Per-clip node stack (`name`, `enabled`, `grade`). A grade holds temperature, tint, exposure, contrast, highlights, shadows, whites, blacks, saturation, vibrance, hue, lift/gamma/gain wheels, `lut` reference and an (unexported) window record. `lut` is `'none'`, a built-in look id (already baked into the numeric parameters), or `'user:<id>'` for an imported `.cube` file in `data/luts`; the last non-none link on enabled nodes wins. `activeGradeNodeId` selects the node shown in Color. |
| `fusion` | Per-clip node graph for Fusion: `nodes` (type, name, position, enable flag, params) and `edges` (`from`, `to`, `toPort`). |
| `mixer` | Per-track `strips` (`faderDb`, `pan`, `muted`, `solo`, `eqEnabled`, `eqBands`, `compEnabled`, threshold/ratio/attack/release/makeup) and `master` (`faderDb`, `muted`, `limiter`). |
| `markers` | Timeline markers (`time` in frames, colour, name, note, source `user`/`scene`). |
| `transcripts`, `captions` | Source transcripts (timed segments) and timeline caption cues (`start`, `end` in frames, `text`, `enabled`). |
| `shotList`, `notes`, `cameraReports` | Cinematography workspace data. |
| `aiHistory` | Assistant conversation shown in AI Studio. |

Title clips store their styling in `clip.title` (`text`, `subtext`, `styleId`, `size`, `x`, `y`, `align`, `color`, `accent`).

Session UI state (current workspace, playhead, selection, zoom, panel sizes, export form, undo/redo stacks) lives in the Zustand store (`src/store.ts`), not in the project file. Undo/redo is label-based: mutating actions pass a history key so slider drags and node drags coalesce into one undo step.

## 2. Preview pipeline (browser)

- **Media / playback** (`src/lib/playback.ts`): loads `data/media/*` into HTML media elements, keeps a wall-clock driven playhead mapped to frames, and mixes audio via Web Audio (gain per strip, mute/solo, master gain). Video proxies from `data/proxies/` are used when available and enabled.
- **Program renderer** (`drawProgramFrame` in `playback.ts`): draws each frame with Canvas 2D: for every visible track from bottom to top it draws video clips with cover-fit geometry and clip transform, applies the active grade node's colour transform (temperature/tint matrix, lift/gamma/gain, exposure, contrast, saturation, highlights/shadows, plus baked look parameters), then, when the combined grade links an imported LUT (`user:<id>`), reads the layer canvas pixels back, samples the cached `Float32Array` table per pixel (trilinear for 3D cubes with red-fastest lattice indexing, linear for 1D `lut1d`-layout rows, domain-mapped and output-clamped) and writes them back before the power-window mask; then Fusion layers and text layers (`src/lib/fusion.ts` evaluates the node graph into a draw plan: ordered layers, filter chain, transforms). The LUT table arrives as base64 float32 from `GET /api/luts/:id` and is cached in `src/lib/luts.ts` by `refreshLuts()` on project load. Titles and lower thirds are drawn as vector text on the canvas. Captions, transitions (fade/dip/slide/wipe approximation) and fades are applied at the same stage. Color's scopes read pixels from this same program canvas, so they always reflect what the viewer shows.
- **Viewers** (`src/components/Viewer.tsx`): the program canvas is registered globally so transport controls, scopes and the exporter's still-frame endpoint use the same drawing code. The Source Viewer replays pool media with its own transport and In/Out marks.

## 3. Export pipeline (server)

`server/exporter.mjs` never screenshots the browser. It builds one FFmpeg invocation per job from the project document:

1. **Video base**: black canvas at the requested output size/rate for the project duration (or the In/Out range). Frame rate conversion duplicates/drops frames from the project fps; the timeline length is preserved.
2. **Clip layers**: each video clip is an FFmpeg input trimmed by `sourceIn`/range, speed-adjusted (`setpts`, `atempo` for audio), scaled to cover and cropped, then passed through colour filters generated from the active grade node (exposure/contrast/saturation/temperature/hue, lift/gamma/gain, highlights/shadows, whites/blacks, curve approximation), followed by `lut3d=file=<abs cube>:interp=trilinear` or `lut1d=file=<abs cube>` when the grade links an imported LUT (path-option escaped), and any Fusion filter parameters (Blur via `gblur`/box, glow as a bloom approximation, colour corrector). Fade in/out use alpha fades. Each clip is overlaid at its time window.
3. **Titles and lower thirds**: title clips are rasterised to transparent PNGs with `sharp` (SVG text using the bundled Inter font files) and overlaid for their duration, with fades and transforms.
4. **Fusion layers**: the graph is evaluated with the same logic as `src/lib/fusion.ts` (`evalFusionComp` mirror in the exporter). `source` layers become extra graded media passes; `text` layers become PNG overlays; `solid` layers become colour sources; Merge/Transform/Blur/Glow properties are carried into the FFmpeg filter chain.
5. **Transitions**: transitions are stored on the clip (`transitionIn` / `transitionOut` with type and duration) and rendered by `clipAlpha` as alpha ramps on the clip's own frames, in both preview and export. The type name is recorded and shown in the UI and timeline, but every type currently uses this same fade model; there is no two-clip overlapping transition engine.
6. **Subtitles**: when `burnSubtitles` is on, every enabled caption in range becomes a rounded text PNG with the accent bar and is overlaid during its cue window.
7. **Audio mix**: every audible audio clip (and video clips with `includeAudio`) is trimmed/offset, speed-adjusted, given clip volume, strip fader, 4-band EQ (`bass`/`equalizer`/`treble`), compressor (`acompressor`), pan, fades, delayed to its timeline position, mixed with `amix normalize=0`, limited (`alimiter`) and passed through master gain. Muted/solo logic follows the mixer strips.
8. **Encoding**: H.264 (`libx264`, CRF by quality or bitrate), H.265 (`libx265`), ProRes (`prores_ks`, MOV), DNxHR (`dnxhd` with `dnxhr_hqx`/`dnxhr_hq`/`dnxhr_sq`, 10-bit 4:2:2 for HQX, MOV), AV1 (`libaom-av1`, CRF by quality or bitrate, MP4), VP9 (`libvpx-vp9`, WebM + Opus), audio-only WAV (`pcm_s16le` or `pcm_s24le` at 44.1/48 kHz) or MP3 (`libmp3lame`). H.264/H.265/AV1 use AAC at 44.1/48 kHz stereo; MOV uses PCM 16/24-bit; WebM uses Opus. Resolution is free (720p, 1080p, DCI 2K, UHD 4K, DCI 4K, vertical, square, or custom); frame rate may differ from the project (frames are duplicated/dropped by the `fps` filter). Encoding is software only.
9. **Jobs**: jobs run sequentially in-process, report progress (`frame`/time), support cancellation (`DELETE /api/export/jobs/:id`) and write to `data/exports/<name>_<suffix>.<ext>`. Each job records `command` (the FFmpeg arguments), `log` (stderr tail) and `verification`. Completed jobs expose a download URL. `data/tmp/render_*` folders are scratch space and are removed after the job.
10. **Output verification**: after FFmpeg exits successfully, `verifyOutput` probes the file with `ffprobe-static` and `probeOutput`. It checks: file exists and has a format; video stream codec family, width, height and fps (tolerance 0.05) against the plan; audio stream codec family and sample rate; container duration against the expected duration (tolerance `max(0.25 s, 3/fps)`); and, when both streams exist, the A/V duration delta (must be ≤ 0.35 s). It fills `verification = { ok, checkedAt, problems, expected, format, durationSec, size, video, audio, avDeltaSec }`. If any check fails the job is marked `Failed` with a message listing the problems and the output file is deleted, so a bad render is never offered for download.
11. **Render log**: `jobLogText` returns a plain-text report (job header, preset, timestamps, command line, FFmpeg stderr, verification JSON) served by `GET /api/export/jobs/:id/log` with `text/plain` content type. The Deliver Job Monitor shows the command, verification panel and this log.
12. **Loudness analysis**: `analyzeLoudness(project, range)` reuses `renderAudioMixToWav` (the same audio mix graph as exports, forced to WAV PCM) and runs FFmpeg `ebur128=peak=true` over it, parsing the summary block for integrated LUFS, loudness range and true peak. The temporary directory is deleted in `finally`. The Fairlight Bus panel uses it for "Measure timeline mix" and normalises by setting the master fader offset.

Preview and export share the project document, grade math and Fusion evaluation, but not the graphics library: Canvas 2D in the browser vs. FFmpeg filters and `sharp`-rasterised PNGs on the server. Output is therefore close to, not bit-identical with, the viewer (see README limitations).

## 4. Media service

- `POST /api/media/upload` accepts up to 20 files of up to 4 GB. Files are stored in `data/media/`, probed with `ffprobe-static`, thumbnailed, and proxies are generated (720p H.264) when the source is above 1080p, not H.264, or a `.mov`. The demo stills are generated procedural artwork; anything the user imports is left untouched.
- `POST /api/media/status` `{ fileNames: string[] }` → `{ missing: string[], checked }` using `missingMediaFiles`, which checks `data/media/<fileName>` on disk. The store calls it after every project load (`checkOfflineMedia`), stores `offlineMediaIds` in UI state and shows badges/banner in Media.
- `POST /api/media/relink` (multipart field `file`) passes the replacement file through the same `importUploadedFile` pipeline (probe, thumbnail, proxy) and returns the new media item. `relinkMediaFile(mediaId, file)` in the store merges the new file fields into the existing media record while keeping its `id`, `folderId`, tags and camera metadata, so timeline clips remain linked, then saves the project and re-checks offline state.
- `GET /api/health` reports tool availability: FFmpeg/ffprobe paths and presence, encoders (libx264, libx265, prores_ks, dnxhd, libaom-av1, libvpx-vp9, aac, pcm, libmp3lame, libopus), filters (including `ebur128`) and version, mapped by `systemInfo().capabilities` to `{ h264, h265, prores, dnxhr, av1, vp9, aac, opus, wav, mp3, proxies, webPreview, ebur128, backups, interchange }`.
- The project/document CRUD lives under `/api/projects` (`GET`, `POST`, `GET/:id`, `PUT/:id`, `DELETE/:id`, `POST/:id/duplicate`, `GET/:id/backups`, `POST/:id/backups`, `POST/:id/backups/restore`). The demo project cannot be deleted.
- `POST /api/interchange` `{ kind, project }` returns `{ fileName, mime, content }` from `server/interchange.mjs` (see section 8).
- `POST /api/analysis/loudness` `{ project, range? }` returns `{ loudness }` (see section 3, step 12). Empty timelines return 400.

## 5. AI layer

- **Local intents** (`src/lib/aiLocal.ts` + `editorCommands.ts`): deterministic parsing of commands for markers, trims, cuts, titles, captions, workspace switches, project ops, render requests and more. It runs fully in the browser with no network, and produces real store mutations through the same command executor the automation console uses.
- **Search / suggestions / organise** run locally over the project document (titles including audio gaps and music/picture length mismatch, pacing stats, bin and tag suggestions).
- **Scene detection** (`src/lib/sceneDetect.ts`) seeks a video element through sampled frames, measures frame differences on a small canvas, and adds scene markers when the difference exceeds the threshold.
- **Captions**: `generateCaptions` builds cues from transcripts (bundled demo transcripts or provider transcripts). Manual cues can be added at the playhead and edited in the Captions tab.
- **Provider proxy** (`server/ai.mjs`): `POST /api/ai/chat`, `/api/ai/transcribe`, `/api/ai/test`. The provider, base URL, model and key live in `data/settings.json` only; the public settings endpoint returns whether a key is saved, never the key. Chat supports OpenAI, Anthropic, Google Gemini, Ollama and custom OpenAI-compatible endpoints; transcription supports OpenAI-compatible `/audio/transcriptions` with an MP3 extracted by FFmpeg.

## 6. Automation and MCP

- `server/automation.mjs` keeps a FIFO queue. `POST /api/automation/execute` (Bearer token from `data/settings.json`) enqueues `{type, params}` and holds the HTTP request until the studio tab returns a result or the wait times out. The browser calls `GET /api/automation/poll` every second, runs commands through `src/lib/automation.ts` against the live store (applying edits, switching workspaces, even rendering), then `POST /api/automation/result`.
- 21 command types are catalogued in `COMMAND_CATALOG` and surfaced in AI Studio ▸ Automation and in the MCP tool schema.
- `automation/mcp-server.mjs` implements MCP over stdio (`initialize`, `tools/list`, `tools/call`, ping) with four tools: `resolve_studio_get_state`, `resolve_studio_command`, `resolve_studio_batch`, `resolve_studio_render`. It waits for all in-flight tool calls to finish after stdin closes, so single-shot piped requests and long-lived clients both work.

## 7. FilmCraft reference

FilmCraft (github.com/storytold/filmcraft) is a native Rust codebase targeting macOS and Apple Silicon. This project was built in a Linux container without Rust or macOS tooling, so FilmCraft was used as a product and architecture reference only: one shared project document, workspace-specific layouts, dual viewers, grading scopes, a timeline-first editing model and a 2D/3D compositing concept, aimed at Apple Silicon/Metal performance in its native form. No FilmCraft code, binary or trademark asset is included. The implementation here is a browser/Node application with FFmpeg and `sharp` doing the media work. A native Metal port would be the next step for hardware-accelerated 4K finishing; this build does not claim it.

## 8. Phase 2: project safety, offline media, interchange and loudness

### 8.1 Backups, version history and crash recovery (`server/projects.mjs`)

- `DATA_DIR/backups/<project-id>/v_<ISO timestamp with : and . replaced by ->.json` stores copies of previously saved project files. `writeProject` writes to `<file>.tmp` and renames it over the target (atomic on the same filesystem), backing up the replaced file first via `backupProject(id)`. Non-forced backups are skipped when the newest backup is younger than 45 s (autosave throttle); `pruneBackups` keeps the newest 15.
- `GET /api/projects/:id/backups` → `{ backups: [{ file, savedAt, size, name, clipCount, mediaCount }] }`, newest first.
- `POST /api/projects/:id/backups` forces a backup of the current file.
- `POST /api/projects/:id/backups/restore` `{ file }` validates that the bare file name matches `^[a-zA-Z0-9_\-.]+\.json$` and contains no path components, loads it, forces a backup of the state being replaced, then writes the restored document. Returns `{ ok, project }`. Missing backups → 404, invalid names → 400.
- `readProject` catches JSON parse errors: it scans backups newest-first, parses the first valid one, copies the corrupt project file to `<file>.corrupt-<epoch ms>` for diagnosis, rewrites the project with `writeProject` and returns it. With no valid backup it throws a descriptive error.
- The client store persists via `PUT /api/projects/:id` on a debounce and calls `checkOfflineMedia` after `loadProject`. The Project Manager modal (`ProjectsModal` in `src/components/Modals.tsx`) exposes the History panel with "Back up now" and "Restore".

### 8.2 Interchange (`server/interchange.mjs`)

Pure functions over the shared project document; no server state.

- **SRT / WebVTT**: enabled captions with non-empty text and `end > start`, sorted by start then end; frame positions converted to `HH:MM:SS,mmm` (SRT) or `HH:MM:SS.mmm` (VTT) using the project fps; text normalised for CRLF and trailing whitespace; contiguous cue numbering.
- **CMX3600 EDL**: `TITLE`, `FCM: NON-DROP FRAME`, one event per timeline clip sorted by record-in, then video before audio, then track order. Video events use channel `V` with a reel derived from `media.reel` or the file name (8 alphanumerics); audio events use `A`/`A2`; title clips use reel `BL` with source-in 0. Comments per event: `FROM CLIP NAME`, `TRACK`, `SOURCE FILE`, and `EFFECT` for video clips with a fade/transition. Markers become `* MARKER` comment lines. Frame-based `HH:MM:SS:FF` timecodes.
- **FCPXML 1.10 (basic)**: `<resources>` with a format (`FFVideoFormat<height>p<fps>`, frameDuration `1/fps` s), one `<asset>` per media item with a `media-rep` pointing at `file://media/<encoded fileName>`, and a Basic Title effect. `<spine>` lists video `asset-clip`s (lane 1 for V2, lane 2 for V3), `<title>` elements for title clips with text-style definitions, and audio `asset-clip`s on lane −1. All names and text are XML-escaped. An empty timeline gets a `<gap name="Empty Timeline">`.
- `buildInterchange(kind, project)` returns `{ fileName: "<sanitised project name>.<ext>", mime, content }`; unknown kinds throw a 400 error. Deliver's "Subtitles & Interchange" buttons call `POST /api/interchange` and download the returned text as a Blob. This is a basic FCPXML export for interchange/testing, not a full round-trip FCPXML/AAF implementation.

### 8.3 Loudness (`server/exporter.mjs`)

- `renderAudioMixToWav(project, range)` builds the export plan with `{ format: 'wav', codec: 'pcm', exportVideo: false, exportAudio: true, audioCodec: 'pcm', audioSampleRate: 48000, pcmBitDepth: 24 }`, runs FFmpeg into a temp folder under `data/tmp` and returns the WAV path; the caller removes the folder.
- `analyzeLoudness(project, range)` runs `ffmpeg -hide_banner -nostats -i mix.wav -filter_complex ebur128=peak=true -f null -`, collects stderr (both on success and on the expected non-zero "exit" that ebur128 may produce) and parses the final `Summary:` block: `I:` integrated LUFS, `LRA:` loudness range, `Peak:` true peak dBFS. Returns `{ integratedLufs, lra, truePeakDbfs, durationSec, standard, measuredAt }`.
- UI: Fairlight → Mixer tabs → **Bus** → "Measure timeline mix" (uses In–Out range when both marks are set, otherwise the whole timeline) shows the four values; the target selector offers −14 / −16 / −18 / −23 LUFS and "Normalize master to target" applies `clamp(master.faderDb + (target − integrated), −24, 12)` through `updateMaster`. It is a static gain offset; the user is told to measure again. Surround, insert effects and automation lanes are not implemented and the panel says so.

### 8.4 LUT library, LUT application and grade bake (`server/luts.mjs`, `server/exporter.mjs`, `src/lib/luts.ts`)

- **Storage**: `data/luts/<id>.cube` plus `data/luts/index.json` (id `lut_<12 hex>`, name, title, kind `'3d'|'1d'`, size, domain, rows, bytes, original file name, upload time). `listLuts()` drops index entries whose `.cube` file is missing. Deleting a LUT removes both index entry and file.
- **Parsing/validation** (`parseCube`): UTF-8 text only (NUL bytes rejected), ≤ 20 MB, comments `#`, BOM allowed. Headers: `TITLE`, exactly one of `LUT_3D_SIZE` (2–65) or `LUT_1D_SIZE` (2–65536), `DOMAIN_MIN`/`DOMAIN_MAX` (max > min per channel), `LUT_3D_INPUT_RANGE`/`LUT_1D_INPUT_RANGE`; unknown keywords are rejected. Data rows are exactly three finite numbers with |value| ≤ 1000, and the row count must equal `N³` (3D) or `N` (1D, FFmpeg `lut1d` row layout). Errors are `LutError` with HTTP status 400 and a message naming the line and problem.
- **API**: `GET /api/luts` (metadata list), `POST /api/luts` (multipart field `file`, `.cube` extension enforced; 20 MB multer memory limit; 201 with `{ lut }`), `GET /api/luts/:id` (re-reads and re-validates the stored cube, returns metadata + base64 little-endian float32 RGB triples), `DELETE /api/luts/:id`, `POST /api/luts/export-grade` (`{ project, clipId, nodeId?, size?, title? }` → `{ title, kind: '3d', size, rows, bytes, content }`).
- **Export parity**: `combineGrades` carries the last non-none `lut`; `gradeFilters` resolves `user:<id>` to a filter via `getLutMeta` + `lutFilePath`. A missing file throws `LUT “<name|id>” is missing from the LUT library…` (status 400); `buildRenderPlan` runs this precheck for every picture clip before creating the job temp folder, and `startRenderJob`/`runJob` surface the error on the job (`Failed`) with no output file. Built-in look ids are ignored by FFmpeg because they are already baked into numeric parameters.
- **Grade bake**: builds the identity lattice as raw RGB24 input (`-f rawvideo -pixel_format rgb24 -video_size (N³)x1`), runs it through `gradeFilters(grade)` plus `format=rgb24` with FFmpeg, converts bytes to 6-decimal cube values and validates the text with `parseCube` before returning it. With no filters (neutral node) the identity lattice is written directly. Particle order matches the cube order (red fastest, then green, then blue). Grid sizes 17, 33 (default/UI) and 65.
- **UI**: `src/lib/api.ts` adds `listLuts`, `uploadLut`, `getLutData`, `deleteLut`, `exportGradeLut`; `src/store.ts` adds `luts`, `refreshLuts` (called from `loadProject`), `loadLutData`, `importLutFile`, `applyUserLutToActive`, `removeLutFromActive`, `deleteImportedLut`, `exportActiveGradeLut`. Color → LUTs renders imported LUT cards with swatches sampled from the loaded table, `ACTIVE NODE` row, missing-LUT warning, delete buttons, and the `Export .cube` action (downloads `<project>_<clip>_<node>_33.cube`). Node graph, viewer chip, overlay and gallery stills resolve user LUT names (or `Missing LUT`). Deleting a referenced LUT leaves the link, warns how many nodes reference it, and export fails clearly until the link is removed.

### 8.5 Tests

`npm test` runs `tests/interchange.test.mjs`, `tests/projects.test.mjs`, `tests/luts.test.mjs` and `tests/api.test.mjs` (real server, real FFmpeg fixtures and exports). See `docs/TESTING.md` for timings, assertions and unverified items.

## 9. Desktop shell and release installers (Electron)

- **Wrapper, not a port**: `desktop/main.cjs` is an Electron main process. It picks a free port on `127.0.0.1`, creates the writable data folder (`RESOLVE_STUDIO_DATA_DIR` or `app.getPath('userData')/data`), forks `server/index.mjs` with `ELECTRON_RUN_AS_NODE=1`, `NODE_ENV=production`, `PORT`, `HOST=127.0.0.1` and `RESOLVE_STUDIO_DATA_DIR`, waits for `/api/health`, then loads that URL in a sandboxed `BrowserWindow` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`). External links open in the system browser. Closing the last window quits on Windows/Linux; quitting stops the server child. A loading screen is shown while the server starts (first launch generates demo assets, so it can take longer). A single-instance lock prevents two shells from sharing one data folder.
- **Paths** (`server/paths.mjs`): `DATA_DIR` honours `RESOLVE_STUDIO_DATA_DIR` (falls back to `ROOT_DIR/data` for the normal web/server install, so existing tests and demos are unchanged). The packaged app is shipped as a plain `resources/app` directory (`"asar": false` in the electron-builder config) instead of an `app.asar` archive, because the Electron shell forks `server/index.mjs` as a Node child process and Node cannot execute a script stored inside an asar archive (`spawn ENOTDIR`). `scripts/setup-demo.mjs` uses the same data folder override and the ffmpeg binary from `node_modules`, so first-launch demo seeding works inside the packaged app. `unpackPath()` remains as a no-op safety helper in case asar packaging is enabled later. `server/index.mjs` listens on `HOST` (default `0.0.0.0`; desktop uses `127.0.0.1`).
- **Smoke mode**: setting `RESOLVE_STUDIO_SMOKE=1` makes the shell skip the single-instance lock, wait for the UI (`.wn-page` count, title containing `Mylan Resolve Studio`, brand text `MYLAN RESOLVE`), check `/api/health` (version equals the `package.json` version, LUT capability present), log a `SMOKE PASS/FAIL` line, stop the server and exit with code 0/1. The release workflow runs it headless under `xvfb-run` twice on ubuntu-24.04: once on the source tree (`npx electron .`) and once on the packaged Linux app (`electron-builder --linux --dir`). The macOS job runs the same smoke test on the installed `.app` copied out of each verified DMG.
- **electron-builder config** (top-level `build` in `package.json`): appId `com.dewijs1509.resolvestudio` (kept for upgrade continuity), productName `Mylan Resolve Studio`, output `release/`, files = `dist`, `server`, `scripts`, `assets`, `automation`, `desktop`, `package.json` (no `data/`, `src/`, `tests/`), unpacked as `resources/app` (`"asar": false`). `npmRebuild` is off because sharp and the FFmpeg binaries ship as prebuilt packages. Targets: Windows NSIS x64 (`Mylan-Resolve-Studio-<version>-win-x64.exe`), macOS DMG arm64 and x64 (`Mylan-Resolve-Studio-<version>-mac-<arch>.dmg`), Linux `dir` (`mylan-resolve-studio`) for smoke packaging only. `release/` is gitignored.
- **macOS signing and notarisation**: v1.0.0 set `mac.identity: null` and `CSC_IDENTITY_AUTO_DISCOVERY=false`, which skipped signing completely; Gatekeeper on Apple Silicon then reported the quarantined app as damaged. v1.0.5 removes `identity: null`, enables the hardened runtime with `build/entitlements.mac.plist` (allow JIT, allow unsigned executable memory, disable library validation) and builds through `scripts/build-mac.mjs`. That script lets electron-builder use a Developer ID Application identity when `CSC_LINK`/`CSC_NAME` or a keychain identity exists (electron-builder then notarises and staples automatically when `APPLE_ID` + `APPLE_APP_SPECIFIC_PASSWORD` + `APPLE_TEAM_ID`, or `APPLE_API_KEY` + `APPLE_API_KEY_ID` + `APPLE_API_ISSUER`, are set). Without a Developer ID identity it passes `-c.mac.identity=-`, which ad-hoc signs every helper, framework and the app bundle; ad-hoc builds are not notarised.
- **Release workflow** (`.github/workflows/release.yml`): triggers on tags `v*` and on manual dispatch with a `tag` input (default `v1.0.5`). `smoke-linux` installs Electron runtime libraries and xvfb, runs `npm ci`, `npm run build`, both smoke tests, then packages Linux. `prepare-release` creates the GitHub release `Mylan Resolve Studio <tag>` from `RELEASE_NOTES.md` if it does not exist. Parallel `windows` and `macos` jobs run `npm ci`, `npm run build`. Windows runs `electron-builder --win` and attaches `release/*.exe`. the macOS job runs on the pinned Apple Silicon `macos-15` runner, receives optional `CSC_*`/`APPLE_*` secrets only in a detection step, which exports non-empty values to `GITHUB_ENV` (a defined-but-empty `CSC_LINK` makes electron-builder fail), detects whether a Developer ID certificate and notarisation credentials are present, runs `npm run dist:mac` (`scripts/build-mac.mjs`), then runs `scripts/verify-mac-dmg.sh` before `gh release upload`. `scripts/build-mac.mjs` downloads the missing FFmpeg slice and merges a universal `ffmpeg-static` binary, and installs the pinned `@img/sharp-darwin-x64`/`sharp-libvips-darwin-x64` packages when building on an arm64 runner, so the Intel DMG does not carry arm64-only engine libraries. The verification mounts both DMGs, checks bundle name and version, checks bundled FFmpeg/FFprobe architectures and runs them, checks bundled sharp packages, copies the app to `/Applications`, runs `codesign --verify --deep --strict`, checks signature type and CPU slice (`arm64`/`x86_64`), validates stapling and Gatekeeper (`stapler validate`, `spctl`) on a quarantined copy when notarisation is configured, and launches the installed app with the smoke test (native arm64, x86_64 through Rosetta 2 when available). `GITHUB_TOKEN` with `permissions: contents: write` uploads the assets.
- **Not covered**: Android APK, iOS IPA, a hosted public website, Windows code signing, auto-update and crash reporting.

## 10. Native macOS target

No native macOS code exists in this repository. `docs/MACOS_NATIVE.md` is an engineering plan (SwiftUI/AppKit shell, `StudioCore` Swift package sharing this JSON schema, AVFoundation/VideoToolbox media I/O, Metal renderer, AudioEngine mixer, packaging/notarisation/Sparkle) and records the verification status as not implemented / not tested on Apple Silicon.
