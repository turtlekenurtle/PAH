import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync
} from 'node:fs';

import path from 'node:path';

import puppeteer from 'puppeteer';
import Database from 'better-sqlite3';

import DB from '../dist/browse/db/index.js';

import {
  WebServer
} from '../dist/browse/server/WebServer.js';

import {
  getBrowserSecurityHeaders
} from '../dist/utils/BrowserSecurityHeaders.js';

import {
  createSyntheticArchive
} from './fixtures/synthetic-archive.mjs';

const executable =
  process.env.PUPPETEER_EXECUTABLE_PATH;

const TIMEOUT = 15000;

test(
  'Populated archive browser acceptance',
  { timeout: 240000 },
  async t => {
    assert.ok(executable);

    accessSync(executable, constants.X_OK);

    assert.throws(() =>
      accessSync(executable, constants.W_OK)
    );

    const fixture = await createSyntheticArchive();

    const { ids, markers } = fixture;

    let browser;
    let server;
    let inspectionDB;
    let applicationDB;

    t.after(async () => {
      try {
        await browser?.close();
      }
      finally {
        try {
          await server?.stop();
        }
        finally {
          try {
            applicationDB?.close();
            inspectionDB?.close();
          }
          finally {
            fixture.cleanup();

            assert.equal(
              existsSync(fixture.root),
              false
            );
          }
        }
      }
    });

    applicationDB = await DB.getInstance(
      fixture.dbFile
    );

    const campaign = applicationDB.getCampaign({
      id: ids.campaign
    });

    assert.ok(campaign);

    applicationDB.saveCollection(
      {
        id: '9401',
        type: 'collection',
        title: 'Synthetic browser collection',
        description: 'collectionbrowsercanary',
        createdAt: '2026-01-01T12:00:00.000Z',
        editedAt: null,
        numPosts: 0,
        postIds: [],
        thumbnail: null,
        raw: {}
      },
      campaign,
      false
    );

    applicationDB.close();
    applicationDB = undefined;

    inspectionDB = new Database(
      fixture.dbFile,
      { readonly: true }
    );

    assert.equal(
      inspectionDB.prepare(`
        SELECT COUNT(*) AS n
        FROM collection
        WHERE collection_id = ?
      `).get('9401').n,
      1
    );

    function snapshot() {
      return Object.fromEntries(
        [
          'user',
          'campaign',
          'reward',
          'content',
          'media',
          'content_media',
          'collection'
        ].map(table => [
          table,
          inspectionDB.prepare(
            `SELECT * FROM "${table}" ORDER BY rowid`
          ).all()
        ])
      );
    }

    const original = snapshot();

    server = new WebServer({
      dataDir: fixture.root
    });

    await server.start();

    const base =
      `http://127.0.0.1:${server.getConfig().port}`;

    const campaignRoute =
      `/campaigns/${ids.campaign}`;

    browser = await puppeteer.launch({
      executablePath: executable,
      headless: true,
      protocolTimeout: 20000
    });

    const page = await browser.newPage();

    await page.setViewport({
      width: 1440,
      height: 1000
    });

    page.setDefaultTimeout(TIMEOUT);

    const jsErrors = [];
    const consoleErrors = [];
    const externalRequests = [];
    const httpErrors = [];
    const failedRequests = [];

    let expected400 = false;

    page.on('pageerror', error => {
      jsErrors.push(error.message);
    });

    page.on('console', message => {
      if (message.type() === 'error') {
        const text = message.text();

        if (
          expected400 &&
          /400.*Bad Request/i.test(text)
        ) {
          return;
        }

        consoleErrors.push(text);
      }
    });

    page.on('response', response => {
      if (response.status() >= 400) {
        if (
          expected400 &&
          response.status() === 400 &&
          new URL(response.url()).pathname
            .startsWith('/api/')
        ) {
          return;
        }

        httpErrors.push(
          `${response.status()} ${response.url()}`
        );
      }
    });

    page.on('requestfailed', request => {
      const reason =
        request.failure()?.errorText || '';

      // Media and page navigation can cancel
      // outstanding local requests normally.
      if (reason === 'net::ERR_ABORTED') {
        return;
      }

      failedRequests.push(
        `${reason} ${request.url()}`
      );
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

      externalRequests.push(request.url());
      void request.abort();
    });

    await page.evaluateOnNewDocument(() => {
      window.__archiveMarkerExecuted = false;

      window.syntheticMarker = () => {
        window.__archiveMarkerExecuted = true;
      };
    });

    async function navigate(route) {
      const response = await page.goto(
        new URL(route, base).href,
        {
          waitUntil: 'networkidle0',
          timeout: TIMEOUT
        }
      );

      assert.ok(response);
      assert.equal(response.status(), 200);

      return response;
    }

    async function waitText(text, selector = 'body') {
      await page.waitForFunction(
        (text, selector) =>
          Array.from(
            document.querySelectorAll(selector)
          ).some(element =>
            element.textContent.includes(text)
          ),
        {},
        text,
        selector
      );
    }

    async function assertPassive(selector) {
      const result = await page.$eval(
        selector,
        element => ({
          activeElements: element.querySelectorAll(
            'script, iframe, object, embed, svg, ' +
            'math, form, input, base, link, style'
          ).length,

          eventAttributes: Array.from(
            element.querySelectorAll('*')
          ).flatMap(node =>
            Array.from(node.attributes)
              .filter(attribute =>
                /^on/i.test(attribute.name)
              )
              .map(attribute => attribute.name)
          ),

          remoteImages: Array.from(
            element.querySelectorAll('img[src]')
          ).filter(image =>
            new URL(
              image.src,
              window.location.href
            ).origin !== window.location.origin
          ).length
        })
      );

      assert.equal(result.activeElements, 0);
      assert.deepEqual(result.eventAttributes, []);
      assert.equal(result.remoteImages, 0);
    }

    async function assertImage(selector) {
      await page.waitForFunction(
        selector => {
          const image =
            document.querySelector(selector);

          return image &&
            image.complete &&
            image.naturalWidth > 0;
        },
        {},
        selector
      );
    }

    async function search(value) {
      const selector = 'input[type="search"]';

      await page.waitForSelector(
        selector,
        { visible: true }
      );

      await page.click(selector);

      await page.keyboard.down('Control');
      await page.keyboard.press('A');
      await page.keyboard.up('Control');
      await page.keyboard.press('Backspace');

      if (value) {
        // Insert text through Chromium's input interface
        // instead of issuing hundreds of individual key events.
        await page.keyboard.sendCharacter(value);

        assert.equal(
          await page.$eval(
            selector,
            element => element.value
          ),
          value
        );
      }

      await page.keyboard.press('Enter');
    }

    async function openGallery(selector) {
      await page.waitForSelector(
        selector,
        { visible: true }
      );

      await page.click(selector);

      await page.waitForSelector(
        '.lg-outer.lg-visible',
        { visible: true }
      );
    }

    async function closeGallery() {
      await page.click('.lg-close');

      await page.waitForFunction(() =>
        !document.querySelector(
          '.lg-outer.lg-visible'
        )
      );

      await page.waitForFunction(() => {
        const overlays = Array.from(
          document.querySelectorAll(
            '.lg-container, .lg-outer, .lg-backdrop'
          )
        );

        return overlays.every(element => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();

          return (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.pointerEvents === 'none' ||
            rect.width === 0 ||
            rect.height === 0 ||
            Number(style.opacity) === 0
          );
        });
      });
    }

    async function playMedia(selector) {
      await page.waitForSelector(selector);

      await page.$eval(selector, media => {
        media.muted = true;
      });

      await page.$eval(
        selector,
        media => media.play()
      );

      await page.waitForFunction(
        selector => {
          const media =
            document.querySelector(selector);

          return media &&
            media.currentTime > 0.2 &&
            media.readyState >= 2 &&
            media.error === null;
        },
        {},
        selector
      );

      await page.$eval(
        selector,
        media => media.pause()
      );
    }

    await t.test('Protected browser launch', () => {
      const process = browser.process();

      assert.ok(process?.pid);

      assert.deepEqual(
        process.spawnargs.filter(arg =>
          /^--(?:no-sandbox|disable-setuid-sandbox|disable-seccomp-filter-sandbox|disable-namespace-sandbox)(?:=|$)/.test(arg)
        ),
        []
      );
    });

    await t.test('Chrome sandbox enabled', async () => {
      const sandbox = await browser.newPage();

      try {
        await sandbox.goto('chrome://sandbox');

        const text = await sandbox.evaluate(
          () => document.body.innerText
        );

        assert.match(text, /PID namespaces\s+Yes/i);
        assert.match(text, /Network namespaces\s+Yes/i);
        assert.match(text, /Seccomp-BPF sandbox\s+Yes/i);
      }
      finally {
        await sandbox.close();
      }
    });

    await t.test('Creator inventory and headers', async () => {
      const response = await navigate('/');

      await waitText(fixture.entities.campaign.name);

      for (const [name, value] of Object.entries(
        getBrowserSecurityHeaders()
      )) {
        assert.equal(
          response.headers()[name.toLowerCase()],
          value,
          name
        );
      }
    });

    await t.test('Campaign post inventory', async () => {
      await navigate(`${campaignRoute}/posts`);

      await page.waitForFunction(() =>
        document.querySelectorAll('.post-card')
          .length === 5
      );
    });

    await t.test('Rich post renders safely', async () => {
      await navigate(`/posts/${ids.richPost}`);

      await waitText(
        markers.richText,
        '.post-card__content'
      );

      await waitText(
        'Preserved formatting',
        '.post-card__content strong'
      );

      await assertPassive('.post-card__content');

      await assertImage(
        `.post-card__content img[src="/media/${ids.inlineImage}"]`
      );

      assert.equal(
        await page.$eval(
          '.post-card__content',
          element =>
            element.querySelectorAll(
              '.lightgallery-item'
            ).length
        ),
        1
      );
    });

    await t.test('External hyperlink isolation', async () => {
      const attributes = await page.$eval(
        `.post-card__content a[href="${markers.externalLink}"]`,
        link => ({
          target: link.target,
          rel: link.rel
        })
      );

      assert.equal(attributes.target, '_blank');
      assert.match(attributes.rel, /\bnoopener\b/);
      assert.match(attributes.rel, /\bnoreferrer\b/);
    });

    await t.test('Inline image gallery', async () => {
      await openGallery(
        '.post-card__content .lightgallery-item'
      );

      await assertImage(
        '.lg-current img.lg-image'
      );

      await closeGallery();
    });

    await t.test('Grid caption remains literal', async () => {
      await navigate(`/posts/${ids.galleryPost}`);

      await openGallery(
        '.media-grid .lightgallery-item'
      );

      await waitText(
        markers.galleryTitle,
        '.lg-sub-html'
      );

      assert.equal(
        await page.$eval(
          '.lg-sub-html',
          element =>
            element.querySelectorAll('strong').length
        ),
        0
      );

      await closeGallery();
    });

    await t.test('Downloaded video playback', async () => {
      await navigate(`/posts/${ids.videoPost}`);

      const selector = '.post-card__local-video video';

      await page.waitForSelector(
        selector,
        { visible: true, timeout: TIMEOUT }
      );

      const media = await page.$eval(
        selector,
        video => ({
          controls: video.controls,
          source: video.querySelector('source')?.src
        })
      );

      assert.equal(media.controls, true);

      assert.equal(
        new URL(media.source).pathname,
        `/media/${ids.video}`
      );

      assert.equal(
        new URL(media.source).origin,
        base
      );

      await playMedia(selector);
    });

    await t.test('Downloaded audio playback', async () => {
      await navigate(`/posts/${ids.audioPost}`);

      await playMedia('.post-card audio');
    });

    await t.test('External embed remains passive', async () => {
      await navigate(`/posts/${ids.embedPost}`);

      await waitText(
        'External content not stored locally',
        '.post-card__external-embed'
      );

      await assertPassive(
        '.post-card__external-embed'
      );

      const link = await page.$eval(
        '.post-card__external-embed-link',
        element => ({
          href: element.href,
          target: element.target,
          rel: element.rel
        })
      );

      assert.equal(link.href, markers.youtubeURL);
      assert.equal(link.target, '_blank');
      assert.match(link.rel, /\bnoopener\b/);
      assert.match(link.rel, /\bnoreferrer\b/);
    });

    await t.test('Product description and image', async () => {
      await navigate(`/products/${ids.product}`);

      await waitText(
        markers.productText,
        '.product-card__description'
      );

      await assertPassive(
        '.product-card__description'
      );

      await openGallery(
        `.media-gallery .lightgallery-item[href="/media/${ids.productImage}"]`
      );

      await assertImage('.lg-current img.lg-image');

      await closeGallery();
    });

    await t.test('PDF downloads without iframe', async () => {
      const selector =
        `.archive-download-item[href="/media/${ids.pdf}"]`;

      await page.waitForSelector(selector);

      const attributes = await page.$eval(
        selector,
        element => ({
          download: element.hasAttribute('download'),
          iframe: element.hasAttribute('data-iframe'),
          gallery: element.classList.contains(
            'lightgallery-item'
          )
        })
      );

      assert.equal(attributes.download, true);
      assert.equal(attributes.iframe, false);
      assert.equal(attributes.gallery, false);

      const downloadDir = path.join(
        fixture.root,
        'browser-downloads'
      );

      mkdirSync(downloadDir, { mode: 0o700 });

      const client = await page.createCDPSession();

      try {
        await client.send(
          'Page.setDownloadBehavior',
          {
            behavior: 'allow',
            downloadPath: downloadDir
          }
        );

        await page.waitForFunction(selector => {
          const element =
            document.querySelector(selector);

          if (!element) {
            return false;
          }

          const rect =
            element.getBoundingClientRect();

          const target = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2
          );

          return target === element ||
            element.contains(target);
        }, {}, selector);

        await page.click(selector);

        const { readdir } = await import(
          'node:fs/promises'
        );

        let downloaded;

        for (let attempt = 0; attempt < 100; attempt++) {
          const files = await readdir(downloadDir);

          downloaded = files.find(
            name => name.endsWith('.pdf')
          );

          if (downloaded) {
            break;
          }

          await new Promise(
            resolve => setTimeout(resolve, 100)
          );
        }

        assert.ok(
          downloaded,
          'PDF download did not complete'
        );

        assert.deepEqual(
          readFileSync(
            path.join(downloadDir, downloaded)
          ),
          fixture.readMedia('document.pdf')
        );

        assert.equal(
          await page.$('.lg-outer.lg-visible'),
          null
        );
      }
      finally {
        await client.detach();
      }
    });

    await t.test('Media gallery source caption', async () => {
      await navigate(`${campaignRoute}/media`);

      await openGallery(
        `.media-gallery .lightgallery-item[href="/media/${ids.galleryImage}"]`
      );

      await waitText(
        markers.galleryTitle,
        '.lg-sub-html'
      );

      const caption = await page.$eval(
        '.lg-sub-html',
        element => ({
          text: element.textContent,
          strong: element.querySelectorAll('strong')
            .length,
          href: element.querySelector('a')?.href
        })
      );

      assert.equal(caption.strong, 0);

      assert.ok(
        caption.text.includes(markers.galleryTitle)
      );

      assert.ok(caption.href);

      const url = new URL(caption.href);

      assert.equal(url.origin, base);

      assert.match(
        url.pathname,
        /^\/posts\/(?:[^/]*-)?9102$/
      );

      await closeGallery();
    });

    await t.test('Campaign summary and rewards', async () => {
      await navigate(`${campaignRoute}/about`);

      await waitText(
        markers.campaignText,
        '.about-campaign__summary'
      );

      await waitText(
        markers.rewardText,
        '.reward-card__content'
      );

      await assertPassive(
        '.about-campaign__summary'
      );

      await assertPassive(
        '.reward-card__content'
      );
    });

    await t.test('Post search and recovery', async () => {
      await navigate(`${campaignRoute}/posts`);

      await search(markers.search);

      await page.waitForFunction(() =>
        document.querySelectorAll('.post-card')
          .length === 1
      );

      await waitText(
        markers.richText,
        '.post-card__content'
      );

      await search('');

      await page.waitForFunction(() =>
        document.querySelectorAll('.post-card')
          .length === 5
      );
    });

    await t.test('Collection search and recovery', async () => {
      await navigate(`${campaignRoute}/collections`);

      await waitText(
        'Synthetic browser collection',
        '.collection-card'
      );

      await search('collectionbrowsercanary');

      await page.waitForFunction(() =>
        document.querySelectorAll('.collection-card')
          .length === 1
      );

      await search('nonexistentcollectionmarker');

      await page.waitForFunction(() =>
        document.querySelectorAll('.collection-card')
          .length === 0
      );

      await search('');

      await waitText(
        'Synthetic browser collection',
        '.collection-card'
      );
    });

    await t.test(
      'Invalid search error and recovery',
      { timeout: 45000 },
      async () => {
        expected400 = true;

        try {
          console.log(
            '[search] Preparing oversized search URL'
          );

          const invalid = new URL(
            `${campaignRoute}/posts`,
            base
          );

          invalid.searchParams.set(
            'filter_search',
            'a'.repeat(513)
          );

          console.log(
            '[search] Navigating to invalid search'
          );

          const [response] = await Promise.all([
            page.waitForResponse(
              response =>
                response.status() === 400 &&
                new URL(response.url()).pathname ===
                  `/api/campaigns/${ids.campaign}/posts`,
              { timeout: TIMEOUT }
            ),

            page.goto(invalid.href, {
              waitUntil: 'domcontentloaded',
              timeout: TIMEOUT
            })
          ]);

          console.log(
            '[search] HTTP 400 received'
          );

          assert.equal(response.status(), 400);

          console.log(
            '[search] Browser HTTP status verified'
          );

          // Verify the response body independently.
          // Avoid Chromium response-body retrieval
          // during React route synchronization.
          const verification = await fetch(
            response.url(),
            {
              signal: AbortSignal.timeout(5000),
              redirect: 'error'
            }
          );

          assert.equal(verification.status, 400);

          assert.deepEqual(
            await verification.json(),
            { error: 'Invalid search parameters' }
          );

          console.log(
            '[search] Independent response body verified'
          );

          console.log(
            '[search] Checking visible error message'
          );

          await page.waitForFunction(
            () => Array.from(
              document.querySelectorAll('[role="alert"]')
            ).some(element =>
              element.textContent.includes(
                'Invalid search or request parameters'
              )
            ),
            { timeout: TIMEOUT }
          );

          console.log(
            '[search] Error message verified'
          );
        }
        finally {
          expected400 = false;
        }

        console.log(
          '[search] Recovering through search input'
        );

        await search(markers.search);

        await page.waitForFunction(
          marker => {
            const cards = document.querySelectorAll(
              '.post-card'
            );

            return cards.length === 1 &&
              cards[0].textContent.includes(marker) &&
              !document.querySelector('[role="alert"]');
          },
          { timeout: TIMEOUT },
          markers.richText
        );

        console.log(
          '[search] Valid search recovery verified'
        );
      }
    );

    await t.test('Previous and next navigation', async () => {
      await navigate(
        `/posts/${ids.richPost}?` +
        'search=synthetic&sort_by=latest'
      );

      await waitText(
        markers.richText,
        '.post-card__content'
      );

      await page.waitForSelector(
        '.post-nav__previous',
        { visible: true }
      );

      await page.click('.post-nav__previous');

      await page.waitForFunction(
        id => !window.location.pathname.endsWith(id),
        {},
        ids.richPost
      );

      await page.waitForSelector(
        '.post-nav__next',
        { visible: true }
      );

      await page.click('.post-nav__next');

      await waitText(
        markers.richText,
        '.post-card__content'
      );

      assert.ok(
        new URL(page.url()).pathname
          .endsWith(ids.richPost)
      );
    });

    await t.test('No unexpected browser activity', async () => {
      assert.equal(
        await page.evaluate(
          () => window.__archiveMarkerExecuted
        ),
        false
      );

      const diagnostics = {
        jsErrors,
        consoleErrors,
        externalRequests,
        httpErrors,
        failedRequests
      };

      for (const [name, entries] of Object.entries(
        diagnostics
      )) {
        console.log(`${name}: ${entries.length}`);

        for (const entry of entries.slice(0, 10)) {
          console.log(`  ${entry}`);
        }
      }

      assert.deepEqual(jsErrors, []);
      assert.deepEqual(consoleErrors, []);
      assert.deepEqual(externalRequests, []);
      assert.deepEqual(httpErrors, []);
      assert.deepEqual(failedRequests, []);
    });

    await t.test('Archive data unchanged', () => {
      assert.deepEqual(snapshot(), original);

      assert.equal(
        inspectionDB.pragma(
          'integrity_check',
          { simple: true }
        ),
        'ok'
      );
    });

    await page.close();
  }
);
