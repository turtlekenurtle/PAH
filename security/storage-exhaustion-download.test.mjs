import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { test } from 'node:test';
import Downloader from '../dist/downloaders/Downloader.js';
import FSHelper from '../dist/utils/FSHelper.js';
import { getDownloaderInit } from '../dist/downloaders/DownloaderOptions.js';
import FetcherDownloadTask from '../dist/downloaders/task/FetcherDownloadTask.js';
import DownloadTask from '../dist/downloaders/task/DownloadTask.js';
import FilenameResolver from '../dist/utils/FllenameResolver.js';
import { createDownloaderJobExecutor } from '../dist/browse/jobs/DownloaderJobExecutor.js';
import { DownloadJobManager } from '../dist/browse/jobs/DownloadJobManager.js';
import { createSyntheticArchive } from './fixtures/synthetic-archive.mjs';

class SyntheticFilenameResolver extends FilenameResolver {
  resolve() { return 'synthetic-attachment.bin'; }
}

function account() {
  return {
    getStatus: () => ({ state: 'disconnected', checkedAt: null, expiresAt: null }),
    connect: async () => ({ state: 'disconnected', checkedAt: null, expiresAt: null }),
    withAuthorizedCredential: async operation => operation(undefined)
  };
}

async function until(predicate, label) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${label}`);
}

function addVerifiedMedia(dbFile, postId, mediaId, relativePath, campaignId) {
  const db = new Database(dbFile);
  try {
    db.transaction(() => {
      db.prepare(`INSERT INTO media (media_id, media_type, mime_type, download_path)
        VALUES (?, 'other', 'application/octet-stream', ?)`).run(mediaId, relativePath);
      db.prepare(`INSERT INTO content_media
        (media_id, content_id, content_type, media_index, campaign_id, is_preview)
        VALUES (?, ?, 'post', 1, ?, 0)`).run(mediaId, postId, campaignId);
    })();
  }
  finally { db.close(); }
}

test('synthetic ENOSPC fails the job, cleans the incomplete task file, preserves prior media, and retries', {
  timeout: 15000
}, async () => {
  const fetcherSource = readFileSync(new URL('../src/utils/Fetcher.ts', import.meta.url), 'utf8');
  assert.match(fetcherSource, /#commitDownload\([\s\S]*?finally \{\s*this\.#cleanupDownload\(tmpFilePath, cleanup\);\s*\}/);

  const archive = await createSyntheticArchive();
  const outputDir = path.join(archive.root, 'enospc-downloads');
  const body = Buffer.alloc(64 * 1024, 0x5a);
  const url = 'https://www.patreon.com/synthetic/enospc-attachment';

  const priorPath = path.join(archive.root, 'media', 'image.png');
  const priorHash = createHash('sha256').update(readFileSync(priorPath)).digest('hex');
  const priorStats = new Database(archive.dbFile, { readonly: true });
  const beforeRows = priorStats.prepare('SELECT COUNT(*) AS count FROM content_media').get().count;
  const campaignId = priorStats.prepare(`SELECT campaign_id FROM content_media
    WHERE content_id = ? AND content_type = 'post' LIMIT 1`).get(archive.ids.galleryPost).campaign_id;
  priorStats.close();

  const originalGetInstance = Downloader.getInstance;
  const originalRename = FSHelper.prototype.rename;
  let failNextCommit = true;
  let invocation = 0;
  const taskResults = [];

  FSHelper.prototype.rename = function (from, to) {
    if (failNextCommit) {
      failNextCommit = false;
      const error = new Error('synthetic storage exhausted');
      error.code = 'ENOSPC';
      throw error;
    }
    return originalRename.call(this, from, to);
  };

  Downloader.getInstance = async () => {
    invocation++;
    const downloader = new EventEmitter();
    downloader.start = async () => {
      const attachmentId = 'synthetic-enospc-attachment';
      downloader.emit('targetEnd', {
        target: {
          type: 'post',
          id: archive.ids.galleryPost,
          isViewable: true,
          images: [{ id: archive.ids.galleryImage }],
          attachments: [{ id: attachmentId }]
        },
        isSkipped: false
      });

      const config = getDownloaderInit({
        outDir: archive.root,
        request: { maxRetries: 0, maxConcurrent: 1, minTime: 0 }
      });
      const fetcher = {
        resolveDestFilePath: async () => path.join(outputDir, 'synthetic-attachment.bin'),
        prepareDownload: async ({ destFilePath }) => {
          const monitor = new EventEmitter();
          monitor.getProgress = () => ({
            speed: 0, transferred: 0, length: body.length, runtime: 0,
            destFilename: path.basename(destFilePath), destFilePath
          });
          const tmpFilePath = `${destFilePath}.${invocation}.part`;
          return {
            monitor,
            abort() {},
            start: async () => {
              mkdirSync(outputDir, { recursive: true });
              writeFileSync(tmpFilePath, invocation === 1 ? body.subarray(0, 1024) : body);
              const cleanup = () => {
                if (existsSync(tmpFilePath)) unlinkSync(tmpFilePath);
              };
              return {
                tmpFilePath,
                commit: () => {
                  try { new FSHelper(config).rename(tmpFilePath, destFilePath); }
                  finally { cleanup(); }
                },
                discard: cleanup
              };
            }
          };
        }
      };
      const destination = path.join(outputDir, 'synthetic-attachment.bin');
      const task = await DownloadTask.create(FetcherDownloadTask, {
        config,
        fetcher,
        destDir: outputDir,
        destFilenameResolver: new SyntheticFilenameResolver({}, url),
        fileExistsAction: 'overwrite',
        src: url,
        srcEntity: { type: 'attachment', id: attachmentId },
        downloadType: 'main',
        callbacks: {
          onStart: task => batch.emit('taskStart', { task }),
          onComplete: task => {
            taskResults.push({ status: 'completed' });
            batch.emit('taskComplete', { task });
          },
          onError: (error, willRetry) => {
            taskResults.push({
              status: 'error',
              code: error.cause?.code,
              causeMessage: error.cause?.message,
              message: error.message,
              willRetry
            });
            batch.emit('taskError', { error, willRetry });
          }
        }
      });
      const existingTask = {
        id: `existing-${invocation}`,
        downloadType: 'main',
        srcEntity: { type: 'image', imageType: 'default', id: archive.ids.galleryImage },
        resolvedDestPath: priorPath
      };
      const batch = new EventEmitter();
      batch.getTasks = () => [existingTask, task];
      downloader.emit('phaseBegin', { phase: 'batchDownload', batch });
      batch.emit('taskSkip', {
        task: existingTask,
        reason: { name: 'destFileExists', message: 'existing verified file', existingDestFilePath: priorPath }
      });

      await task.start();
      if (taskResults.at(-1)?.status === 'completed') {
        addVerifiedMedia(
          archive.dbFile,
          archive.ids.galleryPost,
          attachmentId,
          path.relative(archive.root, destination),
          campaignId
        );
      }
      downloader.emit('end', { aborted: false, message: 'synthetic batch ended' });
    };
    return downloader;
  };

  try {
    const manager = new DownloadJobManager({ executor: createDownloaderJobExecutor(archive.root, account()) });
    const job = manager.submit(`https://www.patreon.com/posts/${archive.ids.galleryPost}`);
    await until(() => manager.get(job.id)?.state === 'failed', 'ENOSPC job failure');
    const failed = manager.get(job.id);
    assert.equal(failed.retrieval, 'partial');
    assert.equal(failed.filesFailed, 1);
    assert.equal(failed.filesCompleted, 0);
    assert.equal(failed.message, 'Partial retrieval: 0 files completed; some items failed');
    assert.equal(taskResults[0].code, 'ENOSPC', JSON.stringify(taskResults[0]));
    assert.equal(taskResults[0].willRetry, false);
    assert.deepEqual(readdirSync(outputDir), [], 'Fetcher must remove the uncommitted temporary file');
    assert.equal(createHash('sha256').update(readFileSync(priorPath)).digest('hex'), priorHash);
    const afterFailure = new Database(archive.dbFile, { readonly: true });
    assert.equal(afterFailure.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(afterFailure.prepare('SELECT COUNT(*) AS count FROM content_media').get().count, beforeRows);
    afterFailure.close();

    const retried = manager.retry(job.id);
    assert.ok(retried);
    await until(() => manager.get(job.id)?.state === 'completed', 'retry after storage recovery');
    const completed = manager.get(job.id);
    assert.equal(completed.retrieval, 'retrieved');
    assert.equal(completed.filesFailed, 0);
    assert.equal(completed.newlyCompletedFiles, 1);
    assert.equal(readFileSync(path.join(outputDir, 'synthetic-attachment.bin')).byteLength, body.length);
    assert.equal(readdirSync(outputDir).length, 1, 'successful retry must leave no temporary file');
    const afterRetry = new Database(archive.dbFile, { readonly: true });
    assert.equal(afterRetry.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(afterRetry.prepare('SELECT COUNT(*) AS count FROM content_media').get().count, beforeRows + 1);
    afterRetry.close();
    assert.equal(createHash('sha256').update(readFileSync(priorPath)).digest('hex'), priorHash);
  }
  finally {
    Downloader.getInstance = originalGetInstance;
    FSHelper.prototype.rename = originalRename;
    archive.cleanup();
  }
});
