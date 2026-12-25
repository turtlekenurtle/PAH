import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createReadStream, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import DB from '../dist/browse/db/index.js';
import API from '../dist/browse/api/index.js';
import { MemberArchiveImportService } from '../dist/browse/import/MemberArchiveImportService.js';

const metadata = {
  creator: 'Synthetic Creator',
  creatorURL: 'https://www.patreon.com/synthetic-creator',
  postURL: 'https://www.patreon.com/posts/synthetic-member-post-123',
  title: 'Synthetic member post',
  filename: 'original.pdf',
  publishedAt: '2026-01-02T00:00:00.000Z'
};
const pdf = Buffer.from('%PDF-1.7\nsynthetic authorized original bytes\n%%EOF');

async function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-import-test-'));
  mkdirSync(path.join(root, '.patreon-dl'), { mode: 0o700 });
  const db = await DB.getInstance(path.join(root, '.patreon-dl', 'db.sqlite'));
  const service = new MemberArchiveImportService(db, root);
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, db, service };
}

test('member import preserves original bytes, indexes searchable post metadata, and deduplicates by hash', async t => {
  const { root, db, service } = await fixture(t);
  const intent = service.createIntent(metadata);
  const result = await service.importFile(intent.id, Readable.from([pdf]), pdf.length);
  assert.equal(result.duplicate, false);
  const post = db.getContent(result.contentId, 'post');
  assert.equal(post.title, metadata.title);
  assert.equal(post.campaign.name, metadata.creator);
  assert.equal(post.url, metadata.postURL);
  const relativePath = post.attachments[0].downloaded.path;
  assert.deepEqual(readFileSync(path.join(root, relativePath)), pdf);
  const archiveAPI = API.getInstance(db);
  assert.equal(archiveAPI.getPost(result.contentId).attachments[0].downloaded.path, relativePath);
  const search = archiveAPI.getContentList({ type: 'post', search: 'Synthetic member post', sortBy: 'best_match' });
  assert.ok(search.items.some(item => item.id === result.contentId));

  const duplicateIntent = service.createIntent({ ...metadata, filename: 'copy.pdf' });
  const duplicate = await service.importFile(duplicateIntent.id, Readable.from([pdf]), pdf.length);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.contentId, result.contentId);

  const secondFile = Buffer.from('%PDF-1.7\nsecond synthetic attachment\n%%EOF');
  const secondIntent = service.createIntent({ ...metadata, filename: 'second.pdf' });
  await service.importFile(secondIntent.id, Readable.from([secondFile]), secondFile.length);
  const updatedPost = db.getContent(result.contentId, 'post');
  assert.equal(updatedPost.attachments.length, 2);
  assert.deepEqual(readFileSync(path.join(root, updatedPost.attachments[1].downloaded.path)), secondFile);
});

test('member import rejects traversal names, unsupported files, and malformed file signatures', async t => {
  const { service } = await fixture(t);
  assert.throws(() => service.createIntent({ ...metadata, filename: '../secret.pdf' }), /filename/);
  assert.throws(() => service.createIntent({ ...metadata, filename: 'payload.exe' }), /Unsupported/);
  const intent = service.createIntent(metadata);
  await assert.rejects(service.importFile(intent.id, Readable.from([Buffer.from('not a pdf')]), 9), /does not match/);
});

test('member import rejects a symlinked destination directory', async t => {
  const { root, service } = await fixture(t);
  mkdirSync(path.join(root, 'outside'));
  mkdirSync(path.join(root, 'imports'));
  const creatorURL = 'https://www.patreon.com/attacker-controlled';
  const creatorSegment = createHash('sha256').update(creatorURL).digest('hex').slice(0, 24);
  symlinkSync(path.join(root, 'outside'), path.join(root, 'imports', creatorSegment));
  const intent = service.createIntent({ ...metadata, creatorURL });
  await assert.rejects(service.importFile(intent.id, Readable.from([pdf]), pdf.length), /Invalid import destination/);
});

test('member import cannot overwrite a hard-linked destination', async t => {
  const { root, service } = await fixture(t);
  const creatorKey = metadata.creatorURL;
  const segment = value => createHash('sha256').update(value).digest('hex').slice(0, 24);
  const sha = createHash('sha256').update(pdf).digest('hex');
  const directory = path.join(root, 'imports', segment(creatorKey), segment(metadata.postURL));
  mkdirSync(directory, { recursive: true });
  const outside = path.join(root, 'outside-canary');
  const { writeFileSync, linkSync } = await import('node:fs');
  writeFileSync(outside, 'must remain unchanged');
  linkSync(outside, path.join(directory, `${sha.slice(0, 16)}-${metadata.filename}`));
  const intent = service.createIntent(metadata);
  await assert.rejects(service.importFile(intent.id, Readable.from([pdf]), pdf.length));
  assert.equal(readFileSync(outside, 'utf8'), 'must remain unchanged');
});

test('mocked Chromium download events identify completion before synthetic file import', async t => {
  const { root, service } = await fixture(t);
  const downloadDirectory = path.join(root, 'synthetic-chromium-downloads');
  mkdirSync(downloadDirectory, { mode: 0o700 });
  const downloadedPath = path.join(downloadDirectory, 'member-file.pdf');
  writeFileSync(downloadedPath, pdf, { mode: 0o600 });
  const cdp = new EventEmitter();
  const pending = new Map();
  const completed = new Promise(resolve => {
    cdp.on('Browser.downloadWillBegin', event => pending.set(event.guid, event.suggestedFilename));
    cdp.on('Browser.downloadProgress', event => {
      if (event.state === 'completed' && pending.has(event.guid)) resolve(pending.get(event.guid));
    });
  });
  cdp.emit('Browser.downloadWillBegin', { guid: 'synthetic-guid', suggestedFilename: 'member-file.pdf' });
  cdp.emit('Browser.downloadProgress', { guid: 'synthetic-guid', state: 'completed' });
  assert.equal(await completed, 'member-file.pdf');
  const intent = service.createIntent({ ...metadata, filename: 'member-file.pdf' });
  const result = await service.importFile(intent.id, createReadStream(downloadedPath), pdf.length);
  assert.equal(result.duplicate, false);
});
