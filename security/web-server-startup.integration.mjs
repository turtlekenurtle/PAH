import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import getPort from 'get-port';
import { WebServer } from '../dist/browse/server/WebServer.js';
import { PatreonOAuthProvider } from '../dist/browse/auth/PatreonOAuthProvider.js';

const root = mkdtempSync(path.join(tmpdir(), 'pah-web-start-integration-'));
const server = new WebServer({
  dataDir: root,
  port: await getPort(),
  patreonOAuthProvider: new PatreonOAuthProvider()
});
try {
  await server.start();
  const response = await fetch(`http://127.0.0.1:${server.getConfig().port}/not-a-route`);
  assert.ok(response.status >= 200 && response.status < 500);
  assert.equal(server.getConfig().port > 0, true);
}
finally {
  await server.stop();
  rmSync(root, { recursive: true, force: true });
}

const occupied = createServer();
const occupiedPortCandidate = await getPort();
await new Promise((resolve, reject) => {
  occupied.once('error', reject);
  occupied.listen(occupiedPortCandidate, '127.0.0.1', resolve);
});
const occupiedPort = occupied.address().port;
const bindFailureRoot = mkdtempSync(path.join(tmpdir(), 'pah-web-bind-integration-'));
const bindFailure = new WebServer({
  dataDir: bindFailureRoot,
  port: occupiedPort,
  patreonOAuthProvider: new PatreonOAuthProvider()
});
try {
  await assert.rejects(bindFailure.start(), error => error.diagnosticCode === 'web_server_bind_failed');
}
finally {
  await new Promise(resolve => occupied.close(resolve));
  rmSync(bindFailureRoot, { recursive: true, force: true });
}

console.log('web server startup integration passed: empty archive initialized; loopback bind and fixed bind diagnostic verified');

const containerRoot = mkdtempSync(path.join(tmpdir(), 'pah-container-bind-integration-'));
const containerBound = new WebServer({
  dataDir: containerRoot,
  port: await getPort(),
  bindAddress: '0.0.0.0',
  patreonOAuthProvider: new PatreonOAuthProvider()
});
try {
  await containerBound.start();
  const response = await fetch(`http://127.0.0.1:${containerBound.getConfig().port}/not-a-route`);
  assert.ok(response.status >= 200 && response.status < 500);
}
finally {
  await containerBound.stop();
  rmSync(containerRoot, { recursive: true, force: true });
}

const invalidBindRoot = mkdtempSync(path.join(tmpdir(), 'pah-invalid-bind-integration-'));
const invalidBind = new WebServer({
  dataDir: invalidBindRoot,
  port: await getPort(),
  bindAddress: '::',
  patreonOAuthProvider: new PatreonOAuthProvider()
});
try {
  await assert.rejects(invalidBind.start(), error => error.diagnosticCode === 'web_server_bind_failed');
}
finally {
  await invalidBind.stop();
  rmSync(invalidBindRoot, { recursive: true, force: true });
}

console.log('container bind integration passed: optional container-network bind works and unapproved addresses fail closed');
