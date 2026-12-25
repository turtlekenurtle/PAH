import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import DB from '../dist/browse/db/index.js';
import { WebServer } from '../dist/browse/server/WebServer.js';
import { DownloadJobManager } from '../dist/browse/jobs/DownloadJobManager.js';

test('download manager HTTP endpoints expose durable jobs, storage, cancel, and retry safely', async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-download-http-'));
  mkdirSync(path.join(root, '.patreon-dl'), { mode: 0o700 });
  const db = await DB.getInstance(path.join(root, '.patreon-dl', 'db.sqlite'));
  db.close();
  let calls = 0;
  const manager = new DownloadJobManager({ executor: async () => {
    calls++;
    if (calls === 1) throw new Error('synthetic-secret');
    return 'preview';
  } });
  const server = new WebServer({ dataDir: root, downloadJobManager: manager });
  t.after(async () => { await server.stop(); rmSync(root, { recursive: true, force: true }); });
  await server.start();
  const base = `http://127.0.0.1:${server.getConfig().port}`;
  const request = (route, options = {}) => fetch(`${base}${route}`, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Origin: base, ...(options.headers ?? {}) }
  });
  const usage = await request('/api/download-jobs/storage');
  assert.equal(usage.status, 200);
  assert.ok((await usage.json()).bytes > 0);
  const submit = await request('/api/download-jobs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'https://www.patreon.com/creator/posts?secret=fixture' })
  });
  assert.equal(submit.status, 202);
  const job = (await submit.json()).job;
  assert.doesNotMatch(JSON.stringify(job), /fixture/);
  for (let i = 0; i < 100 && manager.get(job.id)?.state !== 'failed'; i++) await new Promise(r => setTimeout(r, 5));
  const failed = await request('/api/download-jobs');
  assert.equal((await failed.json()).jobs[0].state, 'failed');
  const retry = await request(`/api/download-jobs/${job.id}/retry`, { method: 'POST' });
  assert.equal(retry.status, 202);
  for (let i = 0; i < 100 && manager.get(job.id)?.state !== 'completed'; i++) await new Promise(r => setTimeout(r, 5));
  const listed = await request('/api/download-jobs');
  const completed = (await listed.json()).jobs[0];
  assert.equal(completed.retrieval, 'preview_only');
  assert.match(completed.message, /Preview-only/);
  const duplicate = await request('/api/download-jobs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'https://www.patreon.com/creator/posts' })
  });
  assert.equal(duplicate.status, 202);
  const duplicateJob = (await duplicate.json()).job;
  const cancel = await request(`/api/download-jobs/${duplicateJob.id}/cancel`, { method: 'POST' });
  assert.ok([200, 202].includes(cancel.status));
  await manager.waitForIdle();
  assert.equal(manager.get(job.id).state, 'completed');
});
