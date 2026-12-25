import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getAllowedBrowserHosts,
  isAllowedBrowserHost,
  isMatchingBrowserOrigin,
  parseExternalBrowserOrigin,
  evaluateBrowserRequest
} from '../src/utils/BrowserOriginPolicy.ts';

const PORT = 18391;
const HOST = `127.0.0.1:${PORT}`;
const ORIGIN = `http://${HOST}`;

function request(overrides = {}, port = PORT) {
  return evaluateBrowserRequest({
    method: 'GET',
    host: HOST,
    ...overrides
  }, port);
}

function allowed(overrides = {}) {
  assert.deepEqual(request(overrides), {
    allowed: true
  });
}

function denied(overrides, status) {
  const result = request(overrides);

  assert.equal(result.allowed, false);
  assert.equal(result.status, status);
}

test('origin: allowed host inventory', () => {
  assert.deepEqual(
    getAllowedBrowserHosts(PORT),
    [HOST, `localhost:${PORT}`]
  );
});

test('origin: loopback GET without browser headers', () => {
  allowed();
});

test('origin: localhost GET', () => {
  allowed({ host: `localhost:${PORT}` });
});

test('origin: uppercase localhost', () => {
  allowed({ host: `LOCALHOST:${PORT}` });
});

test('origin: HEAD request', () => {
  allowed({ method: 'HEAD' });
});

test('origin: same-origin GET', () => {
  allowed({
    origin: ORIGIN,
    fetchSite: 'same-origin'
  });
});

test('origin: direct browser navigation', () => {
  allowed({ fetchSite: 'none' });
});

test('origin: valid same-origin POST', () => {
  allowed({
    method: 'POST',
    origin: ORIGIN,
    fetchSite: 'same-origin'
  });
});

test('origin: explicit local CLI POST', () => {
  allowed({
    method: 'POST',
    origin: ORIGIN
  });
});

test('origin: localhost POST', () => {
  allowed({
    method: 'POST',
    host: `localhost:${PORT}`,
    origin: `http://localhost:${PORT}`
  });
});

const invalidHosts = [
  undefined,
  null,
  '',
  123,
  'localhost',
  '127.0.0.1',
  '127.0.0.1:3000',
  'localhost:3000',
  '0.0.0.0:18391',
  '127.0.0.2:18391',
  '[::1]:18391',
  '2130706433:18391',
  '0x7f000001:18391',
  'localhost.:18391',
  'example.com:18391',
  'localhost.example.com:18391',
  '127.0.0.1.example.com:18391',
  'localhost:018391',
  'localhost:18391/',
  'http://localhost:18391',
  'user@localhost:18391',
  ' localhost:18391',
  'localhost:18391 ',
  'localhost:18391\n',
  'localhost:18391,example.com',
  [HOST],
  [HOST, HOST]
];

for (const host of invalidHosts) {
  test(`origin: reject host ${JSON.stringify(host)}`, () => {
    denied({ host }, 400);
  });
}

const invalidOrigins = [
  null,
  '',
  123,
  'null',
  'https://example.com',
  'http://example.com:18391',
  'https://127.0.0.1:18391',
  'http://127.0.0.1:3000',
  'http://localhost:18391',
  'http://127.0.0.1:18391/',
  'http://127.0.0.1:18391/path',
  'http://127.0.0.1:18391?x=1',
  'http://127.0.0.1:18391#fragment',
  'http://user@127.0.0.1:18391',
  `${ORIGIN} https://example.com`,
  `${ORIGIN},https://example.com`,
  `${ORIGIN}\n`,
  [ORIGIN],
  [ORIGIN, ORIGIN]
];

for (const origin of invalidOrigins) {
  test(`origin: reject ${JSON.stringify(origin)}`, () => {
    denied({ origin }, 403);
  });
}

for (const fetchSite of [
  'cross-site',
  'same-site',
  'unknown',
  '',
  null,
  123,
  ['same-origin'],
  'same-origin,cross-site'
]) {
  test(
    `origin: reject fetch site ${JSON.stringify(fetchSite)}`,
    () => {
      denied({ fetchSite }, 403);
    }
  );
}

for (const method of [
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
  'TRACE',
  'CONNECT',
  'get',
  '',
  undefined,
  null
]) {
  test(`origin: reject method ${String(method)}`, () => {
    denied({ method }, 405);
  });
}

test('origin: POST requires explicit Origin', () => {
  denied({ method: 'POST' }, 403);
});

test('origin: POST fetch metadata alone insufficient', () => {
  denied({
    method: 'POST',
    fetchSite: 'same-origin'
  }, 403);
});

test('origin: matching Origin cannot override cross-site', () => {
  denied({
    method: 'POST',
    origin: ORIGIN,
    fetchSite: 'cross-site'
  }, 403);
});

test('origin: same-origin metadata cannot override Origin', () => {
  denied({
    method: 'POST',
    origin: 'https://example.com',
    fetchSite: 'same-origin'
  }, 403);
});

test('origin: default HTTP port host inventory', () => {
  assert.deepEqual(
    getAllowedBrowserHosts(80),
    [
      '127.0.0.1',
      '127.0.0.1:80',
      'localhost',
      'localhost:80'
    ]
  );
});

test('origin: default HTTP port matching', () => {
  assert.equal(
    isMatchingBrowserOrigin(
      'http://localhost',
      'localhost:80',
      80
    ),
    true
  );
});

test('origin: loopback container mapping must match the internal port', () => {
  assert.deepEqual(evaluateBrowserRequest({
    method: 'GET',
    host: '127.0.0.1:3000'
  }, 3000), { allowed: true });
  assert.deepEqual(evaluateBrowserRequest({
    method: 'GET',
    host: '127.0.0.1:35431'
  }, 3000), {
    allowed: false,
    status: 400,
    reason: 'Invalid request host'
  });
});

test('origin: alternate configured port', () => {
  assert.equal(
    isAllowedBrowserHost('localhost:3000', 3000),
    true
  );
});

const EXTERNAL_ORIGIN = 'https://pah.example.test';
const EXTERNAL_HOST = 'pah.example.test';

test('external origin: unset preserves loopback-only defaults', () => {
  assert.equal(parseExternalBrowserOrigin(undefined), undefined);
  assert.equal(parseExternalBrowserOrigin(''), undefined);
  assert.deepEqual(getAllowedBrowserHosts(PORT), [
    HOST,
    `localhost:${PORT}`
  ]);
  assert.equal(isAllowedBrowserHost(EXTERNAL_HOST, PORT), false);
});

test('external origin: exact HTTPS host and Origin are accepted', () => {
  assert.equal(
    parseExternalBrowserOrigin(EXTERNAL_ORIGIN),
    EXTERNAL_ORIGIN
  );
  assert.equal(
    isAllowedBrowserHost(EXTERNAL_HOST, PORT, EXTERNAL_ORIGIN),
    true
  );
  assert.equal(
    isMatchingBrowserOrigin(
      EXTERNAL_ORIGIN,
      EXTERNAL_HOST,
      PORT,
      EXTERNAL_ORIGIN
    ),
    true
  );
  assert.deepEqual(evaluateBrowserRequest({
    method: 'POST',
    host: EXTERNAL_HOST,
    origin: EXTERNAL_ORIGIN,
    fetchSite: 'same-origin'
  }, PORT, EXTERNAL_ORIGIN), { allowed: true });
});

test('external origin: configured Host still permits loopback HTTP', () => {
  assert.deepEqual(evaluateBrowserRequest({
    method: 'POST',
    host: HOST,
    origin: ORIGIN,
    fetchSite: 'same-origin'
  }, PORT, EXTERNAL_ORIGIN), { allowed: true });
});

for (const value of [
  'http://pah.example.test',
  'https://*.example.test',
  'https://pah.example.test/',
  'https://pah.example.test/path',
  'https://user@pah.example.test',
  'https://pah.example.test?query',
  'https://pah.example.test#fragment',
  'https://pah.example.test:443',
  ' https://pah.example.test'
]) {
  test(`external origin: reject malformed configuration ${JSON.stringify(value)}`, () => {
    assert.throws(
      () => parseExternalBrowserOrigin(value),
      /Invalid PAH_EXTERNAL_ORIGIN/
    );
  });
}

test('external origin: reject unrelated Hosts and Origins', () => {
  assert.deepEqual(evaluateBrowserRequest({
    method: 'GET',
    host: 'other.example.test'
  }, PORT, EXTERNAL_ORIGIN), {
    allowed: false,
    status: 400,
    reason: 'Invalid request host'
  });
  assert.equal(isMatchingBrowserOrigin(
    'https://other.example.test',
    EXTERNAL_HOST,
    PORT,
    EXTERNAL_ORIGIN
  ), false);
  assert.equal(isMatchingBrowserOrigin(
    'http://pah.example.test',
    EXTERNAL_HOST,
    PORT,
    EXTERNAL_ORIGIN
  ), false);
});

test('external origin: malformed configured value fails closed', () => {
  assert.deepEqual(evaluateBrowserRequest({
    method: 'GET',
    host: HOST
  }, PORT, 'https://*.example.test'), {
    allowed: false,
    status: 400,
    reason: 'Invalid server configuration'
  });
});

test('external origin: Access return permits only a cross-site top-level GET document', () => {
  const navigation = {
    method: 'GET',
    host: EXTERNAL_HOST,
    fetchSite: 'cross-site',
    fetchMode: 'navigate',
    fetchDest: 'document'
  };
  assert.deepEqual(evaluateBrowserRequest(
    navigation,
    PORT,
    EXTERNAL_ORIGIN
  ), { allowed: true });
  assert.equal(evaluateBrowserRequest({
    ...navigation,
    fetchMode: 'cors',
    fetchDest: ''
  }, PORT, EXTERNAL_ORIGIN).allowed, false);
  assert.equal(evaluateBrowserRequest({
    ...navigation,
    fetchDest: 'iframe'
  }, PORT, EXTERNAL_ORIGIN).allowed, false);
  assert.equal(evaluateBrowserRequest({
    ...navigation,
    origin: EXTERNAL_ORIGIN
  }, PORT, EXTERNAL_ORIGIN).allowed, false);
  assert.equal(evaluateBrowserRequest({
    ...navigation,
    method: 'POST'
  }, PORT, EXTERNAL_ORIGIN).allowed, false);
});

test('external origin: POST requires exact HTTPS Origin and same-origin metadata', () => {
  for (const context of [
    { method: 'POST', host: EXTERNAL_HOST },
    { method: 'POST', host: EXTERNAL_HOST, origin: 'http://pah.example.test' },
    { method: 'POST', host: EXTERNAL_HOST, origin: EXTERNAL_ORIGIN, fetchSite: 'cross-site' }
  ]) {
    assert.equal(evaluateBrowserRequest(
      context,
      PORT,
      EXTERNAL_ORIGIN
    ).allowed, false);
  }
});

for (const port of [
  0,
  -1,
  65536,
  1.5,
  Infinity,
  NaN,
  '18391'
]) {
  test(`origin: reject invalid port ${String(port)}`, () => {
    assert.equal(
      request({}, port).allowed,
      false
    );
  });
}

test('origin: rejection does not disclose input', () => {
  const result = request({
    host: 'synthetic-secret.example'
  });

  assert.equal(result.allowed, false);

  assert.ok(
    !JSON.stringify(result)
      .includes('synthetic-secret')
  );
});
