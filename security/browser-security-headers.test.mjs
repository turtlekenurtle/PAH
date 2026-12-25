import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getBrowserSecurityHeaders
} from '../src/utils/BrowserSecurityHeaders.ts';

function getCSP() {
  return getBrowserSecurityHeaders()[
    'Content-Security-Policy'
  ];
}

function directives() {
  return new Map(
    getCSP().split(';').map(part => {
      const [name, ...values] =
        part.trim().split(/\s+/);

      return [name, values.join(' ')];
    })
  );
}

const expectedHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cache-Control': 'private, no-store',
  'X-DNS-Prefetch-Control': 'off'
};

for (const [name, value] of
  Object.entries(expectedHeaders)) {
  test(`headers: ${name}`, () => {
    assert.equal(
      getBrowserSecurityHeaders()[name],
      value
    );
  });
}

const expectedDirectives = {
  'default-src': "'none'",
  'script-src': "'self'",
  'script-src-attr': "'none'",
  'style-src': "'self' 'unsafe-inline'",
  'img-src': "'self' data:",
  'font-src': "'self'",
  'media-src': "'self' blob:",
  'connect-src': "'self'",
  'object-src': "'none'",
  'frame-src': "'none'",
  'frame-ancestors': "'none'",
  'base-uri': "'none'",
  'form-action': "'self'",
  'worker-src': "'none'",
  'manifest-src': "'self'"
};

for (const [name, value] of
  Object.entries(expectedDirectives)) {
  test(`CSP: ${name}`, () => {
    assert.equal(
      directives().get(name),
      value
    );
  });
}

test('CSP: no duplicate directives', () => {
  assert.equal(
    directives().size,
    getCSP().split(';').length
  );
});

test('CSP: no inline scripts', () => {
  assert.doesNotMatch(
    directives().get('script-src'),
    /unsafe-inline/
  );
});

test('CSP: no unsafe evaluation', () => {
  assert.doesNotMatch(
    getCSP(),
    /unsafe-eval|wasm-unsafe-eval/
  );
});

test('CSP: no wildcard sources', () => {
  assert.doesNotMatch(
    getCSP(),
    /\*/
  );
});

test('CSP: no external HTTP origins', () => {
  assert.doesNotMatch(
    getCSP(),
    /https?:/
  );
});

test('CSP: inline CSS compatibility', () => {
  assert.match(
    directives().get('style-src'),
    /'unsafe-inline'/
  );
});

const disabledPermissions = [
  'camera',
  'microphone',
  'geolocation',
  'payment',
  'usb',
  'serial',
  'hid',
  'display-capture',
  'accelerometer',
  'gyroscope',
  'magnetometer',
  'midi'
];

for (const permission of disabledPermissions) {
  test(`permissions: disable ${permission}`, () => {
    const policy =
      getBrowserSecurityHeaders()[
        'Permissions-Policy'
      ];

    assert.ok(
      policy.split(', ').includes(
        `${permission}=()`
      )
    );
  });
}

test('permissions: local fullscreen preserved', () => {
  assert.ok(
    getBrowserSecurityHeaders()[
      'Permissions-Policy'
    ].split(', ').includes(
      'fullscreen=(self)'
    )
  );
});

test('headers: independent policy objects', () => {
  const first = getBrowserSecurityHeaders();

  first['Content-Security-Policy'] =
    "default-src *";

  first['X-Frame-Options'] = 'SAMEORIGIN';

  delete first['Cache-Control'];

  const second = getBrowserSecurityHeaders();

  assert.notEqual(
    second['Content-Security-Policy'],
    first['Content-Security-Policy']
  );

  assert.equal(
    second['X-Frame-Options'],
    'DENY'
  );

  assert.equal(
    second['Cache-Control'],
    'private, no-store'
  );
});

test('headers: no control characters', () => {
  for (const [name, value] of
    Object.entries(getBrowserSecurityHeaders())) {
    assert.doesNotMatch(
      name,
      /[\x00-\x1f\x7f]/
    );

    assert.doesNotMatch(
      value,
      /[\x00-\x1f\x7f]/
    );
  }
});

test('headers: no permissive CORS policy', () => {
  const names = Object.keys(
    getBrowserSecurityHeaders()
  ).map(name => name.toLowerCase());

  assert.ok(
    !names.some(name =>
      name.startsWith('access-control-')
    )
  );
});

test('headers: no HSTS on HTTP-only server', () => {
  assert.equal(
    getBrowserSecurityHeaders()[
      'Strict-Transport-Security'
    ],
    undefined
  );
});

test('headers: no unvalidated COEP requirement', () => {
  assert.equal(
    getBrowserSecurityHeaders()[
      'Cross-Origin-Embedder-Policy'
    ],
    undefined
  );
});
