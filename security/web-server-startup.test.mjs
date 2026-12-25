import assert from 'node:assert/strict';
import { test } from 'node:test';
import BetterSqlite3 from 'better-sqlite3';
import { linkSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initializeArchiveDatabase, prepareArchiveDatabasePath, webServerStartDiagnosticCode } from '../dist/browse/server/WebServer.js';

const Database = BetterSqlite3;

function tempRoot(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-web-start-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('archive initialization creates a new empty database through the existing SQLite initializer', async t => {
  const root = tempRoot(t);
  const dbFile = path.join(root, '.patreon-dl', 'db.sqlite');
  const { db } = await initializeArchiveDatabase(root);
  assert.equal(lstatSync(dbFile).isFile(), true);
  assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok');
  assert.ok(db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='content'"));
  db.close();
});

test('archive initialization preserves an existing database and runs its migrations', async t => {
  const root = tempRoot(t);
  mkdirSync(path.join(root, '.patreon-dl'));
  const dbFile = path.join(root, '.patreon-dl', 'db.sqlite');
  const original = new Database(dbFile);
  original.exec('CREATE TABLE preserve_me (value TEXT NOT NULL); INSERT INTO preserve_me VALUES (\'existing archive\')');
  original.close();
  const { db } = await initializeArchiveDatabase(root);
  assert.equal(db.get('SELECT value FROM preserve_me').value, 'existing archive');
  assert.ok(db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='content'"));
  assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok');
  db.close();
});

test('archive database initialization rejects symlinked roots and internal paths', t => {
  const root = tempRoot(t);
  const outside = path.join(root, 'outside');
  mkdirSync(outside);
  const linkedRoot = path.join(root, 'linked-root');
  symlinkSync(outside, linkedRoot);
  assert.throws(() => prepareArchiveDatabasePath(linkedRoot), error => error.diagnosticCode === 'archive_path_unsafe');

  const archive = path.join(root, 'archive');
  mkdirSync(archive);
  const internalTarget = path.join(root, 'target');
  mkdirSync(internalTarget);
  symlinkSync(internalTarget, path.join(archive, '.patreon-dl'));
  assert.throws(() => prepareArchiveDatabasePath(archive), error => error.diagnosticCode === 'archive_path_unsafe');
  assert.equal(lstatSync(internalTarget).isDirectory(), true);
});

test('archive database initialization rejects symlink and hard-linked database files', t => {
  const root = tempRoot(t);
  const outside = path.join(root, 'outside.sqlite');
  writeFileSync(outside, 'must not be opened');
  const symlinkArchive = path.join(root, 'symlink-archive');
  mkdirSync(path.join(symlinkArchive, '.patreon-dl'), { recursive: true });
  symlinkSync(outside, path.join(symlinkArchive, '.patreon-dl', 'db.sqlite'));
  assert.throws(() => prepareArchiveDatabasePath(symlinkArchive), error => error.diagnosticCode === 'archive_path_unsafe');

  const hardlinkArchive = path.join(root, 'hardlink-archive');
  mkdirSync(path.join(hardlinkArchive, '.patreon-dl'), { recursive: true });
  linkSync(outside, path.join(hardlinkArchive, '.patreon-dl', 'db.sqlite'));
  assert.throws(() => prepareArchiveDatabasePath(hardlinkArchive), error => error.diagnosticCode === 'archive_path_unsafe');
});

test('startup error classification exposes fixed diagnostics and hides path and SQLite details', async t => {
  const root = tempRoot(t);
  const blockedPath = path.join(root, '.patreon-dl');
  writeFileSync(blockedPath, 'not a directory');
  await assert.rejects(initializeArchiveDatabase(root), error => {
    assert.equal(error.diagnosticCode, 'archive_path_unsafe');
    assert.doesNotMatch(error.message, new RegExp(root));
    assert.equal(webServerStartDiagnosticCode(error), 'archive_path_unsafe');
    return true;
  });
  assert.equal(webServerStartDiagnosticCode(new Error('sqlite path /private/archive')), 'web_server_start_failed');
});

test('database initialization failures return a fixed code without raw SQLite details', async t => {
  const root = tempRoot(t);
  mkdirSync(path.join(root, '.patreon-dl'));
  writeFileSync(path.join(root, '.patreon-dl', 'db.sqlite'), 'not sqlite');
  await assert.rejects(initializeArchiveDatabase(root), error => {
    assert.equal(error.diagnosticCode, 'archive_database_initialization_failed');
    assert.equal(error.message, 'archive_database_initialization_failed');
    return true;
  });
});
