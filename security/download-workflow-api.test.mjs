import assert from 'node:assert/strict';
import { test } from 'node:test';
import AccountAPIRequestHandler from '../dist/browse/server/handler/AccountAPIRequestHandler.js';
import DownloadJobsAPIRequestHandler from '../dist/browse/server/handler/DownloadJobsAPIRequestHandler.js';
import { ProtectedCredentialAccountProvider } from '../dist/browse/auth/AccountConnectionProvider.js';
import { DownloadJobManager } from '../dist/browse/jobs/DownloadJobManager.js';

function response() {
  return {
    code: 200,
    body: undefined,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    sendStatus(code) { this.code = code; return this; }
  };
}

test('account API returns status only and connects through protected provider', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async () => ({ authorized: true })
  });
  const handler = new AccountAPIRequestHandler(provider);
  const initial = response();
  handler.getStatus({}, initial);
  assert.equal(initial.body.state, 'not_connected');

  const connected = response();
  await handler.connect({}, connected);
  assert.equal(connected.body.state, 'connected');
  assert.doesNotMatch(JSON.stringify(connected.body), /synthetic-account-secret/);
});

test('download API rejects invalid targets and returns safe queue state', () => {
  const manager = new DownloadJobManager({
    executor: (_target, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('synthetic abort')), { once: true });
    })
  });
  const handler = new DownloadJobsAPIRequestHandler(manager);
  const bad = response();
  handler.submit({ is: () => 'application/json', body: { target: 'https://evil.example/' } }, bad);
  assert.equal(bad.code, 400);

  const good = response();
  handler.submit({
    is: () => 'application/json',
    body: { target: 'https://www.patreon.com/creator/posts?token=synthetic-url-secret' }
  }, good);
  assert.equal(good.code, 202);
  assert.equal(good.body.job.state, 'running');
  assert.doesNotMatch(JSON.stringify(good.body), /synthetic-url-secret/);

  const list = response();
  handler.list({}, list);
  assert.equal(list.body.jobs.length, 1);
  assert.equal(list.body.jobs[0].target, 'https://www.patreon.com/creator/posts');

  const cancelled = response();
  handler.cancel({ params: { id: good.body.job.id } }, cancelled);
  assert.equal(cancelled.body.job.state, 'cancelling');
});

test('download API rejects non-JSON submission and reports missing cancellation target', () => {
  const manager = new DownloadJobManager({ executor: async () => {} });
  const handler = new DownloadJobsAPIRequestHandler(manager);
  const contentType = response();
  handler.submit({ is: () => false }, contentType);
  assert.equal(contentType.code, 415);

  const missing = response();
  handler.cancel({ params: { id: 'missing-job' } }, missing);
  assert.equal(missing.code, 404);
});

test('account API converts provider failures to a safe unavailable status', async () => {
  const handler = new AccountAPIRequestHandler({
    getStatus: () => ({ state: 'not_connected', checkedAt: null, expiresAt: null }),
    connect: async () => { throw new Error('synthetic credential detail'); },
    withAuthorizedCredential: async () => undefined
  });
  const result = response();
  await handler.connect({}, result);
  assert.equal(result.code, 503);
  assert.deepEqual(result.body, {
    state: 'unavailable',
    checkedAt: null,
    expiresAt: null
  });
  assert.doesNotMatch(JSON.stringify(result.body), /synthetic credential detail/);
});
