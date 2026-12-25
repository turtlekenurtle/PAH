import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  symlinkSync,
  linkSync,
  closeSync,
  rmSync
} from 'node:fs';

import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  openArchiveFile
} from '../src/utils/ArchiveFilePolicy.ts';

function fixture(t) {
  const base = mkdtempSync(
    path.join(tmpdir(), 'pah-file-policy-')
  );

  t.after(() => {
    rmSync(base, {
      recursive: true,
      force: true
    });
  });

  const root = path.join(base, 'archive');
  const outside = path.join(base, 'outside.txt');

  mkdirSync(root);
  mkdirSync(path.join(root, 'media'));

  writeFileSync(outside, 'outside synthetic canary');

  writeFileSync(
    path.join(root, 'media', 'valid.txt'),
    'valid archive content'
  );

  return { base, root, outside };
}

function rejected(root, relativePath) {
  assert.throws(() => {
    const result = openArchiveFile(root, relativePath);
    closeSync(result.fd);
  }, /Security policy: invalid archive file/);
}

test('archive file: valid relative path', t => {
  const { root } = fixture(t);

  const result = openArchiveFile(
    root,
    'media/valid.txt'
  );

  try {
    assert.equal(
      readFileSync(result.fd, 'utf8'),
      'valid archive content'
    );

    assert.equal(result.filename, 'valid.txt');
    assert.ok(result.stat.isFile());
  }
  finally {
    closeSync(result.fd);
  }
});

test('archive file: Unicode and spaces', t => {
  const { root } = fixture(t);

  const name = 'media/Example café 123.txt';

  writeFileSync(
    path.join(root, name),
    'synthetic'
  );

  const result = openArchiveFile(root, name);
  closeSync(result.fd);
});

for (const invalid of [
  '',
  '.',
  '..',
  '../outside.txt',
  'media/../../outside.txt',
  'media/../valid.txt',
  'media/./valid.txt',
  'media//valid.txt',
  '/synthetic/absolute.txt',
  'C:/synthetic/file.txt',
  'C:relative.txt',
  'media\\valid.txt',
  'media/invalid\0.txt',
  'media/invalid\n.txt',
  '.patreon-dl/db.sqlite',
  'media/.patreon-dl/cache.json',
  null,
  undefined,
  123
]) {
  test(
    `archive file: reject ${JSON.stringify(invalid)}`,
    t => {
      const { root } = fixture(t);
      rejected(root, invalid);
    }
  );
}

test('archive file: reject missing file', t => {
  const { root } = fixture(t);
  rejected(root, 'media/missing.txt');
});

test('archive file: reject directory', t => {
  const { root } = fixture(t);
  rejected(root, 'media');
});

test('archive file: reject absolute external path', t => {
  const { root, outside } = fixture(t);
  rejected(root, outside);
});

test('archive file: reject external symlink', t => {
  const { root, outside } = fixture(t);

  symlinkSync(
    outside,
    path.join(root, 'media', 'link.txt')
  );

  rejected(root, 'media/link.txt');
});

test('archive file: reject internal symlink', t => {
  const { root } = fixture(t);

  symlinkSync(
    'valid.txt',
    path.join(root, 'media', 'link.txt')
  );

  rejected(root, 'media/link.txt');
});

test('archive file: reject parent symlink', t => {
  const { root, base } = fixture(t);

  symlinkSync(
    base,
    path.join(root, 'redirected')
  );

  rejected(root, 'redirected/outside.txt');
});

test('archive file: reject symlink archive root', t => {
  const { root, base } = fixture(t);

  const linkedRoot = path.join(base, 'linked-root');

  symlinkSync(root, linkedRoot);

  rejected(linkedRoot, 'media/valid.txt');
});

test('archive file: reject hard link', t => {
  const { root, outside } = fixture(t);

  linkSync(
    outside,
    path.join(root, 'media', 'hardlink.txt')
  );

  rejected(root, 'media/hardlink.txt');
});

test('archive file: reject FIFO without blocking', t => {
  const { root } = fixture(t);

  execFileSync('mkfifo', [
    path.join(root, 'media', 'pipe')
  ]);

  rejected(root, 'media/pipe');
});

test('archive file: reject existing internal database', t => {
  const { root } = fixture(t);

  mkdirSync(path.join(root, '.patreon-dl'));

  writeFileSync(
    path.join(root, '.patreon-dl', 'db.sqlite'),
    'synthetic database'
  );

  rejected(root, '.patreon-dl/db.sqlite');
});
