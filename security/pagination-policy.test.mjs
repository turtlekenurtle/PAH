import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  validatePagination,
  PaginationPolicyError,
  MAX_PAGE_SIZE,
  MAX_PAGINATION_OFFSET
} from '../src/utils/PaginationPolicy.ts';

function parse(query = '', defaultSize = 20) {
  return validatePagination(
    new URLSearchParams(query),
    defaultSize
  );
}

test('pagination: default values', () => {
  assert.deepEqual(parse(), {
    limit: 20,
    offset: 0
  });
});

test('pagination: explicit first page', () => {
  assert.deepEqual(parse('p=1&n=20'), {
    limit: 20,
    offset: 0
  });
});

test('pagination: second page', () => {
  assert.deepEqual(parse('p=2&n=20'), {
    limit: 20,
    offset: 20
  });
});

test('pagination: missing page', () => {
  assert.deepEqual(parse('n=50'), {
    limit: 50,
    offset: 0
  });
});

test('pagination: missing page size', () => {
  assert.deepEqual(parse('p=3'), {
    limit: 20,
    offset: 40
  });
});

test('pagination: unrelated parameters preserved', () => {
  assert.deepEqual(
    parse('search=example&sort_by=latest&p=2&n=50'),
    {
      limit: 50,
      offset: 50
    }
  );
});

for (const size of [
  1, 10, 20, 30, 50, 100, 150, 200
]) {
  test(`pagination: accept page size ${size}`, () => {
    assert.deepEqual(
      parse(`p=2&n=${size}`),
      {
        limit: size,
        offset: size
      }
    );
  });

  test(`pagination: accept default size ${size}`, () => {
    assert.deepEqual(parse('', size), {
      limit: size,
      offset: 0
    });
  });
}

test('pagination: maximum page size', () => {
  assert.deepEqual(
    parse(`n=${MAX_PAGE_SIZE}`),
    {
      limit: MAX_PAGE_SIZE,
      offset: 0
    }
  );
});

test('pagination: maximum permitted offset', () => {
  assert.deepEqual(
    parse(`p=${MAX_PAGINATION_OFFSET + 1}&n=1`),
    {
      limit: 1,
      offset: MAX_PAGINATION_OFFSET
    }
  );
});

test('pagination: reject excessive offset', () => {
  assert.throws(
    () => parse(
      `p=${MAX_PAGINATION_OFFSET + 2}&n=1`
    ),
    PaginationPolicyError
  );
});

const invalidValues = [
  '',
  '0',
  '-1',
  '+1',
  '1.5',
  '1e2',
  '1E2',
  '0x10',
  '0b10',
  '0o10',
  'Infinity',
  '-Infinity',
  'NaN',
  'true',
  'false',
  'null',
  'undefined',
  'abc',
  ' 20',
  '20 ',
  '2 0',
  '20\n',
  '20\r',
  '20\t',
  '20\0',
  '0020',
  '9007199254740992',
  '999999999999999999999999999999999999'
];

for (const value of invalidValues) {
  for (const parameter of ['p', 'n']) {
    test(
      `pagination: reject ${parameter}=${JSON.stringify(value)}`,
      () => {
        const params = new URLSearchParams();

        params.set(parameter, value);

        assert.throws(
          () => validatePagination(params, 20),
          PaginationPolicyError
        );
      }
    );
  }
}

const invalidQueries = [
  'p=1&p=2',
  'p=1&p=1',
  'n=20&n=50',
  'n=20&n=20',
  'p=1&p=',
  'n=20&n=',
  'p=1&%70=2',
  'n=20&%6e=50',
  'n=201',
  'n=1000000',
  'p=9007199254740991&n=200',
  'p=1000000&n=200',
  'p=1000000000&n=1'
];

for (const query of invalidQueries) {
  test(`pagination: reject query ${query}`, () => {
    assert.throws(
      () => parse(query),
      PaginationPolicyError
    );
  });
}

const invalidDefaults = [
  0,
  -1,
  1.5,
  201,
  1000000,
  Infinity,
  -Infinity,
  NaN,
  '20',
  null,
  undefined,
  true
];

for (const value of invalidDefaults) {
  test(
    `pagination: reject default ${String(value)}`,
    () => {
      assert.throws(
        () => validatePagination(
          new URLSearchParams(),
          value
        ),
        PaginationPolicyError
      );
    }
  );
}

test('pagination: reject invalid default even with explicit size', () => {
  assert.throws(
    () => parse('p=1&n=20', 0),
    PaginationPolicyError
  );
});

test('pagination: error does not disclose supplied input', () => {
  const params = new URLSearchParams({
    p: 'synthetic-invalid-value'
  });

  assert.throws(
    () => validatePagination(params, 20),
    {
      name: 'PaginationPolicyError',
      message: 'Invalid pagination parameters'
    }
  );
});
