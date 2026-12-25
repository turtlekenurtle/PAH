import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';

import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  linkSync,
  rmSync
} from 'node:fs';

import { tmpdir } from 'node:os';
import path from 'node:path';

import MediaRequestHandler from
  '../dist/browse/server/handler/MediaRequestHandler.js';

test('Media HTTP integration', async t => {
  const base = mkdtempSync(
    path.join(tmpdir(), 'pah-media-http-')
  );

  const root = path.join(base, 'archive');
  const media = path.join(root, 'media');

  mkdirSync(media, { recursive: true });

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=',
    'base64'
  );

  const text = Buffer.from('0123456789');

  writeFileSync(
    path.join(media, 'image.png'),
    png
  );

  writeFileSync(
    path.join(media, 'attachment.txt'),
    text
  );

  writeFileSync(
    path.join(media, 'document.html'),
    '<html><body>Synthetic document</body></html>'
  );

  writeFileSync(
    path.join(media, 'empty.bin'),
    ''
  );

  writeFileSync(
    path.join(base, 'outside.txt'),
    'SYNTHETIC OUTSIDE CANARY'
  );

  symlinkSync(
    path.join(base, 'outside.txt'),
    path.join(media, 'symlink.txt')
  );

  linkSync(
    path.join(base, 'outside.txt'),
    path.join(media, 'hardlink.txt')
  );

  mkdirSync(path.join(root, '.patreon-dl'));

  writeFileSync(
    path.join(root, '.patreon-dl', 'db.sqlite'),
    'SYNTHETIC INTERNAL CANARY'
  );

  const records = new Map([
    ['image', {
      path: 'media/image.png',
      mimeType: 'image/png'
    }],
    ['attachment', {
      path: 'media/attachment.txt',
      mimeType: 'text/plain'
    }],
    ['html', {
      path: 'media/document.html',
      mimeType: 'image/png'
    }],
    ['empty', {
      path: 'media/empty.bin'
    }],
    ['traversal', {
      path: '../outside.txt'
    }],
    ['absolute', {
      path: path.join(base, 'outside.txt')
    }],
    ['symlink', {
      path: 'media/symlink.txt'
    }],
    ['hardlink', {
      path: 'media/hardlink.txt'
    }],
    ['internal', {
      path: '.patreon-dl/db.sqlite'
    }],
    ['missing', {
      path: 'media/missing.txt'
    }],
    ['thumbnail', {
      path: 'media/attachment.txt',
      thumbnail: {
        path: 'media/image.png'
      }
    }],
    ['bad-thumbnail', {
      path: 'media/attachment.txt',
      thumbnail: {
        path: 'media/document.html'
      }
    }]
  ]);

  const db = {
    getMediaByID(id) {
      return records.get(id) ?? null;
    },

    getContent(id, type) {
      if (id !== 'parent' || type !== 'post') {
        return null;
      }

      return {
        linkedAttachments: [{
          mediaId: 'linked',
          downloadable: {
            downloaded: {
              path: 'media/attachment.txt'
            }
          }
        }]
      };
    }
  };

  const handler = new MediaRequestHandler(db, root);
  const app = express();

  app.get('/media/:id', (req, res) =>
    handler.handleMediaRequest(
      req,
      res,
      req.params.id
    )
  );

  let server;

  t.after(async () => {
    try {
      if (server) {
        server.closeAllConnections();

        await new Promise(resolve =>
          server.close(resolve)
        );
      }
    }
    finally {
      rmSync(base, {
        recursive: true,
        force: true
      });
    }
  });

  await new Promise((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', resolve);
    server.once('error', reject);
  });

  const address = server.address();

  assert.equal(address.address, '127.0.0.1');

  const origin =
    `http://127.0.0.1:${address.port}`;

  const request = (id, options = {}) =>
    fetch(`${origin}/media/${id}`, {
      ...options,
      signal: AbortSignal.timeout(5000)
    });

  await t.test('Valid PNG delivered inline', async () => {
    const res = await request('image');

    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get('content-type'),
      'image/png'
    );
    assert.equal(
      res.headers.get('content-disposition'),
      'inline'
    );

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      png
    );
  });

  await t.test('Media security headers', async () => {
    const res = await request('image');

    assert.equal(
      res.headers.get('x-content-type-options'),
      'nosniff'
    );

    assert.equal(
      res.headers.get('cross-origin-resource-policy'),
      'same-origin'
    );

    assert.equal(
      res.headers.get('cache-control'),
      'private, no-store'
    );

    assert.match(
      res.headers.get('content-security-policy'),
      /sandbox/
    );

    await res.arrayBuffer();
  });

  await t.test('Unknown format is attachment', async () => {
    const res = await request('attachment');

    assert.equal(res.status, 200);

    assert.equal(
      res.headers.get('content-type'),
      'application/octet-stream'
    );

    assert.match(
      res.headers.get('content-disposition'),
      /^attachment/
    );

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      text
    );
  });

  await t.test('HTML cannot masquerade as PNG', async () => {
    const res = await request('html');

    assert.equal(res.status, 200);

    assert.equal(
      res.headers.get('content-type'),
      'application/octet-stream'
    );

    assert.match(
      res.headers.get('content-disposition'),
      /^attachment/
    );

    await res.arrayBuffer();
  });

  for (const id of [
    'traversal',
    'absolute',
    'symlink',
    'hardlink',
    'internal',
    'missing',
    'nonexistent'
  ]) {
    await t.test(`Reject ${id}`, async () => {
      const res = await request(id);

      assert.equal(res.status, 404);
      assert.equal(await res.text(), 'Media not found');
    });
  }

  await t.test('Valid thumbnail', async () => {
    const res = await request('thumbnail?t=1');

    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get('content-type'),
      'image/png'
    );

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      png
    );
  });

  await t.test('Image thumbnail fallback', async () => {
    const res = await request('image?t=1');

    assert.equal(res.status, 200);

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      png
    );
  });

  await t.test('Reject nonimage thumbnail', async () => {
    const res = await request('bad-thumbnail?t=1');

    assert.equal(res.status, 404);
    await res.text();
  });

  await t.test('Reject nonimage fallback', async () => {
    const res = await request('attachment?t=1');

    assert.equal(res.status, 404);
    await res.text();
  });

  await t.test('Linked attachment', async () => {
    const res = await request('linked?lapid=parent');

    assert.equal(res.status, 200);

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      text
    );
  });

  await t.test('Invalid thumbnail parameter', async () => {
    const res = await request('image?t=invalid');

    assert.equal(res.status, 400);
    await res.text();
  });

  await t.test('Repeated thumbnail parameter', async () => {
    const res = await request('image?t=1&t=1');

    assert.equal(res.status, 400);
    await res.text();
  });

  await t.test('Repeated linked parent parameter', async () => {
    const res = await request(
      'linked?lapid=parent&lapid=other'
    );

    assert.equal(res.status, 400);
    await res.text();
  });

  const ranges = [
    ['bytes=0-2', 0, 2],
    ['bytes=3-5', 3, 5],
    ['bytes=7-', 7, 9],
    ['bytes=-3', 7, 9],
    ['bytes=8-100', 8, 9],
    ['bytes=-100', 0, 9]
  ];

  for (const [range, start, end] of ranges) {
    await t.test(`HTTP range ${range}`, async () => {
      const res = await request('attachment', {
        headers: { Range: range }
      });

      assert.equal(res.status, 206);

      assert.equal(
        res.headers.get('content-range'),
        `bytes ${start}-${end}/10`
      );

      assert.equal(
        Number(res.headers.get('content-length')),
        end - start + 1
      );

      assert.deepEqual(
        Buffer.from(await res.arrayBuffer()),
        text.subarray(start, end + 1)
      );
    });
  }

  for (const range of [
    'bytes=10-',
    'bytes=5-2',
    'bytes=-0',
    'bytes=0-1,4-5',
    'bytes=abc-def'
  ]) {
    await t.test(`Reject HTTP range ${range}`, async () => {
      const res = await request('attachment', {
        headers: { Range: range }
      });

      assert.equal(res.status, 416);

      assert.equal(
        res.headers.get('content-range'),
        'bytes */10'
      );

      await res.arrayBuffer();
    });
  }

  await t.test('HEAD response', async () => {
    const res = await request('image', {
      method: 'HEAD'
    });

    assert.equal(res.status, 200);

    assert.equal(
      Number(res.headers.get('content-length')),
      png.length
    );

    assert.equal(
      (await res.arrayBuffer()).byteLength,
      0
    );
  });

  await t.test('If-Range falls back to full response', async () => {
    const res = await request('attachment', {
      headers: {
        Range: 'bytes=0-2',
        'If-Range': '"unknown-validator"'
      }
    });

    assert.equal(res.status, 200);

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      text
    );
  });

  await t.test('Empty file response', async () => {
    const res = await request('empty');

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-length'), '0');

    assert.equal(
      (await res.arrayBuffer()).byteLength,
      0
    );
  });

  await t.test('Empty file range rejected', async () => {
    const res = await request('empty', {
      headers: { Range: 'bytes=0-' }
    });

    assert.equal(res.status, 416);

    assert.equal(
      res.headers.get('content-range'),
      'bytes */0'
    );

    await res.arrayBuffer();
  });

  await t.test('Server remains operational', async () => {
    const res = await request('image');

    assert.equal(res.status, 200);

    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      png
    );
  });
});
