# Resolve Studio v1.0.0

Workspace-driven non-linear video editor, colour tool and finishing app. Runs locally on your own machine.

## Downloads

| Platform | File | Notes |
| --- | --- | --- |
| Windows 10/11 (x64) | `Resolve-Studio-1.0.0-win-x64.exe` | Installer (NSIS). Installs per user. |
| macOS (Apple Silicon) | `Resolve-Studio-1.0.0-mac-arm64.dmg` | Apple Silicon (M1–M4) |
| macOS (Intel) | `Resolve-Studio-1.0.0-mac-x64.dmg` | Intel Macs |

The installers are built automatically by GitHub Actions from the tagged source.

### Install notes

- **Windows:** The installer is not code-signed yet. If SmartScreen shows a warning, choose **More info → Run anyway**.
- **macOS:** The disk image is not notarised yet. Open the app with **right-click → Open**, or run `xattr -dr com.apple.quarantine "/Applications/Resolve Studio.app"` once.
- The desktop app starts its own local studio engine (Node + FFmpeg) and opens the studio in a window. It needs no separate installation.
- Projects, media, exports and LUTs are stored in your user data folder:
  - Windows: `%APPDATA%\Resolve Studio\data`
  - macOS: `~/Library/Application Support/Resolve Studio/data`
- The first launch prepares the demo project; this can take a little longer. The log is in `data/logs/desktop.log`.

## Use in the browser (web version)

Resolve Studio is a web app with a local Node/FFmpeg server. To use it in a browser on any computer with Node.js 20+:

```bash
npm install
npm run build
npm start
# open http://localhost:3000
```

## Not in this release yet

- **Android APK and iOS IPA:** not available. The editor needs a full Node.js + FFmpeg server; a phone app must either embed that engine or connect to an online server, and iOS also needs Apple signing. No APK or IPA file is published.
- **Public hosted website:** not available. Using the app on a website needs a server that stays online with FFmpeg and storage for media and projects. GitHub can host the source and the installers, but not this server. Run the web version locally or deploy it to your own server.

## Features in v1.0.0

- Nine workspaces: Media, Cut, Edit, Fusion, Color, Fairlight, Deliver, AI Studio and Cinematography.
- Real media pipeline: import, FFmpeg probes, thumbnails, proxies, offline detection and relink.
- Colour: primary grade nodes, curves, 8 built-in looks, real `.cube` LUT import/list/delete/apply/export, scopes and gallery stills.
- Fusion 2D node graph, Fairlight mixer with EBU R128 loudness measurement, and Deliver with H.264, H.265, ProRes, DNxHR, AV1, VP9, WAV and MP3 plus ffprobe output verification and render logs.
- Interchange: SRT, WebVTT, CMX3600 EDL and FCPXML 1.10.
- Project backups, version history and crash recovery; automation and MCP bridge.
- Automated test suite (`npm test`): 34 tests.
