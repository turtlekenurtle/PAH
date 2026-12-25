import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  accessSync,
  constants
} from 'node:fs';

import { tmpdir } from 'node:os';
import path from 'node:path';

import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';

import DB from '../dist/browse/db/index.js';

import {
  WebServer
} from '../dist/browse/server/WebServer.js';
import { DownloadJobManager } from '../dist/browse/jobs/DownloadJobManager.js';

import {
  getBrowserSecurityHeaders
} from '../dist/utils/BrowserSecurityHeaders.js';

const executable = process.env.PUPPETEER_EXECUTABLE_PATH;

function summarize(value) {
  return String(value)
    .replace(/data:[^\s'"]+/g, '[embedded data omitted]')
    .slice(0, 350);
}

test('Sandboxed application browser integration', async t => {
  assert.ok(executable, 'Protected browser path required');

  accessSync(executable, constants.X_OK);

  assert.throws(() => {
    accessSync(executable, constants.W_OK);
  });

  assert.equal(
    await puppeteer.executablePath(),
    executable
  );

  const root = mkdtempSync(
    path.join(tmpdir(), 'pah-browser-runtime-')
  );

  const internal = path.join(root, '.patreon-dl');
  const dbFile = path.join(internal, 'db.sqlite');

  let browser;
  let server;
  let inspectionDB;

  t.after(async () => {
    try {
      if (browser) {
        await browser.close();
      }
    }
    finally {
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
    }
  });

  mkdirSync(internal, { mode: 0o700 });

  const initialDB = await DB.getInstance(dbFile);
  initialDB.close();

  let attempts = 0;
  const manager = new DownloadJobManager({ executor: async () => {
    attempts++;
    if (attempts === 1) throw new Error('synthetic failure');
    return 'preview';
  } });
  server = new WebServer({ dataDir: root, downloadJobManager: manager,
    accountProvider: {
      getStatus: () => ({ state: 'not_connected', checkedAt: null, expiresAt: null }),
      connect: async () => ({ state: 'not_connected', checkedAt: null, expiresAt: null }),
      withAuthorizedCredential: async () => { throw new Error('not used'); }
    }
  });

  await server.start();

  const port = server.getConfig().port;
  assert.ok(Number.isInteger(port) && port > 0);

  const base = `http://127.0.0.1:${port}`;

  inspectionDB = new Database(dbFile);

  browser = await puppeteer.launch({
    executablePath: executable,
    headless: true
  });

  await t.test('Protected browser launch', () => {
    const process = browser.process();

    assert.ok(process);
    assert.ok(process.pid > 0);

    const unsafe = process.spawnargs.filter(arg =>
      /^--(?:no-sandbox|disable-setuid-sandbox|disable-seccomp-filter-sandbox|disable-namespace-sandbox)(?:=|$)/.test(arg)
    );

    assert.deepEqual(unsafe, []);
  });

  await t.test('Chrome sandbox enabled', async () => {
    const page = await browser.newPage();

    try {
      await page.goto('chrome://sandbox');

      const status = await page.evaluate(
        () => document.body.innerText
      );

      assert.match(status, /PID namespaces\s+Yes/i);
      assert.match(status, /Network namespaces\s+Yes/i);
      assert.match(status, /Seccomp-BPF sandbox\s+Yes/i);
      assert.match(status, /adequately sandboxed/i);
    }
    finally {
      await page.close();
    }
  });

  const page = await browser.newPage();

  const jsErrors = new Set();
  const consoleErrors = new Set();
  const failedRequests = new Set();
  const externalRequests = new Set();
  const httpErrors = new Set();

  page.on('pageerror', error => {
    jsErrors.add(summarize(error.message));
  });

  page.on('console', message => {
    if (message.type() === 'error') {
      consoleErrors.add(summarize(message.text()));
    }
  });

  page.on('requestfailed', request => {
    failedRequests.add(
      summarize(request.url()) + ': ' +
      summarize(request.failure()?.errorText)
    );
  });

  page.on('response', response => {
    if (response.status() >= 400) {
      httpErrors.add(
        `${response.status()} ${summarize(response.url())}`
      );
    }
  });

  await page.setRequestInterception(true);

  page.on('request', request => {
    const url = new URL(request.url());

    if (
      url.origin === base ||
      url.protocol === 'data:' ||
      url.protocol === 'blob:' ||
      url.protocol === 'about:'
    ) {
      void request.continue();
      return;
    }

    externalRequests.add(summarize(request.url()));
    void request.abort();
  });

  async function navigate(query = '') {
    const response = await page.goto(
      `${base}/${query}`,
      {
        waitUntil: 'networkidle0',
        timeout: 15000
      }
    );

    assert.ok(response);
    assert.equal(response.status(), 200);

    await page.waitForFunction(() =>
      document.querySelector('#root')?.children.length > 0 &&
      document.body.innerText.toLowerCase().includes('creators')
    );

    await page.evaluate(
      () => document.fonts.ready.then(() => true)
    );

    return response;
  }

  async function apiGet(route) {
    return page.evaluate(async route => {
      const response = await fetch(route);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return response.json();
    }, route);
  }

  async function saveSettings(settings) {
    return page.evaluate(async settings => {
      const response = await fetch(
        '/api/settings/browse',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(settings)
        }
      );

      await response.text();

      return response.status;
    }, settings);
  }

  await t.test('React frontend initializes', async () => {
    await navigate();

    assert.match(await page.title(), /patreon-dl/i);

    const text = await page.evaluate(
      () => document.body.innerText
    );

    assert.match(text, /Total 0 creators/i);
  });

  await t.test('Browser security headers delivered', async () => {
    const response = await navigate();
    const headers = response.headers();

    for (const [name, value] of Object.entries(
      getBrowserSecurityHeaders()
    )) {
      assert.equal(
        headers[name.toLowerCase()],
        value,
        name
      );
    }

    assert.equal(headers['x-powered-by'], undefined);
  });

  let defaults;
  let options;

  await t.test('Browser API access', async () => {
    defaults = await apiGet('/api/settings/browse');

    options = await apiGet(
      '/api/settings/browse/options'
    );

    assert.ok(defaults);
    assert.equal(options.themes.length, 26);

    const campaigns = await apiGet('/api/campaigns');
    assert.ok(campaigns);
  });

  await t.test('Settings persist in SQLite', async () => {
    const approved = {
      ...defaults,
      theme: 'darkly',
      listItemsPerPage: 30,
      galleryItemsPerPage: 150,
      maxContentWidth: 'Wider'
    };

    assert.equal(await saveSettings(approved), 200);

    const stored = inspectionDB.prepare(`
      SELECT value FROM env
      WHERE env_key = ?
    `).get('browse_settings');

    assert.deepEqual(
      JSON.parse(stored.value),
      approved
    );

    assert.deepEqual(
      await apiGet('/api/settings/browse'),
      approved
    );
  });

  for (const theme of options.themes) {
    await t.test(`Render theme: ${theme.value}`, async () => {
      assert.equal(
        await saveSettings({
          ...defaults,
          theme: theme.value
        }),
        200
      );

      await navigate();

      for (const stylesheet of theme.stylesheets) {
        await page.waitForFunction(
          stylesheet => Array.from(
            document.styleSheets
          ).some(sheet =>
            sheet.href &&
            new URL(sheet.href).pathname === stylesheet
          ),
          { timeout: 10000 },
          stylesheet
        );
      }

      await page.evaluate(
        () => document.fonts.ready.then(() => true)
      );
    });
  }

  assert.equal(await saveSettings(defaults), 200);

  await t.test('Download management works at mobile and desktop widths', async () => {
    await page.setViewport({ width: 390, height: 844 });
    await page.goto(`${base}/downloads`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('#download-target');
    await page.type('#download-target', 'https://www.patreon.com/creator/posts');
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => document.body.innerText.includes('Retry'), { timeout: 5000 });
    await page.evaluate(() => Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Retry')?.click());
    await page.waitForFunction(
      () => document.body.innerText.includes('Only preview media files are present in the archive'),
      { timeout: 5000 }
    );
    assert.match(await page.evaluate(() => document.body.innerText), /Archive storage:/);
    for (const width of [390, 768, 1024]) {
      await page.setViewport({ width, height: 844 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      assert.equal(overflow, false);
    }
  });

  for (const query of [
    'p=0',
    'p=-1',
    'p=Infinity',
    'p=1&p=2',
    'p=9007199254740992',
    'p=1.5',
    'p=1e2',
    'p=1&%70=2'
  ]) {
    await t.test(
      `Malformed pagination recovery: ${query}`,
      async () => {
        await navigate(`?${query}`);
      }
    );
  }

  await t.test('Browser diagnostics clean', () => {
    const diagnostics = {
      javascriptErrors: [...jsErrors],
      consoleErrors: [...consoleErrors],
      failedRequests: [...failedRequests],
      externalRequests: [...externalRequests],
      httpErrors: [...httpErrors]
    };

    for (const [name, entries] of Object.entries(
      diagnostics
    )) {
      console.log(`${name}: ${entries.length}`);

      for (const entry of entries.slice(0, 5)) {
        console.log(`  ${entry}`);
      }
    }

    assert.deepEqual([...jsErrors], []);
    assert.deepEqual([...consoleErrors], []);
    assert.deepEqual([...failedRequests], []);
    assert.deepEqual([...externalRequests], []);
    assert.deepEqual([...httpErrors], []);
  });

  await t.test('Database integrity preserved', () => {
    const result = inspectionDB.pragma(
      'integrity_check',
      { simple: true }
    );

    assert.equal(result, 'ok');
  });

  await page.close();
});
