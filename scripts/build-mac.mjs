#!/usr/bin/env node
// Builds the macOS DMG installers with electron-builder.
// - With Apple Developer ID credentials (CSC_LINK / CSC_NAME or a local keychain identity), electron-builder signs
//   with that certificate and notarizes when Apple notarization credentials are present.
// - Without a Developer ID certificate the whole app bundle is signed ad-hoc. An unsigned arm64 Electron app fails
//   Gatekeeper with "is damaged and can't be opened" once it carries the download quarantine flag.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
if (!fs.existsSync(cli)) {
  console.error('electron-builder is not installed. Run npm ci first.');
  process.exit(1);
}

function hasDeveloperIdIdentity() {
  if (process.env.CSC_LINK || process.env.CSC_NAME) return true;
  if (process.platform !== 'darwin') return false;
  const res = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  return res.status === 0 && /Developer ID Application/.test(res.stdout || '');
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
