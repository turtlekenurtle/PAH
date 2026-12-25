import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  DownloadJobManager,
  DownloadJobManagerError
} from '../dist/browse/jobs/DownloadJobManager.js';
import { DownloadJobStore } from '../dist/browse/jobs/DownloadJobStore.js';

const target = 'https://www.patreon.com/creator/posts';

async function until(predicate) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.fail('condition did not become true');
}

test('job manager validates supported Patreon targets', () => {
  const manager = new DownloadJobManager({ executor: async () => {} });
  assert.throws(() => manager.submit('http://www.patreon.com/creator/posts'), DownloadJobManagerError);
  assert.throws(() => manager.submit('https://evil.example/creator/posts'), DownloadJobManagerError);
  assert.throws(() => manager.submit('https://user@www.patreon.com/creator/posts'), DownloadJobManagerError);
  assert.throws(() => manager.submit('not a URL'), DownloadJobManagerError);
  assert.throws(() => manager.submit('x'.repeat(2049)), DownloadJobManagerError);
});

test('job manager completes and reports bounded progress', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const manager = new DownloadJobManager({
    executor: async (_target, context) => {
      context.reportProgress(55, 'Synthetic progress');
      context.reportProgress(200, `secret\n${'m'.repeat(150)}`);
      context.reportProgress(1, 'regression');
      await gate;
    }
  });
  const job = manager.submit(`${target}?private=synthetic-secret`);
  assert.equal(job.target, target);
  assert.doesNotMatch(JSON.stringify(job), /synthetic-secret/);
  await until(() => manager.get(job.id)?.progress === 99);
  const progress = manager.get(job.id);
  assert.equal(progress.progress, 99);
  assert.equal(progress.message.length, 120);
  assert.doesNotMatch(progress.message, /\n/);
  release();
  await until(() => manager.get(job.id)?.state === 'completed');
  const completed = manager.get(job.id);
  assert.equal(completed.progress, 100);
  assert.equal(completed.message, 'Download ended; archive media outcome was not verified');
  assert.equal(completed.retrieval, 'unverified');
});

test('persistent jobs recover interrupted work and retain bounded retry metadata', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-job-store-'));
  const file = path.join(root, 'jobs.sqlite');
  const db = new Database(file); db.close();
  let calls = 0;
  try {
    const store = new DownloadJobStore(file);
    const manager = new DownloadJobManager({ store, executor: async () => {
      calls++;
      if (calls === 1) throw new Error('synthetic failure');
      return 'preview';
    } });
    const job = manager.submit(target);
    await until(() => manager.get(job.id)?.state === 'failed');
    assert.equal(manager.retry(job.id).state, 'running');
    await until(() => manager.get(job.id)?.state === 'completed');
    manager.close();
    const reopened = new DownloadJobStore(file);
    const restored = new DownloadJobManager({ store: reopened, executor: async () => new Promise(() => {}) });
    assert.equal(restored.get(job.id).attempt, 1);
    assert.equal(restored.get(job.id).retrieval, 'preview_only');
    restored.close();
    const interruptedStore = new DownloadJobStore(file);
    interruptedStore.save({
      id: 'synthetic-interrupted', target, state: 'running', progress: 40,
      message: 'Downloading', retrieval: 'preview', attempt: 0,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    }, target, 0);
    interruptedStore.close();
    const recoveredStore = new DownloadJobStore(file);
    const recovered = new DownloadJobManager({ store: recoveredStore, executor: async () => 'preview' });
    assert.equal(recovered.get('synthetic-interrupted').state, 'failed');
    assert.match(recovered.get('synthetic-interrupted').message, /restart/i);
    recovered.close();
  }
  finally { rmSync(root, { recursive: true, force: true }); }
});

test('job completion records verified outcome and real archive metrics without guessing progress', async () => {
  const manager = new DownloadJobManager({ executor: async (_target, context) => {
    context.reportProgress(null, '2 of 3 discovered files completed', {
      filesDiscovered: 3, filesCompleted: 2, filesFailed: 1, filesSkipped: 0,
      completedBytes: 2048, elapsedMs: 1200, transferRateBytesPerSecond: 500,
      averageBytesPerSecond: 1000, estimatedRemainingSeconds: null
    });
    return {
      retrieval: 'partial',
      metrics: {
        filesDiscovered: 3, filesCompleted: 2, filesFailed: 1, filesSkipped: 0,
        completedBytes: 2048, elapsedMs: 1200, transferRateBytesPerSecond: null,
        averageBytesPerSecond: 1706.67, estimatedRemainingSeconds: null
      }
    };
  } });
  const job = manager.submit(target);
  await until(() => manager.get(job.id)?.state === 'failed');
  const result = manager.get(job.id);
  assert.equal(result.progress, null);
  assert.equal(result.retrieval, 'partial');
  assert.equal(result.filesDiscovered, 3);
  assert.equal(result.filesCompleted, 2);
  assert.equal(result.filesFailed, 1);
  assert.equal(result.completedBytes, 2048);
  assert.equal(result.estimatedRemainingSeconds, null);
});

test('job store migrates an older archive table and bounds persistent history', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-job-migration-'));
  const file = path.join(root, 'existing-archive.sqlite');
  const db = new Database(file);
  db.exec(`CREATE TABLE pah_download_jobs (
    id TEXT PRIMARY KEY, target TEXT NOT NULL, state TEXT NOT NULL,
    progress INTEGER NOT NULL, message TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  db.prepare(`INSERT INTO pah_download_jobs VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run('old-job', target, 'completed', 100, 'Done', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z');
  db.close();
  try {
    const store = new DownloadJobStore(file);
    assert.equal(store.load()[0].target_url, target);
    assert.equal(store.load()[0].retrieval, 'preview');
    const schema = new Database(file, { readonly: true });
    assert.equal(schema.pragma('integrity_check', { simple: true }), 'ok');
    schema.close();

    const legacyManager = new DownloadJobManager({ store, executor: async () => undefined });
    assert.equal(legacyManager.get('old-job').retrieval, 'preview');
    assert.equal(legacyManager.get('old-job').newlyDownloadedBytes, null);
    assert.equal(legacyManager.get('old-job').mediaCounters, null);
    legacyManager.close();

    const boundedStore = new DownloadJobStore(file);
    for (let index = 0; index < 505; index++) {
      const createdAt = new Date(Date.UTC(2021, 0, 1, 0, 0, index)).toISOString();
      boundedStore.save({
        id: `job-${index}`, target, state: 'completed', progress: 100,
        message: 'Done', retrieval: 'preview', attempt: 0,
        createdAt, updatedAt: createdAt
      }, target, 0);
    }
    assert.equal(boundedStore.load().length, 500);
    boundedStore.close();
  }
  finally { rmSync(root, { recursive: true, force: true }); }
});

test('up-to-date outcome and separated byte metrics persist across restart', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-job-metrics-'));
  const file = path.join(root, 'jobs.sqlite');
  const db = new Database(file); db.close();
  try {
    const store = new DownloadJobStore(file);
    const manager = new DownloadJobManager({ store, executor: async () => ({
      retrieval: 'up_to_date',
      metrics: {
        filesDiscovered: 0, filesCompleted: 0, filesFailed: 0, filesSkipped: 0,
        newlyDownloadedBytes: 0, existingVerifiedBytes: 123456,
        networkTransferredBytes: null, newlyCompletedFiles: 0, existingVerifiedFiles: 3,
        mediaCounters: { galleryImages: 0, attachments: 0, videos: 0, audio: 0, thumbnails: 0, campaignAssets: 0, metadataRecords: 1 },
        completedBytes: 123456, elapsedMs: 300, transferRateBytesPerSecond: null,
        averageBytesPerSecond: null, jobWideAverageBytesPerSecond: 411.5, estimatedRemainingSeconds: null
      }
    }) });
    const job = manager.submit(target);
    await until(() => manager.get(job.id)?.state === 'completed');
    manager.close();

    const restored = new DownloadJobManager({ store: new DownloadJobStore(file), executor: async () => undefined });
    assert.equal(restored.get(job.id).retrieval, 'up_to_date');
    assert.equal(restored.get(job.id).newlyDownloadedBytes, 0);
    assert.equal(restored.get(job.id).existingVerifiedBytes, 123456);
    assert.equal(restored.get(job.id).networkTransferredBytes, null);
    assert.equal(restored.get(job.id).jobWideAverageBytesPerSecond, 411.5);
    assert.equal(restored.get(job.id).mediaCounters.galleryImages, 0);
    assert.equal(restored.get(job.id).mediaCounters.metadataRecords, 1);
    restored.close();
  }
  finally { rmSync(root, { recursive: true, force: true }); }
});

test('persistent jobs omit executor secrets and cancellation wins a late completion', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-job-secret-'));
  const file = path.join(root, 'jobs.sqlite');
  const db = new Database(file); db.close();
  let complete;
  const secret = 'synthetic-credential-never-store';
  const manager = new DownloadJobManager({
    store: new DownloadJobStore(file),
    executor: async () => new Promise(resolve => { complete = resolve; })
  });
  try {
    const job = manager.submit(target);
    await until(() => typeof complete === 'function');
    manager.cancel(job.id);
    complete('credentialed_attempt');
    await manager.waitForIdle();
    assert.equal(manager.get(job.id).state, 'cancelled');
    manager.close();
    const persisted = new Database(file, { readonly: true });
    const serialized = JSON.stringify(persisted.prepare('SELECT * FROM pah_download_jobs').all());
    assert.doesNotMatch(serialized, new RegExp(secret));
    assert.equal(persisted.prepare('SELECT state FROM pah_download_jobs WHERE id=?').get(job.id).state, 'cancelled');
    persisted.close();
  }
  finally { rmSync(root, { recursive: true, force: true }); }
});

test('active duplicate targets are rejected and retries are capped', async () => {
  let calls = 0;
  const manager = new DownloadJobManager({ executor: async () => { calls++; throw new Error('fail'); } });
  const job = manager.submit(target);
  assert.throws(() => manager.submit(`${target}?ignored=1`), error => error.statusCode === 409);
  await until(() => manager.get(job.id)?.state === 'failed');
  for (let attempt = 0; attempt < 3; attempt++) {
    manager.retry(job.id);
    await until(() => manager.get(job.id)?.state === 'failed');
  }
  assert.throws(() => manager.retry(job.id), error => error.statusCode === 409);
});

test('job manager serializes work and cancels queued and running jobs', async () => {
  const manager = new DownloadJobManager({
    executor: (_target, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('synthetic abort')), { once: true });
    })
  });
  const first = manager.submit(target);
  const second = manager.submit('https://www.patreon.com/posts/synthetic-123');
  assert.equal(manager.get(first.id).state, 'running');
  assert.equal(manager.get(second.id).state, 'queued');
  assert.equal(manager.cancel(second.id).state, 'cancelled');
  assert.equal(manager.cancel(first.id).state, 'cancelling');
  await manager.waitForIdle();
  assert.equal(manager.get(first.id).state, 'cancelled');
  assert.equal(manager.get(second.id).state, 'cancelled');
});

test('queue limit rejects additional pending jobs', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const manager = new DownloadJobManager({
    maxQueued: 1,
    executor: async () => gate
  });
  manager.submit(target);
  const queued = manager.submit('https://www.patreon.com/posts/synthetic-123');
  assert.throws(
    () => manager.submit('https://www.patreon.com/posts/synthetic-456'),
    error => error instanceof DownloadJobManagerError && error.statusCode === 429
  );
  release();
  await until(() => manager.get(queued.id).state === 'completed');
});

test('job failures expose a generic safe message', async () => {
  const manager = new DownloadJobManager({
    executor: async () => { throw new Error('synthetic-account-secret'); }
  });
  const job = manager.submit(target);
  await until(() => manager.get(job.id).state === 'failed');
  assert.doesNotMatch(JSON.stringify(manager.get(job.id)), /synthetic-account-secret/);
  assert.match(manager.get(job.id).message, /trusted server diagnostics/);
});

test('display target never includes query or fragment values', () => {
  const manager = new DownloadJobManager({ executor: async () => new Promise(() => {}) });
  const job = manager.submit(`${target}?token=synthetic-secret#fragment`);
  assert.equal(job.target, target);
  manager.cancel(job.id);
});
