# Mylan Resolve Studio v1.0.5

Mylan Resolve Studio is a workspace-driven non-linear video editor, colour tool and finishing app. It runs locally on your own machine.

This is an incremental update of the project. Version 1.0.0 stays available as an older release.

## Downloads

| Platform | File | Notes |
| --- | --- | --- |
| Windows 10/11 (x64) | `Mylan-Resolve-Studio-1.0.5-win-x64.exe` | Installer (NSIS). Installs per user. Not code-signed. |
| macOS (Apple Silicon) | `Mylan-Resolve-Studio-1.0.5-mac-arm64.dmg` | Apple Silicon (M1-M4). Code-signed, verified and launch-tested on macOS. |
| macOS (Intel) | `Mylan-Resolve-Studio-1.0.5-mac-x64.dmg` | Intel Macs. Code-signed and verified on macOS. |

The installers are built by the GitHub Actions "Release installers" workflow from tag `v1.0.5`. The macOS DMGs are verified (signature, version, architecture, install and launch smoke test) on a macOS Apple Silicon runner before upload. Source code is attached automatically by GitHub as zip and tar.gz archives.

### Install notes

- **Windows:** The installer is not code-signed. If SmartScreen shows a warning, choose **More info -> Run anyway**. The installer is built on the Windows runner and uploaded after the build succeeds.
- **macOS:** Open the DMG, drag **Mylan Resolve Studio** to **Applications**, eject the disk image, then open the app from Applications. Do not run it from the mounted disk image.
- **macOS signing and Gatekeeper:** The v1.0.0 DMG was unsigned (`identity: null`), which made Apple Silicon Gatekeeper report "Resolve Studio is damaged and can't be opened". v1.0.5 signs the whole app bundle and its helpers, so that error is fixed. When Apple Developer ID credentials are configured in the repository secrets, the app is signed with the Developer ID certificate, notarized by Apple and stapled, and Gatekeeper must accept it before upload. Without those credentials the build is **ad-hoc signed and not notarized**; on first open macOS can show a Gatekeeper warning. In that case use **right-click -> Open**, or go to **System Settings -> Privacy & Security -> Open Anyway**, or run once:
  `xattr -dr com.apple.quarantine "/Applications/Mylan Resolve Studio.app"`
- The desktop app starts its own local studio engine (Node.js + FFmpeg) and opens the studio in a window. It needs no separate Node installation.
- Projects, media, exports and LUTs are stored in your user data folder:
  - Windows: `%APPDATA%\Mylan Resolve Studio\data`
  - macOS: `~/Library/Application Support/Mylan Resolve Studio/data`
- **Coming from v1.0.0?** Copy your old `Resolve Studio\data` folder into the new `Mylan Resolve Studio\data` folder to keep your projects, media and LUTs.
- The first launch prepares the demo project; this can take a little longer. The log is in `data/logs/desktop.log`.

## Use in the browser (web version)

Mylan Resolve Studio is a web app with a local Node.js/FFmpeg server. To use it in a browser on any computer with Node.js 20+:

```bash
npm install
npm run build
npm start
# open http://localhost:3000
```

## What changed in v1.0.5

- **Renamed to Mylan Resolve Studio:** window title, top bar, boot screen, About dialog, storage label, AI context, server `/api/health`, MCP server (`serverInfo`), demo project metadata, package metadata and desktop shell all identify the app as Mylan Resolve Studio.
- **Version 1.0.5 everywhere:** `package.json` and `package-lock.json`, `/api/health`, MCP server, About dialog, desktop loading screen, app window and installer file names.
- **New About / Release Notes panel:** green availability indicators for the Windows installer, macOS disk images and the local web version; clearly marked **Not in this release yet** block with grey indicators for Android APK / iOS IPA and a public hosted website. Unavailable items have no download buttons. The panel also lists the changes in v1.0.5.
- **macOS DMG fix (permanent):**
  - Root cause: v1.0.0 set `mac.identity: null` and `CSC_IDENTITY_AUTO_DISCOVERY: false`, so electron-builder logged "skipped macOS code signing" and shipped a completely unsigned app. On Apple Silicon the Electron binary only had a linker signature; Gatekeeper treated the quarantined bundle as damaged.
  - Fix: removed `identity: null`; added hardened-runtime entitlements (`build/entitlements.mac.plist`: allow JIT, allow unsigned executable memory, disable library validation); `scripts/build-mac.mjs` uses a Developer ID Application certificate when one is configured and otherwise signs the complete bundle ad-hoc (`identity: "-"`). electron-builder notarizes and staples automatically when `APPLE_ID` + `APPLE_APP_SPECIFIC_PASSWORD` + `APPLE_TEAM_ID` (or `APPLE_API_KEY_P8` + `APPLE_API_KEY_ID` + `APPLE_API_ISSUER`) are set.
  - Cross-architecture dependencies: the Intel DMG is built on the Apple Silicon runner, so `scripts/build-mac.mjs` merges the arm64 and x86_64 FFmpeg slices into one universal `ffmpeg-static` binary and adds the pinned `@img/sharp-darwin-x64` and `@img/sharp-libvips-darwin-x64` packages beside the arm64 ones. Both DMGs therefore carry working FFmpeg, FFprobe and sharp binaries for their own architecture.
  - Verification: the macOS job runs on the Apple Silicon `macos-15` runner and executes `scripts/verify-mac-dmg.sh` after building and before uploading. It mounts each DMG, checks bundle name and version 1.0.5, checks that the bundled FFmpeg, FFprobe and sharp binaries match the DMG architecture, copies the app to `/Applications`, runs `codesign --verify --deep --strict` on the app and its helper apps, checks the signature type, checks the executable architecture, checks notarization and Gatekeeper when credentials are configured, and launches the installed app with the built-in Electron smoke test (native arm64; x86_64 through Rosetta 2 when available).
- **Data folder:** the desktop app now stores data in `Mylan Resolve Studio\data` (see the migration note above).
- **Preserved:** all existing editing, colour, `.cube` LUT, Fusion, Fairlight, Deliver, AI Studio and Cinematography features. Nothing was removed or replaced with mockups.
- **Automated suite:** `npm run build` passes and `npm test` reports 34 tests, 34 pass, 0 fail. Headless Electron smoke tests pass on the source tree and the packaged Linux app, and on the installed macOS app for each architecture the runner can execute.

## Not in this release yet

**Android APK and iOS IPA: Not available.**

The editor needs a full Node.js + FFmpeg server. A phone app must either embed that engine or connect to an online server, and iOS also needs Apple signing. No APK or IPA file is published.

**Public hosted website: Not available.**

Using the app on a website needs a server that stays online with FFmpeg and storage for media and projects. GitHub can host the source and the installers, but not this server.

Run the web version locally or deploy it to your own server.

## Features in v1.0.5

- Nine workspaces: Media, Cut, Edit, Fusion, Color, Fairlight, Deliver, AI Studio and Cinematography.
- Real media pipeline: import, FFmpeg probes, thumbnails, proxies, offline detection and relink.
- Colour: primary grade nodes, curves, 8 built-in looks, real `.cube` LUT import/list/delete/apply/export, scopes and gallery stills.
- Fusion 2D node graph, Fairlight mixer with EBU R128 loudness measurement, and Deliver with H.264, H.265, ProRes, DNxHR, AV1, VP9, WAV and MP3 plus ffprobe output verification and render logs.
- Interchange: SRT, WebVTT, CMX3600 EDL and FCPXML 1.10.
- Project backups, version history and crash recovery; automation and MCP bridge.
- Desktop app for Windows and macOS (Electron wrapper around the local Node.js + FFmpeg server), plus the browser web version.

## Known limitations

- **Apple signing credentials:** no valid Apple Developer ID certificate or notarization credentials were available while preparing this build in the build environment. The workflow supports them, but if they are not configured in the repository secrets the macOS app is ad-hoc signed and not notarized, so Gatekeeper can ask for the one-time Open Anyway / `xattr` confirmation above.
- The Windows installer is not code-signed, so SmartScreen can show a warning.
- Installing and opening the installers on physical Windows or macOS hardware was not done by hand; verification ran on GitHub Actions runners (headless Electron smoke on Linux and macOS, including installing the DMG app to `/Applications` and launching it). The macOS Intel DMG is launched through Rosetta 2 when the Apple Silicon runner has Rosetta available; otherwise its signature and architecture are verified only.
- The feature limits listed in the app's About dialog still apply: 2D-only Fusion, alpha-fade transitions, no power window in export, software encoding only, AI provider needed for chat/transcription.
