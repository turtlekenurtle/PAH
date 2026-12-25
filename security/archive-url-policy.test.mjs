import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  isSafeArchiveIdentifier,
  isLocalMediaURL,
  isLocalContentURL,
  isExternalHyperlink,
  isAllowedArchiveHyperlink,
  escapeArchiveHTML
} from '../src/utils/ArchiveURLPolicy.ts';

for (const value of [
  '123456',
  'synthetic',
  'campaign:123:avatar',
  'post:123:thumbnail',
  'post:123:cover',
  'reward:123:image',
  'synthetic-media_01'
]) {
  test(`identifier: accept ${value}`, () => {
    assert.equal(
      isSafeArchiveIdentifier(value),
      true
    );
  });
}

for (const value of [
  undefined,
  null,
  123,
  '',
  '.',
  '..',
  '../outside',
  'a/b',
  'a\\b',
  'a?b',
  'a#b',
  'a%2fb',
  'a b',
  'a\nb',
  '<script>',
  'a'.repeat(257)
]) {
  test(`identifier: reject ${JSON.stringify(value)}`, () => {
    assert.equal(
      isSafeArchiveIdentifier(value),
      false
    );
  });
}

for (const value of [
  '/media/123',
  '/media/synthetic',
  '/media/123?t=1',
  '/media/123?lapid=456',
  '/media/123?t=1&lapid=456',
  '/media/123?lapid=456&t=1',
  '/media/campaign:123:avatar',
  '/media/post:123:thumbnail',
  '/media/post:123:cover',
  '/media/reward:123:image'
]) {
  test(`media URL: accept ${value}`, () => {
    assert.equal(isLocalMediaURL(value), true);
    assert.equal(
      isAllowedArchiveHyperlink(value),
      true
    );
  });
}

for (const value of [
  undefined,
  null,
  '',
  '/media/',
  '/media',
  '/media/..',
  '/media/../outside',
  '/media/a/b',
  '/media/a\\b',
  '/media/%2e%2e',
  '/media/a%2fb',
  '/media/123#fragment',
  '/media/123?',
  '/media/123?t=0',
  '/media/123?t=2',
  '/media/123?t=',
  '/media/123?t=1&t=1',
  '/media/123?t=1&%74=1',
  '/media/123?lapid=',
  '/media/123?lapid=../outside',
  '/media/123?lapid=a&lapid=b',
  '/media/123?unknown=1',
  '/media/123?t=1&',
  '/media/123?t=1=1',
  '//example.invalid/media/123',
  'https://example.invalid/media/123',
  'http://127.0.0.1:3000/media/123',
  'data:image/png;base64,AAAA',
  'blob:http://archive.invalid/test',
  ' /media/123',
  '/media/123\n'
]) {
  test(`media URL: reject ${JSON.stringify(value)}`, () => {
    assert.equal(isLocalMediaURL(value), false);
  });
}

for (const value of [
  '/posts/123',
  '/posts/example-post-123',
  '/products/456',
  '/products/example-product-456',
  '/collections/789'
]) {
  test(`content URL: accept ${value}`, () => {
    assert.equal(isLocalContentURL(value), true);
  });
}

for (const value of [
  '/api/settings/browse',
  '/posts/',
  '/posts/..',
  '/posts/../media/123',
  '/posts/a/b',
  '/posts/a?b=1',
  '/posts/a#b',
  '/posts/%2e%2e',
  '//example.invalid/posts/123',
  'https://example.invalid/posts/123',
  '/products/a"b',
  '/collections/a\\b'
]) {
  test(`content URL: reject ${value}`, () => {
    assert.equal(isLocalContentURL(value), false);
  });
}

for (const value of [
  'https://example.invalid/',
  'https://example.invalid/path',
  'https://example.invalid/path?a=1&b=2',
  'https://example.invalid/#fragment',
  'http://example.invalid/'
]) {
  test(`external link: accept ${value}`, () => {
    assert.equal(isExternalHyperlink(value), true);
    assert.equal(
      isAllowedArchiveHyperlink(value),
      true
    );
  });
}

for (const value of [
  undefined,
  null,
  '',
  'javascript:alert(1)',
  'data:text/html,test',
  'vbscript:test',
  'file:///etc/passwd',
  'ftp://example.invalid/',
  'mailto:test@example.invalid',
  'tel:123',
  '//example.invalid/',
  'https://',
  'https://user:password@example.invalid/',
  'https://user@example.invalid/',
  'https://example.invalid\\test',
  ' https://example.invalid/',
  'https://example.invalid/\n',
  'https://example.invalid/a b'
]) {
  test(`external link: reject ${JSON.stringify(value)}`, () => {
    assert.equal(isExternalHyperlink(value), false);
  });
}

test('hyperlink: reject arbitrary local endpoint', () => {
  assert.equal(
    isAllowedArchiveHyperlink('/api/settings/browse'),
    false
  );
});

test('escaping: preserve ordinary text', () => {
  assert.equal(
    escapeArchiveHTML('Example archive title'),
    'Example archive title'
  );
});

test('escaping: HTML metacharacters', () => {
  assert.equal(
    escapeArchiveHTML('&<>"\''),
    '&amp;&lt;&gt;&quot;&#39;'
  );
});

test('escaping: preserve Unicode', () => {
  assert.equal(
    escapeArchiveHTML('Example — 日本語'),
    'Example — 日本語'
  );
});

test('escaping: markup becomes text', () => {
  assert.equal(
    escapeArchiveHTML('<strong>Title</strong>'),
    '&lt;strong&gt;Title&lt;/strong&gt;'
  );
});

test('escaping: attribute delimiters', () => {
  assert.equal(
    escapeArchiveHTML('Example "quoted" title'),
    'Example &quot;quoted&quot; title'
  );
});

test('escaping: existing entities remain literal', () => {
  assert.equal(
    escapeArchiveHTML('&lt;example&gt;'),
    '&amp;lt;example&amp;gt;'
  );
});

for (const value of [
  'identifier\n',
  'identifier\r',
  'identifier\r\n',
  'identifier\u2028',
  'identifier\u2029'
]) {
  test(`identifier: reject terminator ${JSON.stringify(value)}`, () => {
    assert.equal(
      isSafeArchiveIdentifier(value),
      false
    );
  });
}

for (const value of [
  'http://localhost:3000/',
  'http://localhost.:3000/',
  'http://LOCALHOST.:3000/',
  'http://localhost../',
  'http://test.localhost./',
  'http://127.0.0.1:3000/',
  'http://127.0.0.2/',
  'http://2130706433/',
  'http://0x7f000001/',
  'http://0.0.0.0/',
  'http://[::1]/',
  'http://[::ffff:127.0.0.1]/',
  'http://test.localhost/'
]) {
  test(`external link: reject local authority ${value}`, () => {
    assert.equal(
      isExternalHyperlink(value),
      false
    );
  });
}
