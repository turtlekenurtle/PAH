import assert from 'node:assert/strict';
import { test } from 'node:test';

import Database from 'better-sqlite3';

import {
  MAX_ARCHIVE_SEARCH_LENGTH,
  MAX_ARCHIVE_SEARCH_TERMS,
  ArchiveSearchPolicyError,
  normalizeArchiveSearch,
  readArchiveSearch,
  buildArchiveSearchExpression
} from '../dist/utils/ArchiveSearchPolicy.js';

for (const value of [
  undefined,
  '',
  ' ',
  '   '
]) {
  test(`search: empty ${JSON.stringify(value)}`, () => {
    assert.equal(
      normalizeArchiveSearch(value),
      undefined
    );

    assert.equal(
      buildArchiveSearchExpression(value),
      undefined
    );
  });
}

for (const value of [
  null,
  false,
  true,
  123,
  {},
  [],
  ['example'],
  'example\n',
  'example\r',
  'example\t',
  'example\u0000',
  'example\u007f',
  'example\u0085',
  'a'.repeat(MAX_ARCHIVE_SEARCH_LENGTH + 1),
  Array(MAX_ARCHIVE_SEARCH_TERMS + 1)
    .fill('a').join(' ')
]) {
  test(`search: reject ${JSON.stringify(value)}`, () => {
    assert.throws(
      () => normalizeArchiveSearch(value),
      ArchiveSearchPolicyError
    );
  });
}

for (const [input, expected] of [
  ['example', 'example'],
  [' example ', 'example'],
  ['chapter one', 'chapter one'],
  ['chapter-one', 'chapter-one'],
  ['video.mp4', 'video.mp4'],
  ['日本語', '日本語'],
  ['العربية', 'العربية'],
  ['Example & test', 'Example & test'],
  ['"quoted title"', '"quoted title"'],
  ['a'.repeat(512), 'a'.repeat(512)]
]) {
  test(`search: normalize ${input}`, () => {
    assert.equal(
      normalizeArchiveSearch(input),
      expected
    );
  });
}

test('search: maximum permitted term count', () => {
  const value = Array(MAX_ARCHIVE_SEARCH_TERMS)
    .fill('a').join(' ');

  assert.equal(
    normalizeArchiveSearch(value),
    value
  );
});

for (const [input, expected] of [
  ['example', '"example"'],
  ['chapter one', '"chapter" AND "one"'],
  ['chapter   one', '"chapter" AND "one"'],
  ['chapter-one', '"chapter-one"'],
  ['video.mp4', '"video.mp4"'],
  ['AND', '"AND"'],
  ['OR', '"OR"'],
  ['NOT', '"NOT"'],
  ['a OR b', '"a" AND "OR" AND "b"'],
  ['title:example', '"title:example"'],
  ['example*', '"example*"'],
  ['a"b', '"a""b"'],
  ['日本語', '"日本語"']
]) {
  test(`search: expression ${input}`, () => {
    assert.equal(
      buildArchiveSearchExpression(input),
      expected
    );
  });
}

for (const [query, expected] of [
  ['', undefined],
  ['p=1&n=20', undefined],
  ['search=', undefined],
  ['search=+++', undefined],
  ['search=example', 'example'],
  ['search=chapter+one', 'chapter one'],
  ['%73earch=example', 'example'],
  ['search=example&p=1', 'example']
]) {
  test(`search: HTTP parameter ${query}`, () => {
    assert.equal(
      readArchiveSearch(
        new URLSearchParams(query)
      ),
      expected
    );
  });
}

for (const query of [
  'search=a&search=b',
  'search=a&search=a',
  'search=a&search=',
  'search=&search=',
  'search=a&%73earch=b',
  'search=%00',
  'search=%0a',
  'search=%0d',
  'search=%09'
]) {
  test(`search: reject HTTP parameter ${query}`, () => {
    assert.throws(
      () => readArchiveSearch(
        new URLSearchParams(query)
      ),
      ArchiveSearchPolicyError
    );
  });
}

test('search: errors do not disclose input', () => {
  const marker = 'SYNTHETIC_PRIVATE_SEARCH';

  assert.throws(
    () => normalizeArchiveSearch(marker + '\n'),
    error => {
      assert.equal(
        error.message,
        'Invalid search parameters'
      );

      assert.ok(
        !error.message.includes(marker)
      );

      return true;
    }
  );
});

function withFTS(callback) {
  const db = new Database(':memory:');

  try {
    db.exec(`
      CREATE VIRTUAL TABLE documents
      USING fts5(title, body);
    `);

    const insert = db.prepare(`
      INSERT INTO documents(title, body)
      VALUES (?, ?)
    `);

    insert.run(
      'Chapter one',
      'Synthetic example video.mp4'
    );

    insert.run(
      'Chapter two',
      'Synthetic example audio.wav'
    );

    insert.run(
      'Unicode document',
      '日本語 العربية'
    );

    insert.run(
      'Literal operators',
      'AND OR NOT'
    );

    callback(db);
  }
  finally {
    db.close();
  }
}

function search(db, value) {
  const expression =
    buildArchiveSearchExpression(value);

  assert.equal(typeof expression, 'string');

  return db.prepare(`
    SELECT title
    FROM documents
    WHERE documents MATCH ?
    ORDER BY rowid
  `).all(expression).map(row => row.title);
}

for (const [input, expected] of [
  [
    'chapter',
    ['Chapter one', 'Chapter two']
  ],
  [
    'chapter one',
    ['Chapter one']
  ],
  [
    'chapter-one',
    ['Chapter one']
  ],
  [
    'video.mp4',
    ['Chapter one']
  ],
  [
    'audio.wav',
    ['Chapter two']
  ],
  [
    '日本語',
    ['Unicode document']
  ],
  [
    'العربية',
    ['Unicode document']
  ],
  [
    'AND',
    ['Literal operators']
  ],
  [
    'OR',
    ['Literal operators']
  ],
  [
    'NOT',
    ['Literal operators']
  ],
  [
    'chapter OR audio',
    []
  ],
  [
    'missingterm',
    []
  ]
]) {
  test(`search: SQLite results ${input}`, () => {
    withFTS(db => {
      assert.deepEqual(
        search(db, input),
        expected
      );
    });
  });
}

for (const input of [
  '"',
  '""',
  "'",
  '(',
  ')',
  '*',
  ':',
  '-',
  '...',
  'example OR',
  'NOT example',
  'NEAR(',
  'title:',
  'example"',
  '"example',
  'example)',
  'title:example',
  'example*',
  'a+b',
  'a/b',
  'a\\b',
  '<script>',
  'a"b',
  'a'.repeat(512)
]) {
  test(`search: SQLite syntax safety ${input}`, () => {
    withFTS(db => {
      assert.doesNotThrow(
        () => search(db, input)
      );

      assert.equal(
        db.prepare(
          'SELECT COUNT(*) AS n FROM documents'
        ).get().n,
        4
      );
    });
  });
}
