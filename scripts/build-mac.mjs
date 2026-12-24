#!/usr/bin/env node
// Builds the macOS DMG installers with electron-builder.
// - With Apple Developer ID credentials (CSC_LINK / CSC_NAME or a local keychain identity), electron-builder signs
//   with that certificate and notarizes when Apple notarization credentials are present.
// - Without a Developer ID certificate the whole app bundle is signed ad-hoc. An unsigned arm64 Electron app fails
//   Gatekeeper with "is damaged and can't be opened" once it carries the download quarantine flag.
// - The same node_modules tree is packaged into both the arm64 and the x64 DMG. Native engine dependencies must
//   therefore carry both architectures: ffmpeg-static gets a universal (arm64 + x86_64) binary and sharp gets both
//   @img/sharp-darwin-arm64 and @img/sharp-darwin-x64 packages. Without this, the Intel app fails on launch with
//   "Could not load the sharp module using the darwin-x64 runtime".
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
if (!fs.existsSync(cli)) {
  console.error('electron-builder is not installed. Run npm ci first.');
  process.exit(1);
}

function run(cmd, args) {
  const res = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (${res.status}): ${res.stderr || res.stdout || res.error?.message || ''}`);
  }
  return res.stdout || '';
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`GET ${url} failed with HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) throw new Error(`GET ${url} returned only ${buf.length} bytes`);
  fs.writeFileSync(dest, buf);
}

// ffmpeg-static ships only the host architecture. Merge in the other slice so both DMGs contain one universal binary.
async function ensureUniversalFfmpeg() {
  const ffmpegDir = path.join(root, 'node_modules', 'ffmpeg-static');
  const ffmpegFile = path.join(ffmpegDir, 'ffmpeg');
  if (!fs.existsSync(ffmpegFile)) throw new Error('ffmpeg-static binary is missing. Run npm ci first.');
  const have = run('lipo', ['-archs', ffmpegFile]).trim().split(/\s+/).filter(Boolean);
  const missing = ['arm64', 'x86_64'].filter((a) => !have.includes(a));
  if (missing.length === 0) {
    console.log(`ffmpeg-static already universal (${have.join(' ')}).`);
    return;
  }
  const meta = JSON.parse(fs.readFileSync(path.join(ffmpegDir, 'package.json'), 'utf8'))['ffmpeg-static'];
  const release = process.env[meta['binary-release-tag-env-var']] || meta['binary-release-tag'];
  const baseUrl = (process.env[meta['binaries-url-env-var']] || 'https://github.com/eugeneware/ffmpeg-static/releases/download').replace(/\/+$/, '');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-universal-'));
  try {
    const slices = [];
    if (have.length === 1) {
      slices.push(ffmpegFile);
    } else {
      for (const arch of have) {
        const out = path.join(tmp, `ffmpeg-${arch}`);
        run('lipo', ['-thin', arch, ffmpegFile, '-output', out]);
        slices.push(out);
      }
    }
    for (const arch of missing) {
      const gz = path.join(tmp, `ffmpeg-darwin-${arch}.gz`);
      await download(`${baseUrl}/${release}/ffmpeg-darwin-${arch}.gz`, gz);
      const out = path.join(tmp, `ffmpeg-${arch}`);
      fs.writeFileSync(out, zlib.gunzipSync(fs.readFileSync(gz)));
      fs.chmodSync(out, 0o755);
      run('lipo', ['-archs', out]);
      slices.push(out);
    }
    const merged = path.join(tmp, 'ffmpeg-universal');
    run('lipo', ['-create', ...slices, '-output', merged]);
    fs.chmodSync(merged, 0o755);
    fs.copyFileSync(merged, ffmpegFile);
    fs.chmodSync(ffmpegFile, 0o755);
    console.log(`Built universal ffmpeg-static binary: ${run('lipo', ['-archs', ffmpegFile]).trim()}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// sharp loads @img/sharp-darwin-<arch> at runtime. npm ci on an Apple Silicon runner installs only the arm64 one,
// so fetch the x64 package and its libvips library from npm (versions pinned in package-lock.json).
async function ensureSharpDarwinPackages() {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  for (const name of ['sharp-darwin-arm64', 'sharp-libvips-darwin-arm64', 'sharp-darwin-x64', 'sharp-libvips-darwin-x64']) {
    const version = lock.packages?.[`node_modules/@img/${name}`]?.version;
    if (!version) throw new Error(`package-lock.json has no entry for @img/${name}`);
    const dest = path.join(root, 'node_modules', '@img', name);
    if (fs.existsSync(path.join(dest, 'package.json'))) continue;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sharp-pkg-'));
    try {
      const tgz = path.join(tmp, `${name}.tgz`);
      await download(`https://registry.npmjs.org/@img/${name}/-/${name}-${version}.tgz`, tgz);
      fs.mkdirSync(dest, { recursive: true });
      run('tar', ['-xzf', tgz, '-C', dest, '--strip-components=1']);
      if (!fs.existsSync(path.join(dest, 'package.json'))) throw new Error(`Extracted @img/${name} has no package.json`);
      console.log(`Added @img/${name}@${version} for the cross-architecture DMG.`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}

function hasDeveloperIdIdentity() {
  if (process.env.CSC_LINK || process.env.CSC_NAME) return true;
  if (process.platform !== 'darwin') return false;
  const res = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  return res.status === 0 && /Developer ID Application/.test(res.stdout || '');
}

if (process.platform === 'darwin') {
  await ensureUniversalFfmpeg();
  await ensureSharpDarwinPackages();
} else {
  console.warn('Not running on macOS: skipping universal ffmpeg and cross-architecture sharp staging.');
}

const args = [cli, '--mac', '--publish', 'never', ...process.argv.slice(2)];
if (hasDeveloperIdIdentity()) {
  console.log('Developer ID Application identity found: electron-builder will sign with it (and notarize when Apple notarization credentials are set).');
} else {
  console.log('No Developer ID Application identity found: signing the app bundle ad-hoc (not notarized).');
  args.push('-c.mac.identity=-');
}

const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: process.env });
process.exit(result.status ?? 1);
