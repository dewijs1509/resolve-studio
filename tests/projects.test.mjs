// Unit tests for the project store: atomic saves, timestamped backups, restore and crash recovery.
// Uses a temporary project id inside data/ and removes every file it creates.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureDirs, writeProject, readProject, backupProject, listBackups, restoreBackup,
  deleteProject, listProjects, PROJECTS_DIR, BACKUPS_DIR,
} from '../server/projects.mjs';

const ID = `test_unit_${Date.now().toString(36)}`;
const projectFile = path.join(PROJECTS_DIR, `${ID}.json`);
const backupDir = path.join(BACKUPS_DIR, ID);
const cleanup = () => {
  for (const f of fs.existsSync(PROJECTS_DIR) ? fs.readdirSync(PROJECTS_DIR) : []) {
    if (f.startsWith(`${ID}.json`)) fs.rmSync(path.join(PROJECTS_DIR, f), { force: true });
  }
  fs.rmSync(backupDir, { recursive: true, force: true });
};

const baseProject = (name, extra = {}) => ({
  schemaVersion: 1, id: ID, name, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  settings: { width: 1920, height: 1080, fps: 24 }, tracks: [], media: [], clips: [], captions: [], markers: [],
  mixer: { strips: [], master: { faderDb: 0, muted: false, limiter: true }, busName: 'Main 1' }, ...extra,
});

test.before(() => { ensureDirs(); cleanup(); });
test.after(() => { cleanup(); });

test('writeProject saves atomically and stamps id + updatedAt', () => {
  const saved = writeProject(ID, baseProject('Version One'));
  assert.equal(saved.id, ID);
  assert.notEqual(saved.updatedAt, '2026-01-01T00:00:00.000Z');
  const onDisk = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  assert.equal(onDisk.name, 'Version One');
  assert.equal(fs.existsSync(`${projectFile}.tmp`), false);
  const listed = listProjects().find(p => p.id === ID);
  assert.ok(listed, 'project appears in listProjects');
  assert.equal(listed.name, 'Version One');
  assert.equal(readProject(ID).name, 'Version One');
});

test('autosave creates a backup of the previous version and forced backup adds a new one', async () => {
  assert.equal(listBackups(ID).length, 0);
  assert.equal(backupProject(ID, { force: true }).endsWith('.json'), true);
  const b1 = listBackups(ID);
  assert.equal(b1.length, 1);
  assert.equal(b1[0].name, 'Version One');

  writeProject(ID, baseProject('Version Two', { clips: [{ id: 'c1' }] }));
  assert.equal(listBackups(ID).length, 1, 'immediate rewrite is throttled; Version One is still kept');
  assert.equal(listBackups(ID).some(b => b.name === 'Version One'), true);

  // Age the newest backup beyond the throttle interval, then rewrite: the replaced version must be backed up.
  const dir = path.join(BACKUPS_DIR, ID);
  const old = new Date(Date.now() - 120000);
  for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), old, old);
  writeProject(ID, baseProject('Version Three', { clips: [{ id: 'c1' }, { id: 'c2' }] }));
  const b2 = listBackups(ID);
  assert.equal(b2.length, 2, 'replacing the file backs up the previous version');
  assert.deepEqual(b2.map(b => b.name).sort(), ['Version One', 'Version Two']);
  assert.equal(b2.find(b => b.name === 'Version Two').clipCount, 1);

  // Throttled non-forced backup does not add another file right away.
  const again = backupProject(ID);
  assert.equal(again, null);
  assert.equal(listBackups(ID).length, 2);

  await new Promise(r => setTimeout(r, 15));
  const forced = backupProject(ID, { force: true });
  assert.ok(forced && forced.endsWith('.json'));
  assert.equal(listBackups(ID).length, 3);
  assert.equal(listBackups(ID)[0].name, 'Version Three');
  assert.equal(listBackups(ID)[0].clipCount, 2);
  assert.ok(listBackups(ID)[0].size > 0);
});

test('restoreBackup brings back an older version and keeps the replaced state', () => {
  const backups = listBackups(ID);
  const v1 = backups.find(b => b.name === 'Version One');
  assert.ok(v1, 'Version One backup exists');
  const restored = restoreBackup(ID, v1.file);
  assert.equal(restored.name, 'Version One');
  assert.equal(readProject(ID).name, 'Version One');
  const after = listBackups(ID);
  assert.ok(after.length >= backups.length, 'replaced state kept as a new backup');
  assert.ok(after.some(b => b.name === 'Version Three'), 'Version Three is recoverable after restore');
  assert.ok(after.some(b => b.name === 'Version Two'), 'Version Two is still recoverable');
});

test('restoreBackup rejects path traversal and missing files', () => {
  assert.throws(() => restoreBackup(ID, '../evil.json'), (err) => err.status === 400);
  assert.throws(() => restoreBackup(ID, 'not_there.json'), (err) => err.status === 404);
  assert.throws(() => restoreBackup('nonexistent_id', 'v_x.json'), (err) => err.status === 404);
});

test('readProject recovers from a corrupt project file using the newest valid backup', async () => {
  writeProject(ID, baseProject('Good State', { markers: [{ id: 'm1' }] }));
  await new Promise(r => setTimeout(r, 10));
  const backup = backupProject(ID, { force: true });
  assert.ok(backup);
  fs.writeFileSync(projectFile, '{ "name": "Broken", "clips": [');
  const recovered = readProject(ID);
  assert.equal(recovered.name, 'Good State');
  assert.equal(recovered.markers.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(projectFile, 'utf8')).name, 'Good State', 'project file rewritten with recovered state');
  const corruptCopies = fs.readdirSync(PROJECTS_DIR).filter(f => f.startsWith(`${ID}.json.corrupt-`));
  assert.ok(corruptCopies.length >= 1, 'corrupt file kept for diagnosis');
});

test('deleteProject removes the project file', () => {
  assert.equal(deleteProject(ID), true);
  assert.equal(fs.existsSync(projectFile), false);
  assert.equal(readProject(ID), null);
  assert.equal(deleteProject(ID), false);
});
