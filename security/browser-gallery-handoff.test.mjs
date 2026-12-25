import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import DB from '../dist/browse/db/index.js';
import API from '../dist/browse/api/index.js';
import { BrowserGalleryHandoffService } from '../dist/browse/import/BrowserGalleryHandoffService.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=', 'base64');
const metadata = {
  creator: 'Synthetic Gallery Creator', creatorURL: 'https://www.patreon.com/synthetic-gallery-creator',
  postURL: 'https://www.patreon.com/posts/synthetic-gallery-4001', title: 'Synthetic gallery handoff',
  publishedAt: '2026-12-01T00:00:00.000Z'
};

async function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-browser-handoff-'));
  mkdirSync(path.join(root, '.patreon-dl'), { mode: 0o700 });
  const db = await DB.getInstance(path.join(root, '.patreon-dl', 'db.sqlite'));
  const service = new BrowserGalleryHandoffService(db, root);
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, db, service };
}

test('browser gallery handoff preserves bytes, dimensions, order, metadata and hash deduplication', async t => {
  const { root, db, service } = await fixture(t);
  const result = await service.importGallery(metadata, [
    { index: 2, filename: 'last.png', stream: Readable.from([png]), contentLength: png.length },
    { index: 0, filename: 'first.png', stream: Readable.from([png]), contentLength: png.length },
    { index: 1, filename: 'middle.png', stream: Readable.from([png]), contentLength: png.length }
  ]);
  assert.deepEqual(result.images.map(image => image.index), [0, 1, 2]);
  assert.equal(result.images[0].width, 1);
  assert.equal(result.images[0].height, 1);
  assert.equal(result.images[0].duplicate, false);
  assert.equal(result.images[1].duplicate, true);
  const post = db.getContent(result.contentId, 'post');
  assert.equal(post.title, metadata.title);
  assert.equal(post.campaign.name, metadata.creator);
  assert.equal(post.url, metadata.postURL);
  assert.deepEqual(post.images.map(image => image.index), [0, 1, 2]);
  const archivePost = API.getInstance(db).getPost(result.contentId);
  assert.deepEqual(archivePost.images.map(image => image.index), [0, 1, 2]);
  for (const image of post.images) assert.deepEqual(readFileSync(path.join(root, image.downloaded.path)), png);
  assert.equal(new Set(post.images.map(image => image.downloaded.path)).size, 1);

  const again = await service.importGallery(metadata, [
    { index: 0, filename: 'first.png', stream: Readable.from([png]), contentLength: png.length }
  ]);
  assert.equal(again.images[0].duplicate, true);
  assert.equal(db.getContent(result.contentId, 'post').images.length, 1);
});

test('browser gallery handoff rejects invalid order, path names, mismatched content and size', async t => {
  const { service } = await fixture(t);
  await assert.rejects(service.importGallery(metadata, [
    { index: -1, filename: 'bad.png', stream: Readable.from([png]), contentLength: png.length }
  ]), /order/);
  await assert.rejects(service.importGallery(metadata, [
    { index: 0, filename: '../bad.png', stream: Readable.from([png]), contentLength: png.length }
  ]), /filename/);
  await assert.rejects(service.importGallery(metadata, [
    { index: 0, filename: 'bad.png', stream: Readable.from([Buffer.from('not an image')]), contentLength: 12 }
  ]), /does not match/);
  await assert.rejects(service.importGallery(metadata, [
    { index: 0, filename: 'short.png', stream: Readable.from([png]), contentLength: png.length + 1 }
  ]), /size mismatch/);
});
