import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  mkdtempSync,
  writeFileSync,
  chmodSync,
  rmSync
} from 'node:fs';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  readConfiguredCookie,
  readSystemdCookie
} from '../src/utils/PrivateCookie.ts';

function fixture(fn) {
  const directory = mkdtempSync(
    join(tmpdir(), 'pah-cred-')
  );

  const old = { ...process.env };

  try {
    delete process.env.PAH_COOKIE_FILE;
    delete process.env.CREDENTIALS_DIRECTORY;

    writeFileSync(
      join(directory, 'patreon-cookie'),
      'session_id=fake',
      { mode: 0o600 }
    );

    fn(directory);
  }
  finally {
    for (const key of [
      'PAH_COOKIE_FILE',
      'CREDENTIALS_DIRECTORY'
    ]) {
      if (old[key] === undefined) {
        delete process.env[key];
      }
      else {
        process.env[key] = old[key];
      }
    }

    rmSync(directory, {
      recursive: true,
      force: true
    });
  }
}

test('private credential selected', () => fixture(d => {
  process.env.PAH_COOKIE_FILE =
    join(d, 'patreon-cookie');

  assert.equal(
    readConfiguredCookie(),
    'session_id=fake'
  );
}));

test('ambiguous sources fail closed', () => fixture(d => {
  process.env.CREDENTIALS_DIRECTORY = d;

  process.env.PAH_COOKIE_FILE =
    join(d, 'patreon-cookie');

  assert.throws(
    readConfiguredCookie,
    /ambiguous/
  );
}));

test('missing systemd credential fails closed', () => fixture(() => {
  process.env.CREDENTIALS_DIRECTORY =
    '/run/credentials/pah-missing.service';

  assert.throws(readConfiguredCookie);
}));

test('no configured source returns undefined', () => fixture(() => {
  assert.equal(
    readConfiguredCookie(),
    undefined
  );
}));

test('ordinary directory cannot impersonate systemd', () => fixture(d => {
  process.env.CREDENTIALS_DIRECTORY = d;

  assert.throws(readConfiguredCookie);
}));

test('matching permissions alone are insufficient', () => fixture(d => {
  chmodSync(
    join(d, 'patreon-cookie'),
    0o440
  );

  chmodSync(d, 0o550);

  try {
    assert.throws(() =>
      readSystemdCookie(d)
    );
  }
  finally {
    chmodSync(d, 0o700);
  }
}));

for (const directory of [
  '',
  '.',
  '/tmp',
  '/run/credentials',
  '/run/credentials/../pah.service',
  '/run/credentials/pah.service/../other.service',
  '/run/credentials/pah.service/',
  '/run/credentials/pah.service/child'
]) {
  test(`invalid systemd path: ${directory}`, () => {
    assert.throws(() =>
      readSystemdCookie(directory)
    );
  });
}

test('private source does not accept group access', () => fixture(d => {
  const file = join(d, 'patreon-cookie');

  chmodSync(file, 0o440);

  process.env.PAH_COOKIE_FILE = file;

  assert.throws(readConfiguredCookie);
}));
