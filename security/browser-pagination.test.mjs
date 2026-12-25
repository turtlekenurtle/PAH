import assert from 'node:assert/strict';
import { test } from 'node:test';

import WebUtils from '../dist/utils/WebUtils.js';

function browserPage(query, size = 20) {
  return WebUtils.getBrowserPage(
    new URLSearchParams(query),
    size
  );
}

test('browser pagination: default page', () => {
  assert.equal(browserPage(''), 1);
});

test('browser pagination: valid page', () => {
  assert.equal(browserPage('p=5'), 5);
});

test('browser pagination: gallery page', () => {
  assert.equal(browserPage('p=5', 200), 5);
});

test('browser pagination: ignore URL page size', () => {
  assert.equal(browserPage('p=5&n=999999'), 5);
});

const invalidQueries = [
  'p=',
  'p=0',
  'p=-1',
  'p=1.5',
  'p=Infinity',
  'p=NaN',
  'p=1e2',
  'p=0x10',
  'p=abc',
  'p=1&p=2',
  'p=1&%70=2',
  'p=9007199254740992',
  'p=1000000000'
];

for (const query of invalidQueries) {
  test(`browser pagination: recover ${query}`, () => {
    assert.equal(browserPage(query), 1);
  });
}

test('browser pagination: preserve supplied parameters', () => {
  const params = new URLSearchParams(
    'p=5&n=100&search=example'
  );

  const original = params.toString();

  assert.equal(
    WebUtils.getBrowserPage(params, 20),
    5
  );

  assert.equal(params.toString(), original);
});

test('browser pagination: maximum list page', () => {
  assert.equal(
    WebUtils.getMaximumBrowserPage(20),
    500001
  );
});

test('browser pagination: maximum gallery page', () => {
  assert.equal(
    WebUtils.getMaximumBrowserPage(200),
    50001
  );
});

test('browser pagination: accept maximum gallery page', () => {
  assert.equal(browserPage('p=50001', 200), 50001);
});

test('browser pagination: reject excessive gallery page', () => {
  assert.equal(browserPage('p=50002', 200), 1);
});

test('browser pagination: invalid page size', () => {
  assert.equal(
    WebUtils.getMaximumBrowserPage(0),
    1
  );

  assert.equal(browserPage('p=5', 201), 1);
});

test('strict pagination: valid request', () => {
  assert.deepEqual(
    WebUtils.getPaginationParams(
      'http://127.0.0.1/?p=2&n=20',
      20
    ),
    { limit: 20, offset: 20 }
  );
});

test('strict pagination: reject invalid request', () => {
  assert.throws(() =>
    WebUtils.getPaginationParams(
      'http://127.0.0.1/?p=-1',
      20
    )
  );
});
