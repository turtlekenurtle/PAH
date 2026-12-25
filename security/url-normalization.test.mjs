import { test } from 'node:test';
import assert from 'node:assert/strict';
import URLHelper from '../dist/utils/URLHelper.js';

const postCases = [
  'https://www.patreon.com/posts/slug-123456',
  'https://www.patreon.com/posts/123456',
  'https://www.patreon.com/c/creator/posts/slug-123456',
  'https://www.patreon.com/cw/creator/posts/slug-123456',
  'https://www.patreon.com/creator/posts/slug-123456',
  'https://www.patreon.com/c/creator/posts/123456',
  'https://www.patreon.com/creator/posts/123456',
  'https://www.patreon.com/c/creator/posts/slug-123456?utm_source=share'
];

for (const url of postCases) {
  test(`analyze post URL ${url}`, () => {
    const analysis = URLHelper.analyzeURL(url);
    assert.equal(analysis?.type, 'post');
    assert.equal(analysis?.postId, '123456');
  });
}

test('creator posts collection URLs remain campaign targets', () => {
  assert.deepEqual(
    URLHelper.analyzeURL('https://www.patreon.com/c/creator/posts'),
    { type: 'postsByUser', vanity: 'creator' }
  );
  assert.deepEqual(
    URLHelper.analyzeURL('https://www.patreon.com/creator/posts'),
    { type: 'postsByUser', vanity: 'creator' }
  );
});

test('unsupported creator-prefixed Patreon URL is not treated as a custom domain', () => {
  assert.equal(URLHelper.analyzeURL('https://www.patreon.com/c/creator/unrecognized'), null);
});
