import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  parseMediaRange,
  getMediaResponsePolicy,
  isSafeInlineMediaType
} from '../src/utils/MediaResponsePolicy.ts';

test('media range: absent header', () => {
  assert.deepEqual(
    parseMediaRange(undefined, 1000),
    { kind: 'full' }
  );
});

const validRanges = [
  ['bytes=0-99', 1000, 0, 99],
  ['bytes=100-199', 1000, 100, 199],
  ['bytes=100-', 1000, 100, 999],
  ['bytes=-100', 1000, 900, 999],
  ['bytes=-2000', 1000, 0, 999],
  ['bytes=900-2000', 1000, 900, 999],
  ['bytes=999-', 1000, 999, 999],
  ['bytes=0-0', 1000, 0, 0],
  ['bytes=0-', 1, 0, 0]
];

for (const [header, size, start, end] of validRanges) {
  test(`media range: accept ${header} size ${size}`, () => {
    assert.deepEqual(
      parseMediaRange(header, size),
      {
        kind: 'partial',
        range: { start, end }
      }
    );
  });
}

const invalidRanges = [
  '',
  'bytes=',
  'bytes=-',
  'bytes=-0',
  'bytes=200-100',
  'bytes=1000-',
  'bytes=2000-3000',
  'bytes=0-99,200-299',
  'bytes=abc-def',
  'bytes=1.5-10',
  'bytes=+1-10',
  'bytes=0-10\n',
  'bytes= 0-10',
  'items=0-10',
  'bytes=9007199254740992-',
  'bytes=0-9007199254740992',
  'bytes=-9007199254740992',
  `bytes=${'9'.repeat(200)}-`,
  null,
  123,
  ['bytes=0-10']
];

for (const header of invalidRanges) {
  test(`media range: reject ${JSON.stringify(header)}`, () => {
    assert.deepEqual(
      parseMediaRange(header, 1000),
      { kind: 'invalid' }
    );
  });
}

test('media range: empty file without range', () => {
  assert.deepEqual(
    parseMediaRange(undefined, 0),
    { kind: 'full' }
  );
});

test('media range: empty file with range', () => {
  assert.deepEqual(
    parseMediaRange('bytes=0-', 0),
    { kind: 'invalid' }
  );
});

for (const size of [-1, NaN, Infinity, 1.5]) {
  test(`media range: invalid file size ${size}`, () => {
    assert.deepEqual(
      parseMediaRange(undefined, size),
      { kind: 'invalid' }
    );
  });
}

const safeTypes = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/flac'
];

for (const type of safeTypes) {
  test(`media MIME: inline ${type}`, () => {
    assert.equal(isSafeInlineMediaType(type), true);

    assert.deepEqual(
      getMediaResponsePolicy(type),
      {
        contentType: type,
        disposition: 'inline'
      }
    );
  });
}

const attachmentTypes = [
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/pdf',
  'application/xml',
  'text/xml',
  'application/zip',
  'application/octet-stream',
  'image/unknown',
  'image/png; charset=utf-8',
  'image/png\r\nX-Injected: value',
  '',
  null,
  undefined,
  123
];

for (const type of attachmentTypes) {
  test(`media MIME: attachment ${String(type)}`, () => {
    assert.equal(isSafeInlineMediaType(type), false);

    assert.deepEqual(
      getMediaResponsePolicy(type),
      {
        contentType: 'application/octet-stream',
        disposition: 'attachment'
      }
    );
  });
}

test('media MIME: normalize uppercase type', () => {
  assert.deepEqual(
    getMediaResponsePolicy('IMAGE/PNG'),
    {
      contentType: 'image/png',
      disposition: 'inline'
    }
  );
});
