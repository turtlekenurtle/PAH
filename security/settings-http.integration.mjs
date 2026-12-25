import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  mkdtempSync,
  mkdirSync,
  rmSync
} from 'node:fs';

import { tmpdir } from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';

import DB from '../dist/browse/db/index.js';

import {
  WebServer
} from '../dist/browse/server/WebServer.js';

import {
  getDefaultBrowseSettings
} from '../dist/utils/BrowseSettingsPolicy.js';

test('Settings and pagination HTTP integration', async t => {
  const root = mkdtempSync(
    path.join(tmpdir(), 'pah-settings-http-')
  );

  const internal = path.join(root, '.patreon-dl');
  const dbFile = path.join(internal, 'db.sqlite');

  let server;
  let inspectionDB;

  t.after(async () => {
    try {
      if (inspectionDB) {
        inspectionDB.close();
      }
    }
    finally {
      try {
        if (server) {
          await server.stop();
        }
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

  server = new WebServer({
    dataDir: root
  });

  await server.start();

  const port = server.getConfig().port;

  assert.ok(
    Number.isInteger(port) && port > 0
  );

  const base = `http://127.0.0.1:${port}`;

  inspectionDB = new Database(dbFile);

  const defaults = getDefaultBrowseSettings();

  const approved = {
    theme: 'darkly',
    listItemsPerPage: 30,
    galleryItemsPerPage: 150,
    maxContentWidth: 'Wider'
  };

  async function request(route, options = {}) {
    return fetch(`${base}${route}`, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(5000)
    });
  }

  async function getSettings() {
    const response = await request(
      '/api/settings/browse'
    );

    assert.equal(response.status, 200);

    return response.json();
  }

  async function saveSettings(settings) {
    return request('/api/settings/browse', {
      method: 'POST',
      headers: {
        'Origin': base,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(settings)
    });
  }

  function readStoredSettings() {
    return inspectionDB.prepare(`
      SELECT value FROM env
      WHERE env_key = ?
    `).get('browse_settings')?.value;
  }

  function writeStoredSettings(value) {
    inspectionDB.prepare(`
      INSERT INTO env (env_key, value)
      VALUES (?, ?)
      ON CONFLICT(env_key)
      DO UPDATE SET value = excluded.value
    `).run('browse_settings', value);
  }

  await t.test('Default settings delivered', async () => {
    assert.deepEqual(
      await getSettings(),
      defaults
    );
  });

  await t.test('Supported settings options', async () => {
    const response = await request(
      '/api/settings/browse/options'
    );

    assert.equal(response.status, 200);

    const options = await response.json();

    assert.equal(options.themes.length, 26);

    assert.deepEqual(
      options.listItemsPerPage,
      [10, 20, 30, 50]
    );

    assert.deepEqual(
      options.galleryItemsPerPage,
      [50, 100, 150, 200]
    );

    assert.deepEqual(
      options.maxContentWidth,
      ['Narrower', 'Standard', 'Wider']
    );
  });

  await t.test('Valid settings saved', async () => {
    const response = await saveSettings(approved);

    assert.equal(response.status, 200);

    await response.text();

    assert.deepEqual(
      await getSettings(),
      approved
    );

    assert.deepEqual(
      JSON.parse(readStoredSettings()),
      approved
    );
  });

  const invalidSettings = [
    ['unknown theme', {
      ...approved, theme: 'unknown'
    }],
    ['external theme', {
      ...approved, theme: 'https://example.invalid'
    }],
    ['traversal theme', {
      ...approved, theme: '../outside'
    }],
    ['oversized list', {
      ...approved, listItemsPerPage: 1000000
    }],
    ['negative list', {
      ...approved, listItemsPerPage: -1
    }],
    ['fractional list', {
      ...approved, listItemsPerPage: 1.5
    }],
    ['string list size', {
      ...approved, listItemsPerPage: '30'
    }],
    ['oversized gallery', {
      ...approved, galleryItemsPerPage: 1000000
    }],
    ['unsupported gallery', {
      ...approved, galleryItemsPerPage: 75
    }],
    ['invalid width', {
      ...approved, maxContentWidth: 'invalid'
    }],
    ['unexpected field', {
      ...approved, unexpected: true
    }],
    ['missing fields', {
      theme: 'default'
    }],
    ['empty object', {}],
    ['array', []],
    ['null', null],
    ['prototype-related field', JSON.parse(
      JSON.stringify(approved).slice(0, -1) +
      ',"__proto__":{"synthetic":true}}'
    )]
  ];

  for (const [name, settings] of invalidSettings) {
    await t.test(
      `Reject settings: ${name}`,
      async () => {
        const before = readStoredSettings();

        const response = await saveSettings(settings);

        assert.equal(response.status, 400);

        await response.text();

        assert.equal(
          readStoredSettings(),
          before
        );

        assert.deepEqual(
          await getSettings(),
          approved
        );
      }
    );
  }

  await t.test('Malformed JSON rejected', async () => {
    const before = readStoredSettings();

    const response = await request(
      '/api/settings/browse',
      {
        method: 'POST',
        headers: {
          'Origin': base,
          'Content-Type': 'application/json'
        },
        body: '{"theme":'
      }
    );

    assert.equal(response.status, 400);

    await response.text();

    assert.equal(
      readStoredSettings(),
      before
    );
  });

  await t.test('Recover invalid stored settings', async () => {
    writeStoredSettings(JSON.stringify({
      theme: 'unknown',
      listItemsPerPage: 1000000,
      galleryItemsPerPage: 150,
      maxContentWidth: 'Wider',
      unexpected: true
    }));

    assert.deepEqual(
      await getSettings(),
      {
        ...defaults,
        galleryItemsPerPage: 150,
        maxContentWidth: 'Wider'
      }
    );
  });

  await t.test('Recover malformed stored JSON', async () => {
    writeStoredSettings('{"invalid":');

    assert.deepEqual(
      await getSettings(),
      defaults
    );
  });

  await t.test('Restore valid preferences', async () => {
    const response = await saveSettings(approved);

    assert.equal(response.status, 200);

    await response.text();

    assert.deepEqual(
      await getSettings(),
      approved
    );
  });

  const validQueries = [
    '',
    'p=1&n=20',
    'p=2&n=20',
    'p=1&n=1',
    'p=1&n=200',
    'p=50001&n=200'
  ];

  for (const query of validQueries) {
    await t.test(
      `Accept pagination: ${query || 'defaults'}`,
      async () => {
        const response = await request(
          `/api/campaigns?${query}`
        );

        assert.equal(response.status, 200);

        const result = await response.json();

        assert.deepEqual(result.campaigns, []);
        assert.equal(result.total, 0);
      }
    );
  }

  const invalidQueries = [
    'p=0',
    'p=-1',
    'p=1.5',
    'p=Infinity',
    'p=NaN',
    'p=1e2',
    'p=0x10',
    'p=',
    'p=1&p=2',
    'p=1&%70=2',
    'n=0',
    'n=-1',
    'n=1.5',
    'n=201',
    'n=1000000',
    'n=Infinity',
    'n=',
    'n=20&n=30',
    'n=20&%6e=30',
    'p=9007199254740992',
    'p=50002&n=200'
  ];

  for (const query of invalidQueries) {
    await t.test(
      `Reject pagination: ${query}`,
      async () => {
        const response = await request(
          `/api/campaigns?${query}`
        );

        assert.equal(response.status, 400);

        assert.deepEqual(
          await response.json(),
          {
            error: 'Invalid pagination parameters'
          }
        );
      }
    );
  }

  const additionalRoutes = [
    '/api/campaigns/synthetic/posts',
    '/api/campaigns/synthetic/products',
    '/api/campaigns/synthetic/content',
    '/api/campaigns/synthetic/media',
    '/api/campaigns/synthetic/collections'
  ];

  for (const route of additionalRoutes) {
    await t.test(
      `Enforce pagination on ${route}`,
      async () => {
        const response = await request(
          `${route}?n=201`
        );

        assert.equal(response.status, 400);

        assert.deepEqual(
          await response.json(),
          {
            error: 'Invalid pagination parameters'
          }
        );
      }
    );
  }

  await t.test('Server remains operational', async () => {
    assert.deepEqual(
      await getSettings(),
      approved
    );

    const response = await request(
      '/api/campaigns'
    );

    assert.equal(response.status, 200);

    assert.equal(
      (await response.json()).total,
      0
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
