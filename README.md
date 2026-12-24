# RESOLVE STUDIO

A workspace-driven non-linear editor and finishing tool inspired by DaVinci Resolve Studio. One project document is shared by nine workspaces: **Media, Cut, Edit, Fusion, Color, Fairlight, Deliver, AI Studio** and **Cinematography**. Playback, trimming, grading, compositing, captions, save/reopen, interchange, loudness analysis and export all run on real media through real code — no simulated progress bars, no dead buttons.

- **Stack:** React 19 + TypeScript + Vite (UI), Zustand (state/history), Node/Express (local service), FFmpeg (`ffmpeg-static`) for decode/encode/mix/analysis, `sharp` for SVG/PNG graphics and text rasterising.
- **Runs on:** Linux, macOS and Windows with Node 20+ (developed and tested on Linux with Node 24). The studio is a local web app served on `http://localhost:3000`.
- **Demo project:** *First Light — Short Film* (1920×1080, 24 fps, 27.5 s, 11 timeline clips, 9 media items, 5 caption cues, 7 markers, 3 Fusion titles, one 4-node Fusion composition on the ridge shot). Its footage is original procedural artwork and its music/SFX/ambience are synthesised by `scripts/setup-demo.mjs`. No third-party footage is used.
- **Status against DaVinci Resolve Studio 21:** the core editing pipeline is real and tested, but breadth is still far below Resolve 21. See [Verification status](#verification-status) and [Limitations](#limitations-and-not-implemented-features) for the exact state.

---

## Quick start

```bash
npm install
npm start                  # development mode: Express + Vite middleware on http://localhost:3000
```

Production build:

```bash
npm run build              # tsc --noEmit + vite build → dist/
npm run preview            # NODE_ENV=production node server/index.mjs, serves dist/ on port 3000
```

| Script | Purpose |
| --- | --- |
| `npm test` | Run the automated suite (`node --test tests/*.test.mjs`): interchange units, project backups/recovery units and real-server API/export integration tests. 29 tests, about 30 s, no network. |
| `npm run setup:demo` | Regenerate demo media/audio/thumbs (`--force` to overwrite). Also runs automatically on first start if assets are missing. |
| `npm run typecheck` | TypeScript check only. |
| `npm run mcp` | Start the MCP stdio bridge for AI assistants (see below). |

On first start the server creates `data/settings.json` with a random local automation token, and seeds `data/projects/demo-first-light.json` if no project exists.

**Reset the demo project:** stop the server, delete `data/projects/demo-first-light.json` and `data/.seeded`, then start again. The demo project is protected from deletion in the UI/API; duplicate it from the Project Manager to make an editable copy. Exports are written to `data/exports/`; project backups live in `data/backups/<project-id>/`.

---

## What this pass added (Phase 2)

- **Deliver**
  - New codecs: **DNxHR** (`dnxhd`/`dnxhr_hqx`, `hq`, `sq`; 10-bit 4:2:2; MOV + PCM) and **AV1** (`libaom-av1`; CRF or bitrate; MP4 + AAC).
  - New resolution preset **DCI 4K 4096×2160**, **DCI 2K 2048×1080**, existing 720p/1080p/UHD 4K/vertical/square, 23.976 fps option, audio sample rate 44.1/48 kHz and PCM bit depth 16/24-bit.
  - **Automatic output verification**: after every render, `ffprobe` checks duration, video codec family/width/height/fps, audio codec family/sample rate and A/V length delta. Verified jobs show an "Output verified by ffprobe" panel in the Job Monitor; mismatches fail the job and delete the bad file.
  - **Render logs**: full FFmpeg command line, verification JSON and job timing are shown in the monitor and downloadable from `GET /api/export/jobs/:id/log`.
  - **Subtitles & interchange**: export the timeline as **SRT, WebVTT, CMX3600 EDL or basic FCPXML 1.10** directly from Deliver (generated server-side from the live project document).
  - New presets: DNxHR HQX · 1080p, H.264 · DCI 4K, AV1 · MP4 1080p, Audio Only · MP3 320.
- **Project safety**
  - **Automatic backups / version history**: every save keeps a timestamped backup of the previous version (throttled to 45 s, newest 15 kept). Project Manager → Version history lists backups with date, clip/media counts and size, offers **Back up now** and **Restore**. Restoring always backs up the state it replaces.
  - **Crash recovery**: if a project JSON file is unreadable, the server recovers the newest valid backup, keeps the corrupt file as `.corrupt-<timestamp>` and rewrites the project atomically (temp file + rename).
- **Media**
  - **Offline media detection**: on project load the studio asks the server which referenced files are missing. Offline items get red OFFLINE badges, dimmed thumbnails and an alert bar in Media with a **Relink** button per file. Relinking re-imports a replacement file, regenerates proxy/thumbnail, keeps the media id so timeline clips stay linked, and clears the warning.
- **Fairlight**
  - **EBU R128 loudness measurement**: "Measure timeline mix" renders the real FFmpeg audio mix (entire timeline or In–Out range) to a temporary WAV and measures integrated LUFS, loudness range and true peak with `ebur128=peak=true`.
  - **Normalize master to target**: −14 / −16 / −18 / −23 LUFS target; applies the difference as a static master fader offset (clamped −24…+12 dB) and asks you to re-measure to confirm.
- **Automated tests and docs**: `tests/` (29 tests), [docs/TESTING.md](docs/TESTING.md), [docs/MACOS_NATIVE.md](docs/MACOS_NATIVE.md).

---

## The nine workspaces

| Workspace | What it does |
| --- | --- |
| **Media** | Media Storage / Project bins, preset smart bins (Video, Audio, Stills, Unused), grid/list/metadata pool with search, tags, favourites, Source Viewer with play, mark In/Out and Insert/Overwrite/Append, Inspector with clip metadata, **offline detection + relink**. Import accepts video, audio and still images (drag-in, toolbar button, File ▸ Import Media or Ctrl/⌘I). Uploads up to 4 GB / 20 files; metadata and thumbnails via `ffprobe`/FFmpeg; 720p H.264 proxies are generated for non-H.264, oversized or `.mov` sources. |
| **Cut** | Fast review layout with a large viewer, filmstrip timeline and quick trim tools. |
| **Edit** | Dual viewers, multi-track timeline (V3–V1, A1–A4), select/move, trim handles (drag clip edges with live duration tooltip), blade/trim/ripple/roll/slip/slide tools, snapping, markers, titles, transitions, linked audio and undo/redo. |
| **Fusion** | Node graph (MediaIn, MediaOut, Background, Text+, Blur, Glow, Color Corrector, Transform, Merge, Tracker). Drag nodes, wire output dot → input dot, delete nodes/wires, edit parameters in the inspector. The viewer shows the live timeline output at the playhead; the exporter mirrors the graph. |
| **Color** | Primary controls (lift, gamma, gain, contrast, temperature, tint, exposure, saturation, highlights, shadows), 8 built-in looks baked into the grade, before/after split, live **Waveform, RGB Parade, Vectorscope and Histogram** computed from the rendered program frame. HDR, Window and Qualifier tabs state plainly what is not implemented. |
| **Fairlight** | Channel strips (A1–A4 + Master) with faders, pan, mute/solo, 4-band EQ, compressor, metering and a timeline; the same mixer drives the program preview audio and the FFmpeg audio mix. Bus tab includes **EBU R128 loudness measurement and master normalisation**. |
| **Deliver** | 11 format presets plus custom settings: MP4 (H.264, H.265, AV1), MOV (ProRes, DNxHR), WebM (VP9), WAV, MP3. Resolution up to DCI 4K, custom frame rate, quality/bitrate, audio codec/bitrate/sample rate/PCM depth, In/Out range, subtitle burn-in, output name, render queue with live status, cancel, download, **ffprobe verification panel, render log**, and **SRT/VTT/EDL/FCPXML export**. |
| **AI Studio** | Assistant, Footage Search, Editing Suggestions, Smart Organize, Captions, Automation console. Local tools work with **no AI provider configured**; an OpenAI-compatible provider can be enabled for free-form chat and Whisper transcription. |
| **Cinematography** | Production workspace: **Shot List** (scene, shot, lens, movement, status, linked media), **Production Notes**, **Camera Reports** (reel, location, body, operator, lens set, status) and **Technical Metadata** per media item. |

### Keyboard shortcuts (excerpt)

`Space` play/pause · `←/→` step frame · `⇧←/⇧→` step second · `Home/End` In/Out · `I/O` mark In/Out · `⌘K` split all tracks, `⇧⌘K` split selected clip · `⌫` lift, `⇧⌫` ripple delete · `⌘D` duplicate · `M` marker · `A/B/T/R/G/Y/U` tools · `N` snapping · `F9/F10/F12` insert/overwrite/append · `⌘Z / ⇧⌘Z` undo/redo · `⌘S` save · `⌘I` import · `⌘N` new project · `⇧1–⇧9` switch workspaces · `?` shortcut sheet. `⌘` is Ctrl on Windows/Linux. Full 35-shortcut list in **Help ▸ Keyboard Shortcuts**.

### Project lifecycle

- Projects are JSON documents in `data/projects/`. Edits autosave (debounced); **File ▸ Save Project** saves immediately.
- **Project Manager** (`⌘O` / project switcher) lists, opens, duplicates, creates and deletes projects, and shows **Version history** per project: "Back up now", backup list, "Restore".
- Each save first backs up the previous file (throttling 45 s, keeping the newest 15 backups). Failed or interrupted writes cannot leave a half-written project because writes go to a temp file and are renamed. If a project file is corrupt, loading it recovers the newest valid backup automatically.
- Undo/redo is kept per session with labelled steps. Media pool, bins, markers, captions, mixer, grades, Fusion graphs, export settings and AI history are all part of the document.
- Project Settings cover project notes, preview quality (Full/Half/Quarter), proxy playback, AI provider, automation and system info.

---

## Automation and MCP

The open studio tab polls the local server for automation commands, so external tools drive the live application and get real results back. The HTTP API is authenticated with the token in `data/settings.json`.

- `GET /api/automation/info`, `GET /api/automation/commands`, `POST /api/automation/execute`, `GET /api/automation/poll`, `POST /api/automation/result`.
- **MCP stdio bridge** (`automation/mcp-server.mjs`) exposes four tools: `resolve_studio_get_state`, `resolve_studio_command` (21 commands incl. `timeline.add_marker`, `timeline.add_title`, `timeline.trim`, `timeline.set_clip_grade`, `timeline.add_transition`, `timeline.split`, `timeline.move_clip`, `timeline.delete_clip`, `timeline.add_media`, `timeline.set_clip_audio`, `captions.generate`, `markers.detect_scenes`, `export.render`, `workspace.open`, `project.rename`, `project.save`, `playback.set_playhead`, `selection.select_clip`, `project.get_state`), `resolve_studio_batch`, `resolve_studio_render`.
- Example MCP client config (absolute path):

```json
{ "mcpServers": { "resolve-studio": { "command": "node", "args": ["/absolute/path/to/automation/mcp-server.mjs"] } } }
```

Start the studio, open it in a browser tab, then start the MCP client. Environment overrides: `RESOLVE_STUDIO_URL` or `RESOLVE_STUDIO_PORT`. The same controls are in **AI Studio ▸ Automation**.

---

## Architecture

```
Browser (React 19 + Zustand)
  ├─ 9 workspaces, panels, modals, timelines, viewers
  ├─ lib/playback.ts  – media pool, Web Audio mixer, clock, Canvas 2D program renderer
  ├─ lib/grade.ts, fusion.ts, edit.ts, editorCommands.ts, aiLocal.ts, sceneDetect.ts ...
  └─ lib/automation.ts – polls /api/automation/poll, executes commands on the store, posts results
        │  HTTP (JSON, multipart)        │  HTTP long-poll
        ▼                                 ▼                              MCP client
Node/Express server (server/index.mjs)                          automation/mcp-server.mjs
  ├─ projects.mjs     – JSON project store, atomic writes, backups, crash recovery, demo seed
  ├─ media.mjs        – uploads, ffprobe metadata, thumbnails, 720p proxies, offline check
  ├─ exporter.mjs     – render queue, FFmpeg filter_complex pipeline, ffprobe verification, loudness
  ├─ interchange.mjs  – SRT, WebVTT, CMX3600 EDL, FCPXML 1.10 generators
  ├─ ai.mjs           – OpenAI-compatible chat / transcription proxy
  ├─ automation.mjs   – command queue, token auth, catalog
  └─ settings.mjs     – data/settings.json (AI config, automation token)
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model, render-parity notes, export pipeline, interchange and verification details.

**Preview vs export:** the browser preview draws the timeline with Canvas 2D (cover-fit media, grades, Fusion layers, titles, transitions, captions). Export does not screenshot the canvas: `server/exporter.mjs` builds an independent FFmpeg filter graph from the same project document. Output is full resolution and software-encoded, with the caveat that preview and export use different graphics engines.

---

## Verification status

Statuses use the four required values. Full evidence, measurements and commands are in [docs/TESTING.md](docs/TESTING.md).

| Category | Status | What is implemented and what was verified |
| --- | --- | --- |
| Media | **Partially implemented** | Bin/smart-bin pool, search/tags/favourites, thumbnails, 720p proxies on import, Source Viewer, metadata inspector, **offline detection + relink** all work. Tests import real FFmpeg-encoded ProRes 422 HQ MOV, DNxHR HQX MOV, HEVC MP4, MPEG-2 MXF, 24-bit WAV, AIFF, TIFF, PNG and JPEG through the API and verify probe metadata, thumbnails and H.264 proxies. Not implemented: BRAW/EXR/R3D decoders, manual proxy/optimized-media manager, duplicate detection, smart bins by rule editor, A/V sync tools, multicam source management. |
| Cut | **Partially implemented** | Fast layout, large viewer, filmstrip timeline, quick trim drag and undo verified in the browser. Not implemented: dual timeline, Source tape, sync bin, multicam editing, automatic clip organisation. Scene detection exists in AI Studio. |
| Edit | **Partially implemented** | Real frame-based multitrack timeline (V1–V3, A1–A4), trim handles, blade, ripple/roll/slip/slide, snapping, linked audio, titles, lower thirds, captions, markers, keyframes, speed/reverse/freeze, undo/redo. Trim drag and save/reopen verified. Not implemented: nested timelines/compound clips, adjustment clips, multicam sequences, optical-flow retiming, true two-clip transitions (all types render as alpha fades), stabilisation, full keyframe UI for every parameter. |
| Fusion | **Partially implemented** | Real 2D node graph that evaluates and changes pixels in preview and export: MediaIn/Out, Background, Text+, Blur, Glow (bloom approximation), Color Corrector, Transform, Merge, Tracker (pass-through). Node add/wire/delete/undo verified. Not implemented: 3D workspace/camera/lights, roto/Bézier/paint, planar/camera tracking, true chroma/luma keyer, particles, node grouping/caching UI. |
| Color | **Partially implemented** | Primary grading (temperature, tint, exposure, contrast, highlights, shadows, saturation, lift/gamma/gain) applied in preview and export; live waveform, RGB parade, vectorscope, histogram; before/after split; 8 built-in looks baked into grade parameters. Not implemented: real `.cube` LUT import/apply/export, HSL qualifier, power windows (UI tabs are labelled as not implemented), HDR PQ/HLG output, log/ACES/DaVinci Wide Gamut pipeline, still gallery import/export. |
| Fairlight | **Partially implemented** | Mixer strips with fader, pan, mute/solo, 4-band EQ, compressor, master limiter; same values drive preview audio and the FFmpeg export mix; **EBU R128 loudness measurement** (integrated, LRA, true peak) and **master normalisation** verified. Not implemented: insert effect rack UI (de-esser, gate, reverb, delay etc.), automation lanes, ADR workflow, sidechain, surround/multibus, VST3/AU. |
| Deliver | **Partially implemented** | Verified with real exports: H.264, H.265, ProRes 422 HQ (10-bit 4:2:2 + PCM), DNxHR HQX 1080p (10-bit 4:2:2 + PCM), AV1, VP9 WebM, WAV 16/24-bit at 44.1/48 kHz, MP3 320; burn-in subtitles change rendered pixels; 1080p burn-in on mixed real formats and a UHD 4K export both verified by ffprobe; automatic verification, render log, queue, cancel, In/Out range, SRT/VTT/EDL/FCPXML export. Not implemented: individual clip export, saved user presets, explicit CBR/VBR mode, metadata editor, hardware encoders, HDR/10-bit H.264/H.265 output. |
| AI Studio | **Partially implemented** | Local-mode tools verified (natural-language edit commands, footage search, suggestions, smart organise, captions from transcripts, automation console, MCP). Not verified: external provider chat/Whisper transcription (no API key here). Not implemented: true speech-to-text without a provider, translation workflows, face detection, smart reframing, scene descriptions from pixels, automatic rough cuts. |
| Project Manager | **Partially implemented** | Create/open/duplicate/delete, autosave, explicit save, **backups with version history, restore, crash recovery from corrupt JSON**, atomic writes, backward-compatible schema (schemaVersion 1) all implemented and tested (unit + API + UI). Not implemented: project archive export/import, visual diff between versions, cross-machine sync. |
| macOS (native) | **Not implemented** | No native build exists; it has not been built or tested on Apple Silicon. [docs/MACOS_NATIVE.md](docs/MACOS_NATIVE.md) is an engineering plan only (SwiftUI, AVFoundation, VideoToolbox, Metal, packaging). This repository's working app is the web/Node studio. |

---

## Limitations and not-implemented features

These are also shown in the relevant workspace UI where applicable, so nothing pretends to work:

- **Multicam**: no automatic angle sync, multicam viewer or sync bin (single-timeline editing only).
- **Fusion**: 2D compositing only; no 3D workspace, keying, roto masks or point tracker. Tracker is pass-through. Glow/blur are approximations and preview vs export differ slightly.
- **Transitions**: every type is stored with type and duration but rendered as alpha fades over the clip's own frames; there is no two-clip overlapping transition engine.
- **Color**: primary grade only; no external `.cube` LUT import/apply/export (the 8 built-in looks are baked parameter presets), no qualifier, no power windows, no true HDR/log pipeline. HDR, Window and Qualifier tabs say so in the UI.
- **Fairlight**: no insert effects rack UI (no de-esser/gate/reverb/delay/denoise controls), no automation lanes, no ADR, no surround or multi-bus routing. The master normaliser is a static fader offset and needs re-measuring. The bundled FFmpeg has extra audio filters, but they are not exposed in the UI yet.
- **Deliver**: software encoding only (no Apple VideoToolbox/NVENC/QSV). 4K works but is slow on CPU (see docs/TESTING.md for measured times). `drawtext` is absent in the bundled FFmpeg, so titles, Fusion text and captions are rasterised with `sharp` (Inter font; no arbitrary local font selection). No per-clip export, saved custom presets, CBR/VBR selector, metadata editor, HDR output or 2-pass encoding.
- **Codec support**: decode/import has been tested with ProRes, DNxHR, HEVC, MPEG-2 in MXF, H.264, WAV, AIFF, PNG, TIFF, JPEG. BRAW, R3D, ARRIRAW, CinemaDNG, EXR and other camera raws were not tested and are not supported unless FFmpeg decodes them; nothing in the UI claims they are.
- **Real camera footage**: this container has no external network (sample downloads return 403/404), so tests use real FFmpeg-encoded professional-format files (ProRes/DNxHR/HEVC/MXF/WAV/AIFF/TIFF/PNG/JPEG) generated locally, not camera-original recordings.
- **AI**: free-form chat and transcription need an external provider (untested here); the local assistant is intent-based and deterministic.
- **Proxies**: generated automatically on import for non-H.264, oversized or `.mov` files; preview uses the 720p proxy, export always reads originals. No manual proxy management UI.
- **Platform**: no native macOS/Apple Silicon/Metal build in this repository; see [docs/MACOS_NATIVE.md](docs/MACOS_NATIVE.md) for the plan and its unimplemented status.

---

## Data and privacy

Everything runs locally. `data/` holds uploaded/converted media (`media/`), proxies (`proxies/`), thumbnails (`thumbs/`), exports (`exports/`), temporary files (`tmp/`), projects (`projects/`), project backups (`backups/<project-id>/`) and `settings.json` (AI configuration and automation token). Do not commit `data/settings.json` or client media. AI keys never leave the local server except in requests to the configured provider.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — document model, preview/export pipelines, interchange, verification, backups.
- [docs/TESTING.md](docs/TESTING.md) — automated and manual test results, measured timings, fixture details, unchecked items.
- [docs/MACOS_NATIVE.md](docs/MACOS_NATIVE.md) — native Apple Silicon plan; **not implemented or verified on macOS hardware**.

## FilmCraft reference

[FilmCraft](https://github.com/storytold/filmcraft) was used as a product-architecture reference (single project document shared across workspaces, viewer/scopes model, Metal/Apple Silicon as intended native target). This container has no Rust toolchain or macOS SDK, so no FilmCraft source, binary or trademark asset is bundled. The editor, renderer, media service, exporter and automation layer here are original implementations on the web/Node stack.
