# Native macOS / Apple Silicon Plan

> **STATUS: NOT IMPLEMENTED — HARDWARE VERIFICATION: NOT DONE.**
> This document is an engineering plan only. No Swift, SwiftUI, Metal, AVFoundation or VideoToolbox code exists in this repository. Nothing here has been compiled or run on a Mac, and no performance, GPU or hardware-encoding claim is made. The working application today is the web/Node studio described in `README.md`; it runs in a browser on macOS as it does on Linux/Windows. This plan is the architecture to follow when a Mac with Xcode is available.

Target hardware stated by the product owner: MacBook Pro, Apple M2 Pro, 16 GB unified memory, 1 TB SSD. Development and verification must happen on that machine (or an equivalent Apple Silicon Mac with Xcode 16+); this Linux container has no Swift toolchain, macOS SDK or Apple hardware, so none of the steps below can be executed here.

---

## 1. Goals and non-goals

**Goals**

- Native, window-managed macOS application with the same project model and workspace organisation as the web studio (Media, Cut, Edit, Fusion, Color, Fairlight, Deliver, AI Studio, Cinematography).
- Hardware decode/encode where the codec allows (H.264, HEVC, ProRes via VideoToolbox), GPU-composited viewer and scopes via Metal, responsive 4K timeline on M2 Pro / 16 GB.
- Full compatibility with the existing project JSON (`schemaVersion: 1`) so projects move between the web and native builds without loss.
- Professional delivery: signed, notarised `.app`, reliable updates, crash-safe saves and backups.

**Non-goals for the first native milestone**

- Feature parity with DaVinci Resolve 21 (see README status table for what the project engine does today).
- Raw camera formats not handled by AVFoundation/VideoToolbox (BRAW, R3D, ARRIRAW) — these need vendor SDKs and separate licensing decisions.
- Windows/Linux native builds. The web build remains the cross-platform version.
- Replacing FFmpeg for analysis/interchange; the native app can keep a bundled, sandboxed FFmpeg helper for formats and tasks AVFoundation does not cover.

---

## 2. Technology choices

| Layer | Choice | Why |
| --- | --- | --- |
| UI shell | **Swift 6 + SwiftUI** (`App`, `WindowGroup`, `Window`, `.commands`, `NavigationSplitView`, `Inspector`, `Table`, `Canvas`) | Native window management, menus, keyboard shortcuts, multiple displays, full screen, accessibility. SwiftUI for panels/modals; `NSViewRepresentable` bridges where AppKit gives better control (timeline, custom splitters, `NSOpenPanel`/`NSSavePanel`). |
| AppKit interop | `NSWindow`, `NSScreen`, `NSOpenPanel`, `NSWorkspace`, `NSItemProvider` drag-and-drop, `NSMenu` | Needed for multi-display placement, file dialogs, dock/menu integration, drag and drop from Finder. |
| Media I/O | **AVFoundation** (`AVAsset`, `AVAssetReader`, `AVAssetWriter`, `AVPlayerItemVideoOutput`) + **VideoToolbox** (`VTDecompressionSession`, `VTCompressionSession`, `VTPixelTransferSession`) | Hardware decode/encode for H.264/HEVC/ProRes; low-latency frame extraction for the timeline; async APIs take advantage of the M2 Pro media engine. |
| GPU rendering | **Metal 3** + **Metal Performance Shaders** (MPSImage, MPSImageGaussianBlur, MPSImageHistogram for scopes), optional **Core Image** for built-in filters with `CIContext(mtlDevice:)` | Command-queue submission, half/float16 textures (`MTLPixelFormat.rgba16Float`), colour grading and compositing as compute or fragment kernels. M2 Pro (16-core GPU, 16 GB unified memory) makes 4K 10-bit RGBA16F frames practical in unified memory, but tiling/caching is still required. |
| Project engine | **Swift package** (`StudioCore`) with `Codable` structs mirroring the JSON schema; single source of truth for timing in integer frames | Direct compatibility with `data/projects/*.json`; pure logic testable with `swift test` without a GUI. |
| Audio | **AVAudioEngine** + **AVAudioUnitEQ / AVAudioUnitDynamicsProcessor / AVAudioUnitReverb / AVAudioUnitDelay**, `AVAudioConverter` | Real-time monitoring with low latency, offline manual rendering (`enableManualRenderingMode`) for export and loudness analysis. FFmpeg `ebur128` can stay as a verification cross-check. |
| Interchange | Reuse the same algorithms: SRT/VTT/EDL/FCPXML generators ported to Swift (or call the Node/FFmpeg helper) | Byte-compatible output with the web studio tests (`tests/interchange.test.mjs`). |
| Auxiliary tools (optional) | Bundled **FFmpeg** helper binary (LGPL/GPL compliance required) for formats AVFoundation cannot read/write and for muxing/analysis not covered by VideoToolbox | Keeps format coverage without blocking on AVFoundation gaps. Must be sandboxed and launched via `Process` with a bundled binary; licensing reviewed before distribution. |
| Packaging | `xcodebuild archive` → Developer ID Application signing → `notarytool` submission → stapler | Required for distribution outside the App Store. Hardened runtime with only needed entitlements. |
| Updates | **Sparkle 2** (EdDSA-signed appcast) or a custom update feed | Reliable automatic updates; signature verification mandatory. |

Rust/Metal alternatives (e.g. a Rust + `metal-rs` core like FilmCraft's direction) are possible, but Swift + Metal removes an entire FFI layer, gives direct access to VideoToolbox and AVAudioEngine, and keeps the codebase approachable for one developer. No Rust toolchain is available in the current container, so this remains a plan.

---

## 3. Architecture

```
┌──────────────────────────── ResolveStudio.app (SwiftUI + AppKit) ────────────────────────────┐
│ AppShell          WindowGroup, multi-display window placement, full screen, menu commands, │
│                   shortcut table, drag & drop, NSOpenPanel/NSSavePanel                     │
│ Workspaces/       MediaView, CutView, EditView, FusionView, ColorView, FairlightView,       │
│                   DeliverView, AIStudioView, CinematographyView                            │
│ ViewModels        @Observable store, undo/redo (UndoManager or labelled snapshot stack)     │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ StudioCore (Swift package, no UI)                                                          │
│   ProjectDocument (Codable, schemaVersion 1) · TimelineMath (integer frames)                │
│   EditCommands · FusionGraphEvaluator · GradeModel · Interchange (SRT/VTT/EDL/FCPXML)       │
│   BackupStore (atomic write + timestamped backups + corrupt recovery)                       │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ RenderCore (Metal)                                                                          │
│   FrameGraph: media plane → clip transforms → grade (LUT/curves/mixer) → Fusion layers →    │
│   title/caption textures → composite → viewer texture                                       │
│   MPS: gaussian blur, blend modes, histograms for scopes. Texture pool + LRU tile cache.    │
│   Colour: working space linear Rec.709 / extended-linear; optional optical-format pipeline   │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ MediaCore                                                                                   │
│   AVFoundation import/probe · VideoToolbox decode/encode · AVAudioEngine mixer               │
│   AVAssetImageGenerator / AVAssetReader for thumbnails and proxies (HEVC/H.264 720p)        │
│   Optional FFmpeg helper for MXF/AIFF/AV1/VP9/AVIF interchange                              │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ Delivery                                                                                    │
│   AVAssetWriter + VideoToolbox (H.264/HEVC/ProRes) · AVAudioEngine offline render           │
│   FFmpeg helper for AV1/VP9/MP3/other muxes · ffprobe-style verification pass               │
│   Background queue (OperationQueue / Swift concurrency, QoS .utility), progress, cancel      │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Project engine and compatibility

- Port the existing JSON schema 1:1. `ProjectDocument` fields: `schemaVersion`, `id`, `name`, `createdAt`, `updatedAt`, `settings`, `bins`, `media`, `tracks`, `clips`, `markers`, `mixer`, `transcripts`, `captions`, `gradeStills`, `shotList`, `notes`, `cameraReports`, `aiHistory`.
- Store projects in `~/Movies/Resolve Studio/Projects/` (or an app-group container) with `backups/<id>/v_<ISO timestamp>.json`; writes use a temp file + atomic rename. Apply the same 45 s backup throttle and newest-15 retention as `server/projects.mjs`. Recover from corrupt JSON by loading the newest valid backup and keeping the corrupt file.
- Unknown future fields: decode with a `[String: JSONValue]` passthrough dictionary per struct (or keep raw JSON alongside typed fields) so newer web projects open without data loss.
- All timeline timing is integer frames at project fps. Use `Rational` frame rates (24000/1001 = 23.976, 24/1, 25/1, 30000/1001, 60/1) rather than floating point.

### 3.2 Metal rendering

- One `MTLCommandQueue`; a renderer object per viewer; shared `MTLDevice`.
- Working textures `rgba16Float` for 10-bit/wide-gamut headroom; convert source `CVPixelBuffer` (VideoToolbox output) to Metal textures with `CVMetalTextureCache` (zero-copy).
- Implement the same grade math as `src/lib/grade.ts` / `server/exporter.mjs` as a Metal compute kernel (exposure, contrast, saturation, temperature/tint, lift/gamma/gain, highlights/shadows, whites/blacks, vibrance, hue). Keep one reference function in `StudioCore` and parity tests comparing GPU output against CPU/FFmpeg outputs.
- Fusion graph evaluation produces a list of render passes (media/grade layers, text textures, solids, overlays, transforms). A `RenderPlan` struct in `StudioCore` (ported from `evalFusionComp`) feeds both preview and export — this is the key design rule: **preview and export consume the same plan**.
- Text and captions: CoreText rasterises into a `CGBitmapContext`/Metal texture (replacing server-side `sharp` SVG). Cache text textures by content + size.
- Scopes: compute from the composited viewer texture — downsample in a compute pass, then histogram / waveform / parade / vectorscope to small textures displayed in the Color workspace.
- Memory budget on 16 GB: frame cache ≤ 2 GB, proxy playback by default for 4K, 1080p originals for grading when proxying is off. Use `autoreleasepool`, `MTLHeap` for transient textures and release textures when viewers are hidden.
- Background rendering uses `OperationQueue` with `.utility` QoS and a separate command queue so UI playback stays responsive; throttle when thermal state is `.serious`/`.critical` (`ProcessInfo.thermalState`).

### 3.3 Media I/O and hardware codecs

- **Decode**: `VTDecompressionSession` for H.264/HEVC/ProRes; `AVAssetReader` for trimming arbitrary time ranges. ProRes 422/422 HQ/4444 and HEVC 10-bit are hardware-decoded on M2 Pro. DNxHR and MPEG-2 MXF are not guaranteed in AVFoundation — either decode via the bundled FFmpeg helper or convert to ProRes proxies on import.
- **Encode**: `VTCompressionSession` for H.264/HEVC (hardware, low bitrate modes available), `AVAssetWriter` ProRes encodes via `AVVideoCodecType.proRes422HQ`/`proRes4444`. Bitrate/quality mapping must be verified on hardware; do not assume CRF equivalence with x264/x265.
- **AV1/VP9**: no VideoToolbox encoder on M2 Pro; keep FFmpeg (software) or mark as unsupported on native.
- **Audio**: `AVAudioEngine` with one input node per timeline audio clip (scheduled `AVAudioPlayerNode` + `AVAudioFile`), per-track EQ (`AVAudioUnitEQ`) and dynamics, submix buses, master limiter; offline mixdown via manual rendering to PCM buffers. Use the same accessor math (volume, fades, strip fader, EQ bands, compressor, pan, master gain/limiter) as `server/exporter.mjs`.
- **Import**: `NSOpenPanel` + drag-and-drop; copy into `Media/` or reference in place with security-scoped bookmarks (needed under App Sandbox). Generate thumbnails with `AVAssetImageGenerator` and proxies with `AVAssetWriter` (HEVC or H.264 720p) on a background queue.

### 3.4 Project manager, backups and updates

- Project browser as its own window (`WindowGroup`/`Window("Project Manager")`), showing cards, versions, backup/restore.
- Autosave: debounce 600 ms after edits; coalesce undo steps; write via `FileManager.replaceItemAt` for atomic replacement; keep backups.
- Crash safety: write a session marker; on launch, offer recovery if a job was running when the app quit.
- App packaging: `DEVELOPMENT_TEAM` set, hardened runtime, entitlements: user-selected files (read/write), audio input if recording is added, no arbitrary network client except AI provider endpoints. Notarise and staple the DMG/ZIP. Sparkle 2 with EdDSA keys; appcast hosted on a static HTTPS site.
- Window management: `WindowGroup` main studio window + separate `Window` scenes for Project Manager, Render Queue, and an optional full-screen Cinema Viewer; restore window frames per display via `NSWindow.setFrameAutosaveName`; support `NSScreen` placement in preferences for dual-monitor (viewer left, controls right).

### 3.5 AI on device

- Use Apple's on-device frameworks where available: `Speech`/`SFSpeechRecognizer` (requires user permission; on-device recognition availability varies by language) or Whisper.cpp via a bundled helper for offline transcription; `NaturalLanguage` for tagging/search; `Vision` for scene classification, face detection and shot suggestions. Core ML models must be downloaded explicitly with user consent, not silently.
- External providers (OpenAI-compatible) remain optional and configured in Settings, with the API key stored in Keychain (`kSecClassGenericPassword`), never in plain JSON.

---

## 4. Delivery plan (phases)

Each phase has an exit criterion that must be tested on the M2 Pro. Do not mark a phase done without a build and a run on Apple hardware.

| Phase | Scope | Exit criterion |
| --- | --- | --- |
| **N0 – Toolchain spike** (days) | Empty SwiftUI app + Metal clear-colour view + AVFoundation playback of one MP4/MOV; `xcodebuild` script; CI notes. | App launches on M2 Pro, plays a 4K HEVC file via VideoToolbox, shows GPU frame rate counter. |
| **N1 – StudioCore** | Port project schema, timeline math, interchange generators, backup store; unit tests (`swift test`) mirroring `tests/interchange.test.mjs` and `tests/projects.test.mjs`; open existing demo project JSON and re-save byte-compatible schema. | All ported unit tests pass; a web-created project opens, backs up, restores and recovers in Swift. |
| **N2 – Media workspace** | Import via panel/drop, probe, thumbnails, proxies, bins/tags, offline detection + relink, project manager window. | Import 9 real-format fixtures; thumbnails/proxies generated; offline + relink exercised. |
| **N3 – Viewer, Edit & Cut** | Metal frame graph for clips, transforms, titles/captions; timeline view with trim/blade/ripple/roll/slip/slide, snapping, markers, undo/redo; playback via a frame-accurate clock; audio via AVAudioEngine. | Multi-track edit on the demo project; trim + undo; playback stays in sync with audio for 60 s; 1080p H.264 export matches the plan spec. |
| **N4 – Color & Fusion** | Metal grade kernels, scopes (waveform/parade/vectorscope/histogram), before/after; Fusion graph evaluation as render passes; text texture cache. | Side-by-side parity against web/FFmpeg outputs on test frames (mean absolute error threshold agreed and documented); look/grade changes visible in preview and export. |
| **N5 – Fairlight** | AVAudioEngine mixer with EQ/compressor/limiter/faders, offline mixdown, loudness meter via FFmpeg helper or AVAudioEngine analysis. | Mixdown compared with web FFmpeg mix (sample-level correlation, loudness within ±0.5 LU); loudness panel matches `ebur128` reference. |
| **N6 – Deliver** | VideoToolbox/AVAssetWriter queue (H.264/HEVC/ProRes), FFmpeg helper fallback for DNxHR/AV1/VP9/WAV/MP3, In/Out range, subtitle burn-in, ffprobe-style verification, render logs, cancel. | Export table verified on hardware: H.264 1080p, HEVC 1080p, ProRes 422 HQ 1080p, 4K H.264, with duration/fps/A-V checks; measured encode speeds documented. |
| **N7 – Packaging & updates** | Developer ID signing, notarisation, stapler, DMG, Sparkle feed, about/credits, first-run migration of `data/` projects. | App installs on a clean Mac, launches without Gatekeeper warnings, updates from v1 to v2 via Sparkle. |
| **N8 – AI & polish** | On-device speech/Vision/CoreML features, provider settings in Keychain, keyboard customization, dual-monitor layouts, accessibility labels. | Feature-by-feature verification; unchecked features stay hidden or labelled "not implemented". |

---

## 5. Testing on Apple Silicon

- **Unit**: `swift test` for `StudioCore` — timeline arithmetic, interchange snapshots, backup/corruption recovery, project schema round-trip with fixtures from the web tests.
- **GPU parity**: render fixed test frames on GPU and compare with FFmpeg reference frames (PSNR/MAE) for every grade kernel and Fusion pass; store reference PNGs in the test bundle.
- **Hardware encode**: matrix of H.264/HEVC/ProRes at 720p/1080p/UHD 4K; inspect with `ffprobe` and `AVAsset` for codec, profile, pixel format, duration, frame count, audio sync. Record encode times on M2 Pro; publish real numbers or leave blank.
- **Audio**: offline mixdown vs. `ebur128` measurement; click/pop check on seeks; drift check over a 10-minute timeline.
- **Reliability**: kill the app during a render and during autosave; relaunch and verify the project recovers and no JSON is corrupt.
- **Performance**: 4K timeline scrub with 3 video tracks, 12 audio clips, a grade and a Fusion composition; measure dropped frames, memory footprint and thermal state.
- **UI tests**: XCUITest for workspace switching, import panel, export queue, project manager backup/restore; manual checklist for full-screen, multi-display and drag-and-drop.

---

## 6. Explicit non-claims

- No Metal, VideoToolbox, AVFoundation, SwiftUI or Apple Silicon optimisation is implemented in this repository today.
- No performance numbers exist for the M2 Pro. Any numbers in reviews must come from runs on that hardware.
- The web/Node build remains the reference implementation and the only build that currently runs. It runs on macOS in a browser, where hardware codecs depend on the browser (Safari/Chrome) and not on this project's code.
- Licensing for bundled FFmpeg/Sparkle/Whisper must be reviewed before distributing a native build; GPL/LGPL obligations apply to FFmpeg builds with certain codecs.
