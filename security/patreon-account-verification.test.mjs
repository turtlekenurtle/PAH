import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Downloader from '../dist/downloaders/Downloader.js';
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { createPatreonAccountConnection } from '../dist/browse/auth/PatreonAccountConnection.js';

async function verifyWithResponse(t, status, body, expected) {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-account-check-'));
  const cookieFile = path.join(root, 'synthetic-cookie');
  writeFileSync(cookieFile, 'synthetic=credential', { mode: 0o600 });
  chmodSync(cookieFile, 0o600);
  const previousCookie = process.env.PAH_COOKIE_FILE;
  const previousSystemd = process.env.CREDENTIALS_DIRECTORY;
  const previousDispatcher = getGlobalDispatcher();
  const agent = new MockAgent();
  agent.disableNetConnect();
  agent.get('https://www.patreon.com').intercept({ method: 'GET', path: /^\/api\/current_user/ })
    .reply(status, body, { headers: { 'content-type': 'application/json' } });
  setGlobalDispatcher(agent);
  delete process.env.CREDENTIALS_DIRECTORY;
  process.env.PAH_COOKIE_FILE = cookieFile;
  try {
    const provider = createPatreonAccountConnection();
    assert.equal((await provider.connect()).state, expected);
    agent.assertNoPendingInterceptors();
  }
  finally {
    if (previousCookie === undefined) delete process.env.PAH_COOKIE_FILE;
    else process.env.PAH_COOKIE_FILE = previousCookie;
    if (previousSystemd === undefined) delete process.env.CREDENTIALS_DIRECTORY;
    else process.env.CREDENTIALS_DIRECTORY = previousSystemd;
    setGlobalDispatcher(previousDispatcher);
    await agent.close();
    rmSync(root, { recursive: true, force: true });
  }
}

test('401 status is classified before malformed response JSON parsing', async t => {
  await verifyWithResponse(t, 401, '<html>login required</html>', 'expired');
});

test('403 status is classified as insufficient permissions before response parsing', async t => {
  await verifyWithResponse(t, 403, '', 'insufficient_permissions');
});

test('current user requires a nonempty JSON:API user resource identifier', async t => {
  await verifyWithResponse(t, 200, JSON.stringify({ data: { id: 'synthetic-patron', type: 'user' } }), 'connected');
  await verifyWithResponse(t, 200, JSON.stringify({ data: { id: '', type: 'user' } }), 'unavailable');
  await verifyWithResponse(t, 200, JSON.stringify({ data: { id: 'synthetic-patron', type: 'member' } }), 'unavailable');
});

test('downloader reports API authorization rejection instead of completing an empty post run', async t => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-downloader-auth-'));
  const previousDispatcher = getGlobalDispatcher();
  const agent = new MockAgent();
  agent.disableNetConnect();
  agent.get('https://www.patreon.com').intercept({ method: 'GET', path: /^\/api\/posts\/123/ })
    .reply(401, '<html>unauthorized</html>', { headers: { 'content-type': 'text/html' } });
  setGlobalDispatcher(agent);
  try {
    const downloader = await Downloader.getInstance('https://www.patreon.com/posts/synthetic-123', {
      cookie: 'synthetic=protected-cookie', outDir: root,
      request: { maxRetries: 0 }
    });
    let result;
    downloader.once('end', event => { result = event; });
    await downloader.start({ signal: new AbortController().signal });
    assert.equal(result?.aborted, false);
    assert.match(result?.error?.message || '', /401/);
    agent.assertNoPendingInterceptors();
  }
  finally {
    setGlobalDispatcher(previousDispatcher);
    await agent.close();
    rmSync(root, { recursive: true, force: true });
  }
});
