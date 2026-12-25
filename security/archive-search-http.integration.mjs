import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';

import Database from 'better-sqlite3';

import DB from '../dist/browse/db/index.js';

import {
  WebServer
} from '../dist/browse/server/WebServer.js';

import {
  MAX_ARCHIVE_SEARCH_LENGTH,
  MAX_ARCHIVE_SEARCH_TERMS,
  ArchiveSearchPolicyError
} from '../dist/utils/ArchiveSearchPolicy.js';

import {
  createSyntheticArchive
} from './fixtures/synthetic-archive.mjs';

const SORT_MODES = [
  'a-z',
  'z-a',
  'latest',
  'oldest'
];

test('Populated archive search integration', async t => {
  const fixture = await createSyntheticArchive();

  let server;
  let inspectionDB;
  let applicationDB;

  t.after(async () => {
    try {
      if (server) {
        await server.stop();
      }
    }
    finally {
      try {
        applicationDB?.close();
      }
      finally {
        try {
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

  inspectionDB = new Database(fixture.dbFile);

  // Keep the independent inspection connection
  // read-only in practice, with foreign keys enabled.
  assert.equal(
    inspectionDB.pragma('foreign_keys', { simple: true }),
    1
  );

  // Use the application's existing database contract
  // for synthetic fixture writes.
  //
  // Schema 1.2.0 contains legacy foreign key mismatches.
  // Correcting those relationships requires a separate
  // versioned database migration.
  applicationDB = await DB.getInstance(
    fixture.dbFile
  );

  const campaignId = fixture.ids.campaign;

  const collections = [
    {
      id: '9401',
      type: 'collection',
      title: 'Synthetic chapter collection',
      description: 'collectionsearchcanary chapter one',
      createdAt: '2025-01-01T00:00:00.000Z',
      editedAt: null,
      numPosts: 0,
      postIds: [],
      thumbnail: null,
      raw: {}
    },
    {
      id: '9402',
      type: 'collection',
      title: 'Synthetic Unicode collection',
      description: 'Unicode 日本語 العربية',
      createdAt: '2025-01-02T00:00:00.000Z',
      editedAt: null,
      numPosts: 0,
      postIds: [],
      thumbnail: null,
      raw: {}
    }
  ];

  const campaign = applicationDB.getCampaign({
    id: campaignId
  });

  assert.ok(
    campaign,
    'Synthetic campaign must exist'
  );

  assert.equal(campaign.id, campaignId);

  const readCollection = inspectionDB.prepare(`
    SELECT campaign_id, details
    FROM collection
    WHERE collection_id = ?
  `);

  for (const collection of collections) {
    applicationDB.saveCollection(
      collection,
      campaign,
      false
    );

    // saveCollection catches database errors internally.
    // Verify persistence independently.
    const stored = readCollection.get(collection.id);

    assert.ok(
      stored,
      `Synthetic collection ${collection.id} was not saved`
    );

    assert.equal(
      stored.campaign_id,
      campaignId
    );

    assert.deepEqual(
      JSON.parse(stored.details),
      collection
    );
  }

  assert.equal(
    inspectionDB.prepare(`
      SELECT COUNT(*) AS total
      FROM collection
      WHERE campaign_id = ?
    `).get(campaignId).total,
    collections.length
  );

  assert.equal(
    inspectionDB.pragma('foreign_keys', { simple: true }),
    1
  );

  function snapshot() {
    return {
      content: inspectionDB.prepare(`
        SELECT content_id, content_type, details
        FROM content
        ORDER BY content_id, content_type
      `).all(),

      collections: inspectionDB.prepare(`
        SELECT collection_id, details
        FROM collection
        ORDER BY collection_id
      `).all(),

      media: inspectionDB.prepare(`
        SELECT *
        FROM media
        ORDER BY media_id
      `).all()
    };
  }

  const original = snapshot();

  server = new WebServer({
    dataDir: fixture.root
  });

  await server.start();

  const base =
    `http://127.0.0.1:${server.getConfig().port}`;


  const routes = {
    posts: `/api/campaigns/${campaignId}/posts`,
    products: `/api/campaigns/${campaignId}/products`,
    collections: `/api/campaigns/${campaignId}/collections`,
    content: `/api/campaigns/${campaignId}/content`
  };

  function queryURL(route, parameters = {}) {
    const url = new URL(route, base);

    for (const [name, value] of Object.entries(parameters)) {
      url.searchParams.set(name, String(value));
    }

    return url;
  }

  async function request(url, status = 200) {
    const response = await fetch(
      new URL(url, base),
      {
        signal: AbortSignal.timeout(5000),
        redirect: 'error'
      }
    );

    assert.equal(
      response.status,
      status,
      `Unexpected HTTP status: ${url}`
    );

    assert.match(
      response.headers.get('content-type') || '',
      /application\/json/
    );

    return response.json();
  }

  async function search(route, value, extra = {}) {
    return request(queryURL(route, {
      search: value,
      ...extra
    }));
  }

  await t.test('Unfiltered archive inventory', async () => {
    const posts = await request(routes.posts);
    const products = await request(routes.products);
    const collections = await request(routes.collections);

    assert.equal(posts.total, 5);
    assert.equal(products.total, 1);
    assert.equal(collections.total, 2);
  });

  await t.test('Post body search', async () => {
    const result = await search(
      routes.posts,
      'syntheticsearchcanary'
    );

    assert.equal(result.total, 1);
    assert.equal(
      result.items[0].id,
      fixture.ids.richPost
    );
  });

  await t.test('Multiple literal search terms', async () => {
    const result = await search(
      routes.posts,
      'synthetic downloaded'
    );

    assert.equal(result.total, 2);

    assert.deepEqual(
      result.items.map(item => item.id).sort(),
      [
        fixture.ids.videoPost,
        fixture.ids.audioPost
      ].sort()
    );
  });

  await t.test('Product search', async () => {
    const result = await search(
      routes.products,
      'synthetic'
    );

    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);
  });

  await t.test('Collection body search', async () => {
    const result = await search(
      routes.collections,
      'collectionsearchcanary'
    );

    assert.equal(result.total, 1);
    assert.equal(
      result.collections[0].id,
      '9401'
    );
  });

  for (const term of [
    '日本語',
    'العربية'
  ]) {
    await t.test(
      `Unicode collection search: ${term}`,
      async () => {
        const result = await search(
          routes.collections,
          term
        );

        assert.equal(result.total, 1);
        assert.equal(
          result.collections[0].id,
          '9402'
        );
      }
    );
  }

  for (const route of [
    routes.posts,
    routes.products,
    routes.collections
  ]) {
    await t.test(
      `Whitespace-only search: ${route}`,
      async () => {
        const original = await request(route);
        const blank = await search(route, '   ');

        assert.deepEqual(blank, original);
      }
    );

    await t.test(
      `No matching results: ${route}`,
      async () => {
        const result = await search(
          route,
          'nonexistentsearchmarker'
        );

        assert.equal(result.total, 0);

        assert.deepEqual(
          result.items ?? result.collections,
          []
        );
      }
    );

    for (const value of [
      '"',
      "'",
      '(',
      ')',
      '*',
      ':',
      '...',
      'synthetic OR nonexistentsearchmarker',
      'NOT synthetic',
      'NEAR(',
      'title:synthetic',
      'synthetic*',
      'synthetic"',
      '<script>'
    ]) {
      await t.test(
        `Literal syntax safety: ${route} ${value}`,
        async () => {
          const result = await search(
            route,
            value
          );

          assert.ok(
            Number.isSafeInteger(result.total)
          );

          assert.ok(
            Array.isArray(
              result.items ?? result.collections
            )
          );

          if (
            value ===
            'synthetic OR nonexistentsearchmarker'
          ) {
            assert.equal(result.total, 0);
          }
        }
      );
    }
  }

  for (const route of [
    routes.posts,
    routes.products,
    routes.collections
  ]) {
    for (const raw of [
      'search=a&search=b',
      'search=a&search=a',
      'search=a&%73earch=b',
      'search=a&search=',
      'search=%00',
      'search=%0a',
      'search=%0d',
      'search=%09'
    ]) {
      await t.test(
        `Reject invalid search: ${route} ${raw}`,
        async () => {
          const result = await request(
            `${route}?${raw}`,
            400
          );

          assert.deepEqual(result, {
            error: 'Invalid search parameters'
          });
        }
      );
    }

    for (const value of [
      'a'.repeat(MAX_ARCHIVE_SEARCH_LENGTH + 1),
      Array(
        MAX_ARCHIVE_SEARCH_TERMS + 1
      ).fill('a').join(' ')
    ]) {
      await t.test(
        `Reject search exceeding limits: ${route}`,
        async () => {
          const result = await request(
            queryURL(route, { search: value }),
            400
          );

          assert.deepEqual(result, {
            error: 'Invalid search parameters'
          });
        }
      );
    }

    await t.test(
      `Accept maximum search length: ${route}`,
      async () => {
        const result = await search(
          route,
          'a'.repeat(MAX_ARCHIVE_SEARCH_LENGTH)
        );

        assert.equal(result.total, 0);
      }
    );

    await t.test(
      `Accept maximum search terms: ${route}`,
      async () => {
        const result = await search(
          route,
          Array(
            MAX_ARCHIVE_SEARCH_TERMS
          ).fill('a').join(' ')
        );

        assert.ok(
          Number.isSafeInteger(result.total)
        );
      }
    );
  }

  await t.test(
    'Reject search without supported content type',
    async () => {
      const result = await request(
        queryURL(routes.content, {
          search: 'synthetic'
        }),
        400
      );

      assert.deepEqual(result, {
        error: 'Invalid search parameters'
      });
    }
  );

  for (const sortBy of SORT_MODES) {
    await t.test(
      `Search sorting and navigation: ${sortBy}`,
      async () => {
        const result = await search(
          routes.posts,
          'synthetic',
          { sort_by: sortBy }
        );

        assert.equal(result.total, 5);
        assert.equal(result.items.length, 5);

        const ids = result.items.map(
          item => item.id
        );

        for (let index = 0; index < ids.length; index++) {
          const detail = await request(
            queryURL(`/api/posts/${ids[index]}`, {
              search: 'synthetic',
              sort_by: sortBy
            })
          );

          assert.equal(
            detail.post.id,
            ids[index]
          );

          assert.equal(
            detail.previous?.id ?? null,
            ids[index - 1] ?? null
          );

          assert.equal(
            detail.next?.id ?? null,
            ids[index + 1] ?? null
          );
        }
      }
    );

    await t.test(
      `Search pagination: ${sortBy}`,
      async () => {
        const complete = await search(
          routes.posts,
          'synthetic',
          { sort_by: sortBy }
        );

        const ids = [];

        for (let page = 1; page <= 3; page++) {
          const result = await search(
            routes.posts,
            'synthetic',
            {
              sort_by: sortBy,
              p: page,
              n: 2
            }
          );

          assert.equal(result.total, 5);

          ids.push(
            ...result.items.map(item => item.id)
          );
        }

        assert.deepEqual(
          ids,
          complete.items.map(item => item.id)
        );

        assert.equal(
          new Set(ids).size,
          ids.length
        );
      }
    );
  }

  await t.test('Internal BM25 post search', () => {
    const result = applicationDB.getContentList({
      campaign: campaignId,
      type: 'post',
      search: 'synthetic',
      sortBy: 'best_match',
      limit: 20,
      offset: 0
    });

    assert.equal(result.total, 5);
    assert.equal(result.items.length, 5);

    const expected = inspectionDB.prepare(`
      SELECT content.content_id AS id
      FROM post_fts
      JOIN post_fts_source
        ON post_fts_source.fts_rowid = post_fts.rowid
      JOIN content
        ON content.content_id = post_fts_source.post_id
      WHERE post_fts MATCH ?
        AND content.content_type = 'post'
        AND content.campaign_id = ?
      ORDER BY bm25(post_fts) ASC,
        content.content_id ASC
    `).all('"synthetic"', campaignId);

    assert.deepEqual(
      result.items.map(item => item.id),
      expected.map(item => item.id)
    );
  });

  await t.test('Internal BM25 product search', () => {
    const result = applicationDB.getContentList({
      campaign: campaignId,
      type: 'product',
      search: 'synthetic',
      sortBy: 'best_match',
      limit: 20,
      offset: 0
    });

    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);
  });

  await t.test(
    'Reject internal relevance sort without search',
    () => {
      assert.throws(
        () => applicationDB.getContentList({
          type: 'post',
          sortBy: 'best_match'
        }),
        ArchiveSearchPolicyError
      );
    }
  );

  await t.test(
    'Reject unsupported internal FTS content type',
    () => {
      assert.throws(
        () => applicationDB.getContentList({
          type: 'unsupported',
          search: 'synthetic'
        }),
        ArchiveSearchPolicyError
      );
    }
  );

  await t.test(
    'Reject invalid post navigation search',
    async () => {
      const result = await request(
        `/api/posts/${fixture.ids.richPost}` +
        '?search=a&search=b',
        400
      );

      assert.deepEqual(result, {
        error: 'Invalid search parameters'
      });
    }
  );

  await t.test('Archive data remains unchanged', () => {
    assert.deepEqual(
      snapshot(),
      original
    );
  });

  await t.test('Database integrity preserved', () => {
    assert.equal(
      inspectionDB.prepare(
        'PRAGMA integrity_check'
      ).get().integrity_check,
      'ok'
    );
  });

  await t.test('Server remains operational', async () => {
    const result = await request(routes.posts);

    assert.equal(result.total, 5);
  });
});
