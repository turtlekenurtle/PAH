import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createSyntheticArchive } from './fixtures/synthetic-archive.mjs';
import { backup as backupArchive, restore, verify } from './deployment/archive-backup.mjs';

test('synthetic archive backup verifies hashes and restores to a separate staging directory', async t => {
  const fixture = await createSyntheticArchive();
  const output = mkdtempSync(path.join(tmpdir(), 'pah-backup-drill-'));
  t.after(() => { fixture.cleanup(); rmSync(output, { recursive: true, force: true }); });
  const backup = path.join(output, 'backup-1');
  const restored = path.join(output, 'restored');
  const reference = fixture.readMedia('image.png');
  mkdirSync(path.join(fixture.root, 'logs'), { mode: 0o700 });
  mkdirSync(path.join(fixture.root, 'credentials'), { mode: 0o700 });
  writeFileSync(path.join(fixture.root, '.env'), 'synthetic secret marker');
  writeFileSync(path.join(fixture.root, 'logs/app.log'), 'synthetic log marker');
  writeFileSync(path.join(fixture.root, 'credentials/patreon-cookie'), 'synthetic credential marker');

  await backupArchive(fixture.root, backup);
  assert.equal(existsSync(path.join(backup, 'archive/.env')), false);
  assert.equal(existsSync(path.join(backup, 'archive/logs')), false);
  assert.equal(existsSync(path.join(backup, 'archive/credentials/patreon-cookie')), false);
  await verify(backup);
  await restore(backup, restored);
  assert.deepEqual(readFileSync(path.join(restored, 'media/image.png')), reference);

  const db = new Database(path.join(restored, '.patreon-dl/db.sqlite'), { readonly: true });
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM content WHERE content_type = ?').get('post').n, 5);
  db.close();

  await assert.rejects(backupArchive(fixture.root, backup), /backup_destination_exists/);
  assert.equal(existsSync(fixture.root), true);
});

test('backup verification detects byte changes and restore never overwrites a destination', async t => {
  const fixture = await createSyntheticArchive();
  const output = mkdtempSync(path.join(tmpdir(), 'pah-backup-negative-'));
  t.after(() => { fixture.cleanup(); rmSync(output, { recursive: true, force: true }); });
  const backup = path.join(output, 'backup');
  const restored = path.join(output, 'already-exists');
  await backupArchive(fixture.root, backup);
  writeFileSync(path.join(backup, 'archive/media/image.png'), 'changed');
  await assert.rejects(verify(backup), /backup_hash_mismatch/);
  writeFileSync(restored, 'keep');
  await assert.rejects(restore(backup, restored), /backup_hash_mismatch/);
  assert.equal(readFileSync(restored, 'utf8'), 'keep');
});

test('backup rejects symlinked archive entries and does not follow credential links', async t => {
  const fixture = await createSyntheticArchive();
  const output = mkdtempSync(path.join(tmpdir(), 'pah-backup-symlink-'));
  t.after(() => { fixture.cleanup(); rmSync(output, { recursive: true, force: true }); });
  symlinkSync(path.join(fixture.root, 'media/image.png'), path.join(fixture.root, 'media/linked.png'));
  await assert.rejects(backupArchive(fixture.root, path.join(output, 'backup')), /unsafe_file/);
  assert.equal(existsSync(path.join(output, 'backup')), false);
});
