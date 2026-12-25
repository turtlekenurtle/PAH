import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import Database from 'better-sqlite3';

import {
  createSyntheticArchive
} from './fixtures/synthetic-archive.mjs';

function probe(filename) {
  return JSON.parse(
    execFileSync(
      '/usr/bin/ffprobe',
      [
        '-v', 'error',
        '-show_streams',
        '-show_format',
        '-of', 'json',
        filename
      ],
      {
        encoding: 'utf8',
        timeout: 10000
      }
    )
  );
}

test('Synthetic archive fixture integration', async t => {
  const fixture = await createSyntheticArchive();

  let db;

  t.after(() => {
    try {
      db?.close();
    }
    finally {
      fixture.cleanup();
    }

    assert.equal(
      existsSync(fixture.root),
      false
    );
  });

  db = new Database(
    fixture.dbFile,
    { readonly: true }
  );

  await t.test('Database inventory', () => {
    const expected = {
      user: 1,
      campaign: 1,
      reward: 1,
      content: 6,
      content_media: 7
    };

    for (const [table, count] of Object.entries(expected)) {
      assert.equal(
        db.prepare(
          `SELECT COUNT(*) AS n FROM ${table}`
        ).get().n,
        count
      );
    }
  });

  await t.test('Original archived HTML preserved', () => {
    const row = db.prepare(`
      SELECT details FROM content
      WHERE content_id = ?
        AND content_type = 'post'
    `).get(fixture.ids.richPost);

    const post = JSON.parse(row.details);

    assert.equal(
      post.content,
      fixture.entities.posts[0].content
    );

    assert.ok(
      post.content.includes('<script>')
    );
  });

  await t.test('Post full-text search index', () => {
    const rows = db.prepare(`
      SELECT rowid FROM post_fts
      WHERE post_fts MATCH ?
    `).all(fixture.markers.search);

    assert.equal(rows.length, 1);
  });

  await t.test('Product full-text search index', () => {
    const rows = db.prepare(`
      SELECT rowid FROM product_fts
      WHERE product_fts MATCH ?
    `).all('synthetic');

    assert.equal(rows.length, 1);
  });

  await t.test('PNG image validity', () => {
    const info = probe(
      path.join(fixture.root, 'media/image.png')
    );

    assert.equal(info.streams[0].codec_name, 'png');
    assert.equal(info.streams[0].width, 64);
    assert.equal(info.streams[0].height, 64);
  });

  await t.test('PNG thumbnail validity', () => {
    const info = probe(
      path.join(fixture.root, 'media/thumbnail.png')
    );

    assert.equal(info.streams[0].codec_name, 'png');
    assert.equal(info.streams[0].width, 32);
    assert.equal(info.streams[0].height, 32);
  });

  await t.test('WebM video validity', () => {
    const info = probe(
      path.join(fixture.root, 'media/video.webm')
    );

    assert.equal(info.streams[0].codec_name, 'vp8');

    const duration = Number(info.format.duration);

    assert.ok(duration >= 2.9);
    assert.ok(duration <= 3.1);
  });

  await t.test('WAV audio validity', () => {
    const info = probe(
      path.join(fixture.root, 'media/audio.wav')
    );

    assert.equal(
      info.streams[0].codec_name,
      'pcm_s16le'
    );

    assert.equal(
      Number(info.streams[0].sample_rate),
      44100
    );

    const duration = Number(info.format.duration);

    assert.ok(duration >= 2.9);
    assert.ok(duration <= 3.1);
  });

  await t.test('Attachment contents', () => {
    assert.equal(
      fixture.readMedia('attachment.txt').toString(),
      'Synthetic archive attachment\n'
    );
  });

  await t.test('PDF structure', () => {
    const pdf = fixture.readMedia(
      'document.pdf'
    ).toString('ascii');

    assert.ok(pdf.startsWith('%PDF-1.4'));
    assert.ok(pdf.includes('startxref'));
    assert.ok(pdf.endsWith('%%EOF\n'));

    const offset = Number(
      /startxref\n(\d+)\n%%EOF/.exec(pdf)?.[1]
    );

    assert.equal(
      pdf.slice(offset, offset + 4),
      'xref'
    );
  });

  await t.test('Database integrity preserved', () => {
    assert.equal(
      db.pragma(
        'integrity_check',
        { simple: true }
      ),
      'ok'
    );
  });
});
