import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';

import Database from 'better-sqlite3';
import { parseFragment } from 'parse5';

import {
  WebServer
} from '../dist/browse/server/WebServer.js';

import {
  createSyntheticArchive
} from './fixtures/synthetic-archive.mjs';

function assertPassiveHTML(html) {
  assert.equal(typeof html, 'string');

  const root = parseFragment(html);
  const elements = allElements(root);

  const forbidden = new Set([
    'script', 'iframe', 'object', 'embed', 'svg', 'math',
    'style', 'template', 'form', 'input', 'base', 'link'
  ]);
  assert.equal(elements.filter(node => forbidden.has(node.tagName)).length, 0);

  for (const element of elements) {
    for (const { name } of element.attrs || []) {
      assert.ok(
        !/^on/i.test(name),
        `Unexpected event attribute: ${name}`
      );

      assert.ok(
        ![
          'style',
          'srcset',
          'srcdoc',
          'data-sub-html',
          'data-video',
          'data-iframe',
          'data-poster',
          'data-src'
        ].includes(name),
        `Unexpected attribute: ${name}`
      );
    }
  }

  for (const image of elements.filter(node => node.tagName === 'img')) {
    const src = attribute(image, 'src');

    assert.ok(src);
    assert.ok(src.startsWith('/media/'));
  }

  return root;
}

function allElements(root) {
  const result = [];
  const pending = [...(root.childNodes || [])].reverse();

  while (pending.length) {
    const node = pending.pop();
    if (!node.tagName) continue;
    result.push(node);
    for (let index = (node.childNodes || []).length - 1; index >= 0; index--) {
      pending.push(node.childNodes[index]);
    }
  }

  return result;
}

function attribute(node, name) {
  return node.attrs?.find(attr => attr.name === name)?.value;
}

function textContent(node) {
  const pending = [node];
  let text = '';
  while (pending.length) {
    const current = pending.pop();
    if (current.nodeName === '#text') {
      text += current.value;
      continue;
    }
    const children = current.childNodes || [];
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push(children[index]);
    }
  }
  return text;
}

function matching(root, tagName, predicate = () => true) {
  return allElements(root).filter(node =>
    (!tagName || node.tagName === tagName) && predicate(node)
  );
}

function hasClass(node, className) {
  return (attribute(node, 'class') || '').split(/\s+/).includes(className);
}

test('Populated archive HTTP integration', async t => {
  const fixture = await createSyntheticArchive();

  const { ids, markers } = fixture;

  let server;
  let inspectionDB;

  t.after(async () => {
    try {
      inspectionDB?.close();
    }
    finally {
      try {
        if (server) {
          await server.stop();
        }
      }
      finally {
        fixture.cleanup();
      }
    }

    assert.equal(
      existsSync(fixture.root),
      false
    );
  });

  inspectionDB = new Database(
    fixture.dbFile,
    { readonly: true }
  );

  server = new WebServer({
    dataDir: fixture.root
  });

  await server.start();

  const port = server.getConfig().port;

  assert.ok(
    Number.isInteger(port) && port > 0
  );

  const base = `http://127.0.0.1:${port}`;

  async function request(route, options = {}) {
    assert.ok(route.startsWith('/'));
    assert.ok(!route.startsWith('//'));

    return fetch(`${base}${route}`, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
  }

  async function json(route) {
    const response = await request(route);

    assert.equal(
      response.status,
      200,
      `Unexpected HTTP status for ${route}`
    );

    assert.match(
      response.headers.get('content-type') || '',
      /^application\/json/i
    );

    return response.json();
  }

  await t.test('Populated campaign inventory', async () => {
    const result = await json('/api/campaigns');

    assert.equal(result.total, 1);
    assert.equal(result.campaigns.length, 1);

    const campaign = result.campaigns[0];

    assert.equal(campaign.id, ids.campaign);
    assert.equal(campaign.postCount, 5);
    assert.equal(campaign.productCount, 1);

    const root = assertPassiveHTML(
      campaign.summary
    );

    assert.ok(
      textContent(root).includes(markers.campaignText)
    );
  });

  await t.test('Campaign detail sanitization', async () => {
    const campaign = await json(
      `/api/campaigns/${ids.campaign}`
    );

    assert.equal(campaign.id, ids.campaign);

    const root = assertPassiveHTML(
      campaign.summary
    );

    assert.ok(
      textContent(root).includes(markers.campaignText)
    );
  });

  await t.test('Reward description sanitization', async () => {
    const campaign = await json(
      `/api/campaigns/${ids.campaign}`
    );

    assert.equal(campaign.rewards.length, 1);

    const reward = campaign.rewards[0];

    assert.equal(reward.id, ids.reward);

    const root = assertPassiveHTML(
      reward.description
    );

    assert.ok(
      textContent(root).includes(markers.rewardText)
    );

    assert.equal(matching(root, 'img').length, 0);
  });

  await t.test('Populated post inventory', async () => {
    const result = await json(
      `/api/campaigns/${ids.campaign}/posts`
    );

    assert.equal(result.total, 5);
    assert.equal(result.items.length, 5);

    for (const post of result.items) {
      assertPassiveHTML(post.content);
    }
  });

  await t.test('Post detail sanitization', async () => {
    const result = await json(
      `/api/posts/${ids.richPost}`
    );

    assert.ok(result.post);
    assert.equal(result.post.id, ids.richPost);

    const root = assertPassiveHTML(
      result.post.content
    );

    assert.ok(
      textContent(root).includes(markers.richText)
    );

    assert.equal(
      textContent(matching(root, 'strong')[0]),
      'Preserved formatting'
    );
  });

  await t.test('Trusted inline gallery reconstruction', async () => {
    const { post } = await json(
      `/api/posts/${ids.richPost}`
    );

    const root = assertPassiveHTML(post.content);

    const images = matching(root, 'img');
    assert.equal(images.length, 1);

    assert.equal(
      attribute(images[0], 'src'),
      `/media/${ids.inlineImage}`
    );

    const galleryAnchors = matching(root, 'a', node => hasClass(node, 'lightgallery-item'));
    assert.equal(
      galleryAnchors.length,
      1
    );

    assert.equal(
      attribute(galleryAnchors[0], 'href'),
      `/media/${ids.inlineImage}`
    );

    const wrappers = matching(root, null, node => hasClass(node, 'post-card__inline-media-wrapper'));
    assert.equal(
      wrappers.length,
      1
    );

    assert.equal(
      matching(root, 'div', node => hasClass(node, 'lightgallery-item')).length,
      0
    );

    assert.equal(post.images.length, 0);
  });

  await t.test('External image removed', async () => {
    const { post } = await json(
      `/api/posts/${ids.richPost}`
    );

    const root = assertPassiveHTML(post.content);

    assert.equal(
      matching(root, 'img', element =>
        attribute(element, 'src') === markers.remoteImage
      ).length,
      0
    );
  });

  await t.test('External hyperlink isolation', async () => {
    const { post } = await json(
      `/api/posts/${ids.richPost}`
    );

    const root = parseFragment(post.content);

    const link = matching(root, 'a', element =>
      attribute(element, 'href') === markers.externalLink
    )[0];

    assert.ok(link);

    assert.equal(
      attribute(link, 'target'),
      '_blank'
    );

    assert.equal(
      attribute(link, 'rel'),
      'noopener noreferrer'
    );
  });

  await t.test('Local attachment link rewriting', async () => {
    const { post } = await json(
      `/api/posts/${ids.richPost}`
    );

    const root = parseFragment(post.content);

    const link = matching(root, 'a', element =>
      textContent(element) === 'Local attachment'
    )[0];

    assert.ok(link);

    assert.equal(
      attribute(link, 'href'),
      `/media/${ids.attachment}`
    );

    assert.equal(
      attribute(link, 'target'),
      undefined
    );
  });

  await t.test('Archived post link rewriting', async () => {
    const { post } = await json(
      `/api/posts/${ids.richPost}`
    );

    const root = parseFragment(post.content);

    const link = matching(root, 'a', element =>
      textContent(element) === 'Local post'
    )[0];

    assert.ok(link);

    assert.equal(
      attribute(link, 'href'),
      `/posts/${ids.galleryPost}`
    );
  });

  await t.test('Post list and detail consistency', async () => {
    const list = await json(
      `/api/campaigns/${ids.campaign}/posts`
    );

    const { post } = await json(
      `/api/posts/${ids.richPost}`
    );

    const listed = list.items.find(
      item => item.id === ids.richPost
    );

    assert.ok(listed);

    assert.equal(
      listed.content,
      post.content
    );

    assert.deepEqual(
      listed.images,
      post.images
    );
  });

  await t.test('Product list sanitization', async () => {
    const result = await json(
      `/api/campaigns/${ids.campaign}/products`
    );

    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);

    const product = result.items[0];

    assert.equal(product.id, ids.product);

    const root = assertPassiveHTML(
      product.description
    );

    assert.ok(
      textContent(root).includes(markers.productText)
    );

    assert.equal(matching(root, 'img').length, 0);
  });

  await t.test('Product detail sanitization', async () => {
    const product = await json(
      `/api/products/${ids.product}`
    );

    assert.equal(product.id, ids.product);

    const root = assertPassiveHTML(
      product.description
    );

    assert.ok(
      textContent(root).includes(markers.productText)
    );

    assert.equal(matching(root, 'img').length, 0);
  });

  await t.test('Product list and detail consistency', async () => {
    const list = await json(
      `/api/campaigns/${ids.campaign}/products`
    );

    const product = await json(
      `/api/products/${ids.product}`
    );

    assert.equal(
      list.items[0].description,
      product.description
    );
  });

  await t.test('Post full-text search over HTTP', async () => {
    const query = new URLSearchParams({
      search: markers.search
    });

    const result = await json(
      `/api/campaigns/${ids.campaign}/posts?${query}`
    );

    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);

    assert.equal(
      result.items[0].id,
      ids.richPost
    );
  });

  await t.test('Product full-text search over HTTP', async () => {
    const query = new URLSearchParams({
      search: 'synthetic'
    });

    const result = await json(
      `/api/campaigns/${ids.campaign}/products?${query}`
    );

    assert.equal(result.total, 1);

    assert.equal(
      result.items[0].id,
      ids.product
    );
  });

  await t.test('Populated media gallery inventory', async () => {
    const result = await json(
      `/api/campaigns/${ids.campaign}/media`
    );

    const actual = result.items
      .map(item => item.id)
      .sort();

    const expected = [
      ids.inlineImage,
      ids.galleryImage,
      ids.video,
      ids.audio,
      ids.pdf,
      ids.productImage
    ].sort();

    assert.equal(result.total, expected.length);

    assert.deepEqual(actual, expected);
  });

  await t.test('Gallery title remains literal metadata', async () => {
    const result = await json(
      `/api/campaigns/${ids.campaign}/media`
    );

    const image = result.items.find(
      item => item.id === ids.galleryImage
    );

    assert.ok(image);

    assert.equal(
      image.source.title,
      markers.galleryTitle
    );
  });

  await t.test('External embed metadata preserved', async () => {
    const { post } = await json(
      `/api/posts/${ids.embedPost}`
    );

    assert.ok(post.embed);

    assert.equal(
      post.embed.provider,
      'YouTube'
    );

    assert.equal(
      post.embed.url,
      markers.youtubeURL
    );

    assert.ok(!post.embed.downloaded?.path);
  });

  for (const [name, id, filename, mimeType] of [
    [
      'Inline image',
      ids.inlineImage,
      'image.png',
      'image/png'
    ],
    [
      'Gallery image',
      ids.galleryImage,
      'image.png',
      'image/png'
    ],
    [
      'Product image',
      ids.productImage,
      'image.png',
      'image/png'
    ],
    [
      'Downloaded video',
      ids.video,
      'video.webm',
      'video/webm'
    ],
    [
      'Downloaded audio',
      ids.audio,
      'audio.wav',
      'audio/wav'
    ]
  ]) {
    await t.test(`${name}: secure media delivery`, async () => {
      const response = await request(
        `/media/${id}`
      );

      assert.equal(response.status, 200);

      assert.equal(
        response.headers.get('content-type'),
        mimeType
      );

      assert.equal(
        response.headers.get('content-disposition'),
        'inline'
      );

      assert.equal(
        response.headers.get('x-content-type-options'),
        'nosniff'
      );

      assert.equal(
        response.headers.get('cross-origin-resource-policy'),
        'same-origin'
      );

      assert.deepEqual(
        Buffer.from(await response.arrayBuffer()),
        fixture.readMedia(filename)
      );
    });
  }

  await t.test('Thumbnail delivery', async () => {
    const response = await request(
      `/media/${ids.galleryImage}?t=1`
    );

    assert.equal(response.status, 200);

    assert.equal(
      response.headers.get('content-type'),
      'image/png'
    );

    assert.deepEqual(
      Buffer.from(await response.arrayBuffer()),
      fixture.readMedia('thumbnail.png')
    );
  });

  for (const [name, id, filename] of [
    ['Video', ids.video, 'video.webm'],
    ['Audio', ids.audio, 'audio.wav']
  ]) {
    await t.test(`${name}: byte-range streaming`, async () => {
      const expected = fixture.readMedia(filename);

      const response = await request(
        `/media/${id}`,
        {
          headers: {
            Range: 'bytes=0-99'
          }
        }
      );

      assert.equal(response.status, 206);

      assert.equal(
        response.headers.get('content-range'),
        `bytes 0-99/${expected.length}`
      );

      assert.deepEqual(
        Buffer.from(await response.arrayBuffer()),
        expected.subarray(0, 100)
      );
    });
  }

  for (const [name, id, filename] of [
    [
      'Text attachment',
      ids.attachment,
      'attachment.txt'
    ],
    [
      'PDF document',
      ids.pdf,
      'document.pdf'
    ]
  ]) {
    await t.test(`${name}: forced download`, async () => {
      const response = await request(
        `/media/${id}`
      );

      assert.equal(response.status, 200);

      assert.match(
        response.headers.get('content-disposition') || '',
        /^attachment(?:;|$)/i
      );

      assert.deepEqual(
        Buffer.from(await response.arrayBuffer()),
        fixture.readMedia(filename)
      );
    });
  }

  await t.test('Browser security headers retained', async () => {
    const response = await request(
      `/posts/${ids.richPost}`
    );

    assert.equal(response.status, 200);

    const csp =
      response.headers.get(
        'content-security-policy'
      ) || '';

    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-src 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /connect-src 'self'/);

    assert.equal(
      response.headers.get('referrer-policy'),
      'no-referrer'
    );

    await response.text();
  });

  await t.test('Original archived HTML remains unchanged', () => {
    const row = inspectionDB.prepare(`
      SELECT details FROM content
      WHERE content_id = ?
        AND content_type = 'post'
    `).get(ids.richPost);

    const stored = JSON.parse(row.details);

    assert.equal(
      stored.content,
      fixture.entities.posts[0].content
    );

    assert.ok(
      stored.content.includes('<script>')
    );
  });

  await t.test('Database inventory remains unchanged', () => {
    assert.equal(
      inspectionDB.prepare(
        'SELECT COUNT(*) AS n FROM content'
      ).get().n,
      6
    );

    assert.equal(
      inspectionDB.prepare(
        'SELECT COUNT(*) AS n FROM content_media'
      ).get().n,
      7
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

  await t.test('Server remains operational', async () => {
    const result = await json('/api/campaigns');

    assert.equal(result.total, 1);
  });
});
