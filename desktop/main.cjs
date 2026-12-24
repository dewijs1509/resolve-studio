// Electron desktop shell for Mylan Resolve Studio.
// Starts the bundled Node/Express + FFmpeg studio server on a free local port and shows the web UI in a desktop window.
// All project data is stored in a writable data folder (RESOLVE_STUDIO_DATA_DIR or Electron userData/data), never inside the installed app bundle.
'use strict';

const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { fork } = require('node:child_process');

const SMOKE = process.env.RESOLVE_STUDIO_SMOKE === '1';
const { version: APP_VERSION } = require('../package.json');
const APP_NAME = 'Mylan Resolve Studio';

let serverProcess = null; let baseUrl = null; let mainWindow = null; let quitting = false; let logStream = null;

function logLine(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try { if (logStream) logStream.write(line); } catch { /* ignore */ }
  if (SMOKE) process.stdout.write(line);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

function stopServer() {
  const child = serverProcess; serverProcess = null;
  if (child) { try { child.kill(); } catch { /* ignore */ } }
}

async function waitForHealth(url, child, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`The local studio engine stopped during startup (exit code ${child.exitCode}).`);
    try { const res = await fetch(`${url}/api/health`); if (res.ok) return; } catch { /* not ready yet */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`The local studio engine did not answer within ${Math.round(timeoutMs / 1000)} seconds.`);
}

async function startServer() {
  const port = await getFreePort();
  const appRoot = app.getAppPath();
  const entry = path.join(appRoot, 'server', 'index.mjs');
  const dataDir = process.env.RESOLVE_STUDIO_DATA_DIR ? path.resolve(process.env.RESOLVE_STUDIO_DATA_DIR) : path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const logDir = path.join(dataDir, 'logs'); fs.mkdirSync(logDir, { recursive: true });
  logStream = fs.createWriteStream(path.join(logDir, 'desktop.log'), { flags: 'a' });
  logLine(`Starting studio server: entry=${entry} port=${port} data=${dataDir} packaged=${app.isPackaged}`);
  const child = fork(entry, [], {
    cwd: appRoot,
    env: {
      ...process.env, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1',
      RESOLVE_STUDIO_DATA_DIR: dataDir, RESOLVE_STUDIO_DESKTOP: '1', ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  serverProcess = child;
  child.stdout.on('data', (chunk) => { try { logStream.write(chunk); } catch { /* ignore */ } if (SMOKE) process.stdout.write(chunk); });
  child.stderr.on('data', (chunk) => { try { logStream.write(chunk); } catch { /* ignore */ } if (SMOKE) process.stderr.write(chunk); });
  child.on('exit', (code, signal) => {
    logLine(`Studio server exited: code=${code} signal=${signal}`);
    if (serverProcess === child) serverProcess = null;
    if (!quitting && !SMOKE) { dialog.showErrorBox(`${APP_NAME} stopped`, `The local studio engine stopped unexpectedly. Restart ${APP_NAME}.`); app.quit(); }
  });
  const url = `http://127.0.0.1:${port}`;
  await waitForHealth(url, child, 180000);
  return url;
}

function loadingPage() {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${APP_NAME}</title><style>
    html,body{margin:0;height:100%;background:#0b0e12;color:#e8edf3;font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:grid;place-items:center}
    .wrap{text-align:center;max-width:420px;padding:24px}
    .mark{width:54px;height:54px;margin:0 auto 18px;border-radius:14px;background:linear-gradient(135deg,#ff7a2f,#c94a14);display:grid;place-items:center;font-weight:800;font-size:20px;color:#0b0e12}
    h1{margin:0 0 6px;font-size:18px;letter-spacing:.14em;font-weight:800}
    h1 span{color:#ff8a3d}
    p{margin:0 0 16px;color:#8f9cab;font-size:12px}
    .bar{height:3px;border-radius:2px;background:#1c2530;overflow:hidden}
    .bar i{display:block;width:40%;height:100%;background:#ff7a2f;animation:slide 1.2s ease-in-out infinite}
    small{display:block;margin-top:12px;color:#5f6c7b;font-size:10px}
    @keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(260%)}}
  </style></head><body><div class="wrap"><div class="mark">RS</div><h1>MYLAN RESOLVE <span>STUDIO</span></h1><p>Version ${APP_VERSION} · Starting the local studio engine…</p><div class="bar"><i></i></div><small>The first launch prepares the demo project and can take a little longer.</small></div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1080, minHeight: 680, backgroundColor: '#0b0e12', title: APP_NAME, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  mainWindow.once('ready-to-show', () => { if (mainWindow) mainWindow.show(); });
  const allowed = (target) => {
    if (target.startsWith('data:text/html')) return true;
    try { return !!baseUrl && new URL(target).origin === new URL(baseUrl).origin; } catch { return false; }
  };
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (allowed(target)) return { action: 'allow' };
    shell.openExternal(target).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (allowed(target)) return;
    event.preventDefault();
    shell.openExternal(target).catch(() => {});
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  void mainWindow.loadURL(baseUrl || loadingPage());
}

async function runSmokeTest() {
  try {
    let page = null;
    for (let i = 0; i < 60; i++) {
      try {
        page = await mainWindow.webContents.executeJavaScript(`({ title: document.title, pages: document.querySelectorAll('.wn-page').length, brand: document.body.innerText.includes('MYLAN RESOLVE'), luts: !!localStorage.getItem('resolve.layout.v1') || true })`);
      } catch { page = null; }
      if (page && page.title.includes(APP_NAME) && page.pages >= 9) break;
      await new Promise(r => setTimeout(r, 500));
    }
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    const ok = !!page && page.title.includes(APP_NAME) && page.pages >= 9 && page.brand === true && health?.ok === true && health?.version === APP_VERSION && health?.capabilities?.luts === true;
    logLine(`SMOKE ${ok ? 'PASS' : 'FAIL'}: ${JSON.stringify({ app: APP_NAME, expectedVersion: APP_VERSION, page, health: { ok: health?.ok, version: health?.version, dataDir: health?.dataDir, luts: health?.capabilities?.luts } })}`);
    quitting = true; stopServer();
    setTimeout(() => app.exit(ok ? 0 : 1), 600);
  } catch (err) {
    logLine(`SMOKE FAIL: ${(err && err.stack) || err}`);
    quitting = true; stopServer();
    app.exit(1);
  }
}

if (SMOKE || app.requestSingleInstanceLock()) {
  app.setName(APP_NAME);
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

  app.whenReady().then(async () => {
    createMainWindow();
    try {
      baseUrl = await startServer();
      await mainWindow.loadURL(baseUrl);
      if (SMOKE) await runSmokeTest();
    } catch (err) {
      logLine(`Startup failed: ${(err && err.stack) || err}`);
      if (SMOKE) { quitting = true; stopServer(); app.exit(1); return; }
      dialog.showErrorBox(`${APP_NAME} could not start`, `${(err && err.message) || err}\n\nLog file: ${path.join(app.getPath('userData'), 'data', 'logs', 'desktop.log')}`);
      quitting = true; stopServer(); app.quit();
    }
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin' || SMOKE) app.quit(); });
  app.on('before-quit', () => { quitting = true; stopServer(); try { if (logStream) logStream.end(); } catch { /* ignore */ } });
} else {
  app.quit();
}
