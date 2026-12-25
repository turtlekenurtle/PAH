import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';

import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';

import Database from 'better-sqlite3';

import DB from '../dist/browse/db/index.js';

import {
  WebServer
} from '../dist/browse/server/WebServer.js';

import {
  getBrowserSecurityHeaders
} from '../dist/utils/BrowserSecurityHeaders.js';

import {
  getDefaultBrowseSettings
} from '../dist/utils/BrowseSettingsPolicy.js';

const externalOrigin = 'https://pah.example.test';
const externalHost = 'pah.example.test';

test('Browser security HTTP integration', async t => {
  const root = mkdtempSync(
    path.join(tmpdir(), 'pah-browser-security-')
  );

  const internal = path.join(root, '.patreon-dl');
  const dbFile = path.join(internal, 'db.sqlite');

  let server;
  let inspectionDB;

  t.after(async () => {
    try {
      inspectionDB?.close();
    }
    finally {
      try {
        await server?.stop();
      }
      finally {
        rmSync(root, {
          recursive: true,
          force: true
        });
      }
    }
  });

  mkdirSync(internal, { mode: 0o700 });

  const initialDB = await DB.getInstance(dbFile);
  initialDB.close();

  inspectionDB = new Database(dbFile);

  const mediaDir = path.join(root, 'media');

  mkdirSync(mediaDir, { mode: 0o700 });

  writeFileSync(
    path.join(mediaDir, 'synthetic.txt'),
    'Synthetic attachment',
    { mode: 0o600 }
  );

  inspectionDB.prepare(`
    INSERT INTO media (
      media_id,
      media_type,
      mime_type,
      download_path
    )
    VALUES (?, ?, ?, ?)
  `).run(
    'security-fixture',
    'other',
    'text/plain',
    'media/synthetic.txt'
  );

  server = new WebServer({
    dataDir: root,
    externalOrigin
  });

  await server.start();

  const port = server.getConfig().port;

  assert.ok(Number.isInteger(port));
  assert.ok(port > 0);

  const host = `127.0.0.1:${port}`;
  const base = `http://${host}`;

  const defaults = getDefaultBrowseSettings();

  const approved = {
    ...defaults,
    theme: 'darkly'
  };

  const changed = {
    ...defaults,
    theme: 'flatly'
  };

  function readStoredSettings() {
    return inspectionDB.prepare(`
      SELECT value FROM env
      WHERE env_key = ?
    `).get('browse_settings')?.value;
  }

  async function request(route, options = {}) {
    return fetch(`${base}${route}`, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(5000)
    });
  }

  async function rawRequest({
    method = 'GET',
    route = '/api/campaigns',
    headers = [],
    body = ''
  } = {}) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({
        host: '127.0.0.1',
        port
      });

      const chunks = [];
      let received = 0;

      socket.setTimeout(5000);

      socket.on('connect', () => {
        const lines = [
          `${method} ${route} HTTP/1.1`,
          ...headers,
          'Connection: close'
        ];

        if (body) {
          lines.push(
            `Content-Length: ${Buffer.byteLength(body)}`
          );
        }

        socket.write(
          lines.join('\r\n') +
          '\r\n\r\n' +
          body
        );
      });

      socket.on('data', chunk => {
        received += chunk.length;

        if (received > 1024 * 1024) {
          socket.destroy(
            new Error('Response exceeds test limit')
          );
          return;
        }

        chunks.push(chunk);
      });

      socket.on('timeout', () => {
        socket.destroy(
          new Error('Raw HTTP request timed out')
        );
      });

      socket.on('error', reject);

      socket.on('end', () => {
        const response = Buffer.concat(chunks)
          .toString('utf8');

        const match =
          /^HTTP\/1\.[01] (\d{3})/.exec(response);

        if (!match) {
          reject(new Error('Invalid HTTP response'));
          return;
        }

        resolve({
          status: Number(match[1]),
          response
        });
      });
    });
  }

  async function expectStatus(
    route,
    options,
    status
  ) {
    const res = await request(route, options);

    assert.equal(res.status, status);

    await res.arrayBuffer();
  }

  await t.test('Loopback API access', async () => {
    await expectStatus('/api/campaigns', {}, 200);
  });

  await t.test('Localhost Host accepted', async () => {
    const res = await rawRequest({
      headers: [`Host: localhost:${port}`]
    });

    assert.equal(res.status, 200);
  });

  await t.test('HEAD access preserved', async () => {
    const res = await request('/api/campaigns', {
      method: 'HEAD'
    });

    assert.equal(res.status, 200);
    assert.equal(await res.text(), '');
  });

  await t.test('Frontend global security headers', async () => {
    const res = await request('/');

    assert.equal(res.status, 200);

    for (const [name, value] of Object.entries(
      getBrowserSecurityHeaders()
    )) {
      assert.equal(
        res.headers.get(name),
        value,
        name
      );
    }

    assert.match(
      await res.text(),
      /<title>patreon-dl<\/title>/
    );
  });

  await t.test('API global security headers', async () => {
    const res = await request('/api/campaigns');

    assert.equal(res.status, 200);

    for (const [name, value] of Object.entries(
      getBrowserSecurityHeaders()
    )) {
      assert.equal(
        res.headers.get(name),
        value,
        name
      );
    }

    await res.json();
  });

  await t.test('Express identification removed', async () => {
    const res = await request('/api/campaigns');

    assert.equal(
      res.headers.get('x-powered-by'),
      null
    );

    await res.arrayBuffer();
  });

  await t.test('No permissive CORS headers', async () => {
    const res = await request('/api/campaigns');

    assert.equal(
      res.headers.get('access-control-allow-origin'),
      null
    );

    assert.equal(
      res.headers.get(
        'access-control-allow-credentials'
      ),
      null
    );

    await res.arrayBuffer();
  });

  const rejectedHosts = [
    `example.invalid:${port}`,
    `127.0.0.1.example.invalid:${port}`,
    `localhost.example.invalid:${port}`,
    `127.0.0.2:${port}`,
    `0.0.0.0:${port}`,
    `[::1]:${port}`,
    'localhost:0',
    `localhost.:${port}`,
    `2130706433:${port}`
  ];

  for (const invalidHost of rejectedHosts) {
    await t.test(
      `Reject Host: ${invalidHost}`,
      async () => {
        const res = await rawRequest({
          headers: [`Host: ${invalidHost}`]
        });

        assert.equal(res.status, 400);
      }
    );
  }

  await t.test('Reject missing Host', async () => {
    const res = await rawRequest();

    assert.equal(res.status, 400);
  });

  const duplicateHeaders = [
    [
      'Host',
      [
        `Host: ${host}`,
        `hOsT: ${host}`
      ]
    ],
    [
      'Conflicting Host',
      [
        `Host: ${host}`,
        'Host: example.invalid'
      ]
    ],
    [
      'Origin',
      [
        `Host: ${host}`,
        `Origin: ${base}`,
        `oRiGiN: ${base}`
      ]
    ],
    [
      'Fetch Metadata',
      [
        `Host: ${host}`,
        'Sec-Fetch-Site: same-origin',
        'sec-fetch-site: same-origin'
      ]
    ],
    [
      'Fetch Mode',
      [
        `Host: ${host}`,
        'Sec-Fetch-Mode: navigate',
        'sec-fetch-mode: navigate'
      ]
    ],
    [
      'Fetch Destination',
      [
        `Host: ${host}`,
        'Sec-Fetch-Dest: document',
        'sec-fetch-dest: document'
      ]
    ]
  ];

  for (const [name, headers] of duplicateHeaders) {
    await t.test(
      `Reject duplicate ${name}`,
      async () => {
        const res = await rawRequest({ headers });

        assert.equal(res.status, 400);
      }
    );
  }

  const rejectedOrigins = [
    'https://example.invalid',
    'null',
    `https://${host}`,
    `http://localhost:${port}`,
    `${base}/`
  ];

  for (const origin of rejectedOrigins) {
    await t.test(
      `Reject Origin: ${origin}`,
      async () => {
        await expectStatus('/api/campaigns', {
          headers: { Origin: origin }
        }, 403);
      }
    );
  }

  for (const fetchSite of [
    'cross-site',
    'same-site',
    'unknown'
  ]) {
    await t.test(
      `Reject Fetch Metadata: ${fetchSite}`,
      async () => {
        const res = await rawRequest({
          headers: [
            `Host: ${host}`,
            `Sec-Fetch-Site: ${fetchSite}`
          ]
        });

        assert.equal(res.status, 403);
      }
    );
  }

  for (const fetchSite of [
    'same-origin',
    'none'
  ]) {
    await t.test(
      `Accept Fetch Metadata: ${fetchSite}`,
      async () => {
        const res = await rawRequest({
          headers: [
            `Host: ${host}`,
            `Sec-Fetch-Site: ${fetchSite}`
          ]
        });

        assert.equal(res.status, 200);
      }
    );
  }

  await t.test('Forwarded Host cannot authorize request', async () => {
    const res = await rawRequest({
      headers: [
        'Host: example.invalid',
        `X-Forwarded-Host: ${host}`,
        'X-Forwarded-Proto: http'
      ]
    });

    assert.equal(res.status, 400);
  });

  await t.test('Forwarded headers do not redefine Origin', async () => {
    const res = await rawRequest({
      headers: [
        `Host: ${host}`,
        'Origin: https://example.invalid',
        'X-Forwarded-Host: example.invalid',
        'X-Forwarded-Proto: https'
      ]
    });

    assert.equal(res.status, 403);
  });

  await t.test('Configured external HTTPS authority accepted', async () => {
    const res = await rawRequest({
      headers: [`Host: ${externalHost}`]
    });

    assert.equal(res.status, 200);
    assert.match(
      res.response,
      /^Content-Security-Policy: .*frame-ancestors 'none'/im
    );
    assert.match(
      res.response,
      /^Cross-Origin-Resource-Policy: same-origin$/im
    );
    assert.doesNotMatch(res.response, /^Strict-Transport-Security:/im);
  });

  await t.test('Configured external HTTPS Origin matches exactly', async () => {
    const res = await rawRequest({
      headers: [
        `Host: ${externalHost}`,
        `Origin: ${externalOrigin}`,
        'Sec-Fetch-Site: same-origin'
      ]
    });

    assert.equal(res.status, 200);
  });

  await t.test('Cloudflare Access return allows only top-level cross-site document GET', async () => {
    const res = await rawRequest({
      headers: [
        `Host: ${externalHost}`,
        'Sec-Fetch-Site: cross-site',
        'Sec-Fetch-Mode: navigate',
        'Sec-Fetch-Dest: document'
      ]
    });

    assert.equal(res.status, 200);

    const subresource = await rawRequest({
      headers: [
        `Host: ${externalHost}`,
        'Sec-Fetch-Site: cross-site',
        'Sec-Fetch-Mode: cors',
        'Sec-Fetch-Dest: empty'
      ]
    });

    assert.equal(subresource.status, 403);

    const missingNavigationMetadata = await rawRequest({
      headers: [
        `Host: ${externalHost}`,
        'Sec-Fetch-Site: cross-site'
      ]
    });

    assert.equal(missingNavigationMetadata.status, 403);
  });

  await t.test('Mismatched HTTPS Origin rejected on external Host', async () => {
    const res = await rawRequest({
      headers: [
        `Host: ${externalHost}`,
        'Origin: https://other.example.test'
      ]
    });

    assert.equal(res.status, 403);
  });

  await t.test('Forwarded Host cannot authorize external authority', async () => {
    const res = await rawRequest({
      headers: [
        'Host: other.example.test',
        `X-Forwarded-Host: ${externalHost}`,
        'X-Forwarded-Proto: https'
      ]
    });

    assert.equal(res.status, 400);
  });

  await t.test('External HTTPS POST needs matching Origin', async () => {
    const missing = await rawRequest({
      method: 'POST',
      route: '/api/settings/browse',
      headers: [
        `Host: ${externalHost}`,
        'Content-Type: application/json'
      ],
      body: JSON.stringify(changed)
    });
    assert.equal(missing.status, 403);

    const matching = await rawRequest({
      method: 'POST',
      route: '/api/settings/browse',
      headers: [
        `Host: ${externalHost}`,
        `Origin: ${externalOrigin}`,
        'Sec-Fetch-Site: same-origin',
        'Content-Type: application/json'
      ],
      body: JSON.stringify(changed)
    });
    assert.equal(matching.status, 200);
  });

  for (const method of [
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
    'TRACE'
  ]) {
    await t.test(
      `Reject unsupported method: ${method}`,
      async () => {
        const res = await rawRequest({
          method,
          headers: [`Host: ${host}`]
        });

        assert.equal(res.status, 405);

        assert.match(
          res.response,
          /^Allow: GET, HEAD, POST\r?$/im
        );
      }
    );
  }

  await t.test('Valid same-origin settings POST', async () => {
    await expectStatus('/api/settings/browse', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(approved)
    }, 200);

    assert.deepEqual(
      JSON.parse(readStoredSettings()),
      approved
    );
  });

  const rejectedPosts = [
    [
      'Missing Origin',
      {}
    ],
    [
      'External Origin',
      { Origin: 'https://example.invalid' }
    ],
    [
      'Opaque Origin',
      { Origin: 'null' }
    ],
    [
      'Different loopback authority',
      { Origin: `http://localhost:${port}` }
    ]
  ];

  for (const [name, headers] of rejectedPosts) {
    await t.test(
      `Reject POST: ${name}`,
      async () => {
        const before = readStoredSettings();

        await expectStatus('/api/settings/browse', {
          method: 'POST',
          headers: {
            ...headers,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(changed)
        }, 403);

        assert.equal(
          readStoredSettings(),
          before
        );
      }
    );
  }

  await t.test('Cross-site POST cannot change settings', async () => {
    const before = readStoredSettings();

    const res = await rawRequest({
      method: 'POST',
      route: '/api/settings/browse',
      headers: [
        `Host: ${host}`,
        `Origin: ${base}`,
        'Sec-Fetch-Site: cross-site',
        'Content-Type: application/json'
      ],
      body: JSON.stringify(changed)
    });

    assert.equal(res.status, 403);

    assert.equal(readStoredSettings(), before);
  });

  await t.test('Origin checked before body parsing', async () => {
    await expectStatus('/api/settings/browse', {
      method: 'POST',
      headers: {
        Origin: 'https://example.invalid',
        'Content-Type': 'application/json'
      },
      body: '{"theme":'
    }, 403);
  });

  await t.test('Valid Origin does not bypass settings validation', async () => {
    const before = readStoredSettings();

    await expectStatus('/api/settings/browse', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ...approved,
        theme: 'invalid'
      })
    }, 400);

    assert.equal(readStoredSettings(), before);
  });

  await t.test('Reject unsupported settings content type', async () => {
    const before = readStoredSettings();

    await expectStatus('/api/settings/browse', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'text/plain'
      },
      body: JSON.stringify(changed)
    }, 415);

    assert.equal(readStoredSettings(), before);
  });

  await t.test('Security headers on rejected requests', async () => {
    const res = await request('/api/campaigns', {
      headers: {
        Origin: 'https://example.invalid'
      }
    });

    assert.equal(res.status, 403);

    for (const [name, value] of Object.entries(
      getBrowserSecurityHeaders()
    )) {
      assert.equal(
        res.headers.get(name),
        value,
        name
      );
    }

    await res.arrayBuffer();
  });

  await t.test('Security headers on static CSS', async () => {
    const res = await request(
      '/themes/bootstrap/default/css/bootstrap.min.css'
    );

    assert.equal(res.status, 200);

    assert.match(
      res.headers.get('content-type'),
      /^text\/css/
    );

    assert.equal(
      res.headers.get('cache-control'),
      'private, no-store'
    );

    assert.equal(
      res.headers.get('x-content-type-options'),
      'nosniff'
    );

    await res.arrayBuffer();
  });

  await t.test('Media-specific CSP preserved', async () => {
    const res = await request(
      '/media/security-fixture'
    );

    assert.equal(res.status, 200);

    assert.equal(
      res.headers.get('content-security-policy'),
      "default-src 'none'; sandbox"
    );

    assert.equal(
      res.headers.get('content-type'),
      'application/octet-stream'
    );

    assert.equal(
      res.headers.get('x-frame-options'),
      'DENY'
    );

    assert.equal(
      res.headers.get('cross-origin-resource-policy'),
      'same-origin'
    );

    assert.equal(
      await res.text(),
      'Synthetic attachment'
    );
  });

  await t.test('Cross-origin media request rejected', async () => {
    await expectStatus(
      '/media/security-fixture',
      {
        headers: {
          Origin: 'https://example.invalid'
        }
      },
      403
    );
  });

  await t.test('Server remains operational', async () => {
    await expectStatus('/api/campaigns', {}, 200);

    const res = await request('/api/settings/browse');

    assert.equal(res.status, 200);

    assert.deepEqual(
      await res.json(),
      approved
    );
  });

  await t.test('Database integrity preserved', () => {
    assert.equal(
      inspectionDB.pragma(
        'integrity_check',
        { simple: true }
      ),
      'ok'
    );
  });
});
