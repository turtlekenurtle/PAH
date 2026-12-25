#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename,
  rm, writeFile
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const command = process.argv[2];
const args = process.argv.slice(3);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageInfo = JSON.parse(await readFile(path.join(scriptDir, '../../package.json'), 'utf8'));
const dbRelative = '.patreon-dl/db.sqlite';
const excludedComponents = new Set(['log', 'logs', 'tmp', 'temp', 'cache', '.cache', 'browser-profile', 'browser-profiles', 'oauth-tokens']);

function fail(message) { throw new Error(message); }
function within(root, candidate) { return candidate === root || candidate.startsWith(root + path.sep); }
async function regularFile(filename) {
  const info = await lstat(filename);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) fail('unsafe_file');
  return info;
}
async function listFiles(root, current = root, excludeDatabase = true) {
  const entries = (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  const result = [];
  for (const entry of entries) {
    const full = path.join(current, entry.name);
    const relative = path.relative(root, full).split(path.sep).join('/');
    const components = relative.split('/');
    if (components.some(component => excludedComponents.has(component)) ||
        components.some(component => component === '.env' || component.startsWith('.env.')) ||
        ['patreon-cookie', 'patreon-oauth-client.json'].includes(entry.name)) continue;
    if (excludeDatabase && (relative === dbRelative || /^\.patreon-dl\/db\.sqlite-(?:wal|shm|journal)$/.test(relative))) continue;
    const info = await lstat(full);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)) fail('unsafe_file');
    if (info.isDirectory()) result.push(...await listFiles(root, full, excludeDatabase));
    else if (info.isFile()) result.push(relative);
    else fail('unsafe_file');
  }
  return result;
}
async function copyTree(source, destination, excludeDatabase = true) {
  const files = await listFiles(source, source, excludeDatabase);
  await mkdir(destination, { recursive: true, mode: 0o700 });
  for (const relative of files) {
    const from = path.join(source, relative);
    const to = path.join(destination, relative);
    await mkdir(path.dirname(to), { recursive: true, mode: 0o700 });
    await regularFile(from);
    await copyFile(from, to);
  }
  return files;
}
async function sha256(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename, { highWaterMark: 1024 * 1024 })) hash.update(chunk);
  return hash.digest('hex');
}
function dbIntegrity(filename) {
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') fail('database_integrity_failed');
    let schemaVersion = null;
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='env'").get()) {
      schemaVersion = db.prepare('SELECT value FROM env WHERE env_key = ?').get('db_schema_version')?.value ?? null;
    }
    return { integrity, schemaVersion };
  }
  finally { db.close(); }
}

async function inventory(root) {
  const files = await listFiles(root);
  const db = path.join(root, dbRelative);
  await regularFile(db);
  files.push(dbRelative);
  files.sort();
  const manifestFiles = [];
  for (const relativePath of files) {
    const filename = path.join(root, relativePath);
    const info = await regularFile(filename);
    manifestFiles.push({ path: relativePath, size: info.size, sha256: await sha256(filename) });
  }
  return manifestFiles;
}

export async function backup(sourceArg, destinationArg) {
  if (!sourceArg || !destinationArg) fail('usage: backup <archive-directory> <new-backup-directory>');
  const requestedSource = path.resolve(sourceArg);
  const requestedInfo = await lstat(requestedSource);
  if (!requestedInfo.isDirectory() || requestedInfo.isSymbolicLink()) fail('unsafe_archive');
  const source = await realpath(requestedSource);
  if (source !== requestedSource) fail('unsafe_archive');
  const destination = path.resolve(destinationArg);
  if (within(source, destination) || within(destination, source)) fail('overlapping_paths');
  try { await lstat(destination); fail('backup_destination_exists'); }
  catch (error) { if (error?.code !== 'ENOENT') throw error; }
  const parent = await realpath(path.dirname(destination));
  if (parent !== path.dirname(destination)) fail('unsafe_destination_parent');
  const stage = await mkdtemp(path.join(parent, '.pah-backup-stage-'));
  let opened;
  try {
    const databasePath = path.join(source, dbRelative);
    await regularFile(databasePath);
    await copyTree(source, path.join(stage, 'archive'));
    opened = new Database(databasePath, { readonly: true, fileMustExist: true });
    const dbPath = path.join(stage, 'archive', dbRelative);
    await mkdir(path.dirname(dbPath), { recursive: true, mode: 0o700 });
    await opened.backup(dbPath);
    opened.close(); opened = undefined;
    const database = dbIntegrity(dbPath);
    const files = await inventory(path.join(stage, 'archive'));
    const manifest = {
      format: 'pah-archive-backup-v1',
      createdAt: new Date().toISOString(),
      applicationVersion: packageInfo.version,
      databaseSchemaVersion: database.schemaVersion,
      files
    };
    await writeFile(path.join(stage, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(stage, destination);
  }
  catch (error) {
    opened?.close();
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
  console.log(`Backup completed: ${path.basename(destination)} (${packageInfo.version}, database ${dbIntegrity(path.join(destination, 'archive', dbRelative)).schemaVersion ?? 'unknown'})`);
}

export async function verify(backupArg) {
  if (!backupArg) fail('usage: verify <backup-directory>');
  const requestedRoot = path.resolve(backupArg);
  const requestedInfo = await lstat(requestedRoot);
  if (!requestedInfo.isDirectory() || requestedInfo.isSymbolicLink()) fail('unsafe_backup');
  const root = await realpath(requestedRoot);
  if (root !== requestedRoot) fail('unsafe_backup');
  const manifestPath = path.join(root, 'manifest.json');
  await regularFile(manifestPath);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.format !== 'pah-archive-backup-v1' || !Array.isArray(manifest.files)) fail('manifest_invalid');
  const expected = new Set();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || path.posix.isAbsolute(entry.path) || entry.path.split('/').some(part => !part || part === '.' || part === '..')) fail('manifest_invalid');
    const filename = path.join(root, 'archive', ...entry.path.split('/'));
    if (!within(path.join(root, 'archive'), filename)) fail('manifest_invalid');
    const info = await regularFile(filename);
    if (info.size !== entry.size || await sha256(filename) !== entry.sha256) fail('backup_hash_mismatch');
    expected.add(entry.path);
  }
  const found = new Set((await inventory(path.join(root, 'archive'))).map(entry => entry.path));
  assert.deepEqual([...found].sort(), [...expected].sort(), 'backup file inventory mismatch');
  const database = dbIntegrity(path.join(root, 'archive', dbRelative));
  if (manifest.databaseSchemaVersion !== database.schemaVersion) fail('database_schema_mismatch');
  console.log(`Backup verified: ${manifest.files.length} files; SQLite integrity ${database.integrity}; application ${manifest.applicationVersion}`);
}

export async function restore(backupArg, destinationArg) {
  if (!backupArg || !destinationArg) fail('usage: restore <backup-directory> <new-staging-directory>');
  await verify(backupArg);
  const backupRoot = await realpath(path.resolve(backupArg));
  const destination = path.resolve(destinationArg);
  const parent = await realpath(path.dirname(destination));
  if (parent !== path.dirname(destination)) fail('unsafe_destination_parent');
  try { await lstat(destination); fail('restore_destination_exists'); }
  catch (error) { if (error?.code !== 'ENOENT') throw error; }
  const stage = await mkdtemp(path.join(parent, '.pah-restore-stage-'));
  try {
    await copyTree(path.join(backupRoot, 'archive'), path.join(stage, 'archive'), false);
    const database = dbIntegrity(path.join(stage, 'archive', dbRelative));
    await rename(path.join(stage, 'archive'), destination);
    await rm(stage, { recursive: true, force: true });
    console.log(`Restore staged: ${path.basename(destination)}; SQLite integrity ${database.integrity}. Live archives are never replaced.`);
  }
  catch (error) { await rm(stage, { recursive: true, force: true }); throw error; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (command === 'backup') await backup(...args);
    else if (command === 'verify') await verify(...args);
    else if (command === 'restore') await restore(...args);
    else fail('usage: archive-backup.mjs <backup|verify|restore> ...');
  }
  catch (error) {
    const code = typeof error?.message === 'string' && /^[a-z_]+$/.test(error.message) ? error.message : 'operation_failed';
    console.error(`Archive backup operation failed [${code}]`);
    process.exitCode = 1;
  }
}
