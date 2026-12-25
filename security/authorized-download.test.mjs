import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import Downloader from '../dist/downloaders/Downloader.js';
import { TargetSkipReason } from '../dist/downloaders/DownloaderEvent.js';
import { createDownloaderJobExecutor } from '../dist/browse/jobs/DownloaderJobExecutor.js';
import DB from '../dist/browse/db/index.js';
import { createSyntheticArchive } from './fixtures/synthetic-archive.mjs';

function account(state = 'connected') {
  return {
    getStatus: () => ({ state, checkedAt: null, expiresAt: null }),
    connect: async () => ({ state, checkedAt: null, expiresAt: null }),
    withAuthorizedCredential: async operation => operation('synthetic-cookie-secret')
  };
}

async function withDownloader(events, run) {
  const previous = Downloader.getInstance;
  const seen = [];
  Downloader.getInstance = async (_url, options) => {
    seen.push(options);
    const emitter = new EventEmitter();
    emitter.start = async params => {
      for (const [name, event] of events) {
        if (name === 'callback') event(emitter);
        else if (name !== 'end') emitter.emit(name, event);
      }
      const end = events.find(([name]) => name === 'end')?.[1] ?? { aborted: false, message: 'done' };
      emitter.emit('end', end);
      return params;
    };
    return emitter;
  };
  try { await run(seen); }
  finally { Downloader.getInstance = previous; }
}

test('authenticated inaccessible target fails instead of becoming a successful download', async () => {
  await withDownloader([
    ['targetEnd', { target: { type: 'campaign', id: 'synthetic-campaign' }, isSkipped: true, skipReason: TargetSkipReason.Inaccessible, skipMessage: 'not accessible' }]
  ], async seen => {
    const executor = createDownloaderJobExecutor('/synthetic/archive', account());
    const result = await executor('https://www.patreon.com/posts/synthetic-123', {
      signal: new AbortController().signal,
      reportProgress() {}
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].cookie, 'synthetic-cookie-secret');
    assert.equal(result.retrieval, 'inaccessible');
  });
});

test('expired credential fails before downloader creation', async () => {
  await withDownloader([], async seen => {
    const executor = createDownloaderJobExecutor('/synthetic/archive', account('expired'));
    await assert.rejects(executor('https://www.patreon.com/posts/synthetic-123', {
      signal: new AbortController().signal,
      reportProgress() {}
    }), /must be verified/);
    assert.equal(seen.length, 0);
  });
});

test('job outcome distinguishes existing original media from preview-only files', async () => {
  const archive = await createSyntheticArchive();
  const targetEnd = ['targetEnd', {
    target: { type: 'post', id: archive.ids.galleryPost, isViewable: true, images: [{ id: archive.ids.galleryImage }] },
    isSkipped: false
  }];
  try {
    await withDownloader([targetEnd], async () => {
      const executor = createDownloaderJobExecutor(archive.root, account());
      const result = await executor(`https://www.patreon.com/posts/${archive.ids.galleryPost}`, {
        signal: new AbortController().signal,
        reportProgress() {}
      });
      assert.equal(result.retrieval, 'up_to_date', JSON.stringify(result));
      assert.ok(result.metrics.existingVerifiedBytes > 0);
    });

    const db = await DB.getInstance(archive.dbFile);
    try {
      db.run("UPDATE content_media SET is_preview = 1 WHERE content_id = ? AND content_type = 'post'", [archive.ids.galleryPost]);
    }
    finally { db.close(); }

    await withDownloader([targetEnd], async () => {
      const executor = createDownloaderJobExecutor(archive.root, account());
      const result = await executor(`https://www.patreon.com/posts/${archive.ids.galleryPost}`, {
        signal: new AbortController().signal,
        reportProgress() {}
      });
      assert.equal(result.retrieval, 'preview_only');
      assert.ok(result.metrics.completedBytes > 0);
    });
  }
  finally { archive.cleanup(); }
});

test('incremental retrieval reports zero new bytes and verifies existing media as up to date', async () => {
  const archive = await createSyntheticArchive();
  const task = {
    id: 1,
    downloadType: 'main',
    srcEntity: { type: 'image', imageType: 'default', id: archive.ids.galleryImage },
    resolvedDestPath: `${archive.root}/media/image.png`
  };
  const originalPath = task.resolvedDestPath;
  const originalHash = createHash('sha256').update(readFileSync(originalPath)).digest('hex');
  const originalMtime = statSync(originalPath).mtimeMs;
  const batch = new EventEmitter();
  batch.getTasks = () => [task];
  try {
    await withDownloader([
      ['targetEnd', { target: { type: 'post', id: archive.ids.galleryPost, isViewable: true, images: [{ id: archive.ids.galleryImage }] }, isSkipped: false }],
      ['phaseBegin', { phase: 'batchDownload', batch }],
      ['callback', () => batch.emit('taskSkip', { task, reason: { name: 'destFileExists', message: 'already present', existingDestFilePath: task.resolvedDestPath } })]
    ], async () => {
      const executor = createDownloaderJobExecutor(archive.root, account());
      const result = await executor(`https://www.patreon.com/posts/${archive.ids.galleryPost}`, {
        signal: new AbortController().signal,
        reportProgress() {}
      });
      assert.equal(result.retrieval, 'up_to_date');
      assert.equal(result.metrics.newlyDownloadedBytes, 0);
      assert.equal(result.metrics.newlyCompletedFiles, 0);
      assert.equal(result.metrics.existingVerifiedFiles, 1);
      assert.ok(result.metrics.existingVerifiedBytes > 0);
      assert.equal(result.metrics.networkTransferredBytes, null);
      assert.equal(result.metrics.averageBytesPerSecond, null);
      assert.equal(result.metrics.filesSkipped, 1);
    });
    assert.equal(createHash('sha256').update(readFileSync(originalPath)).digest('hex'), originalHash);
    assert.equal(statSync(originalPath).mtimeMs, originalMtime);
  }
  finally { archive.cleanup(); }
});

test('missing expected accessible media prevents an up-to-date outcome', async () => {
  const archive = await createSyntheticArchive();
  try {
    await withDownloader([
      ['targetEnd', {
        target: {
          type: 'post', id: archive.ids.galleryPost, isViewable: true,
          images: [{ id: archive.ids.galleryImage }],
          attachments: [{ id: 'missing-synthetic-attachment', downloadURL: 'https://example.invalid/file.zip' }]
        },
        isSkipped: false
      }]
    ], async () => {
      const executor = createDownloaderJobExecutor(archive.root, account());
      const result = await executor(`https://www.patreon.com/posts/${archive.ids.galleryPost}`, {
        signal: new AbortController().signal,
        reportProgress() {}
      });
      assert.equal(result.retrieval, 'partial');
    });
  }
  finally { archive.cleanup(); }
});

test('metrics count observed network deltas and separate media task types', async () => {
  const archive = await createSyntheticArchive();
  const tasks = [
    { id: 1, downloadType: 'main', srcEntity: { type: 'image', imageType: 'default', id: archive.ids.galleryImage }, resolvedDestPath: `${archive.root}/media/image.png` },
    { id: 2, downloadType: 'main', srcEntity: { type: 'attachment', id: 'attachment-1' }, resolvedDestPath: null },
    { id: 3, downloadType: 'main', srcEntity: { type: 'video', id: 'video-1' }, resolvedDestPath: null },
    { id: 4, downloadType: 'main', srcEntity: { type: 'audio', id: 'audio-1' }, resolvedDestPath: null },
    { id: 5, downloadType: 'thumbnail', srcEntity: { type: 'image', imageType: 'default', id: 'gallery-1' }, resolvedDestPath: null },
    { id: 6, downloadType: 'main', srcEntity: { type: 'image', imageType: 'campaignCoverPhoto', id: 'campaign-cover-1' }, resolvedDestPath: null }
  ];
  const batch = new EventEmitter();
  batch.getTasks = () => tasks;
  const emitTaskEvents = () => {
    for (const task of tasks) {
      batch.emit('taskStart', { task });
      if (task.id === 1) {
        batch.emit('taskProgress', { task, progress: { lengthUnit: 'byte', lengthDownloaded: 512, speed: 1 } });
        batch.emit('taskError', { error: { task }, willRetry: true });
        batch.emit('taskStart', { task });
        batch.emit('taskProgress', { task, progress: { lengthUnit: 'byte', lengthDownloaded: 256, speed: 0.5 } });
        batch.emit('taskProgress', { task, progress: { lengthUnit: 'byte', lengthDownloaded: 512, speed: 0.5 } });
      }
      batch.emit('taskComplete', { task });
    }
  };
  try {
    await withDownloader([
      ['targetEnd', { target: { type: 'post', id: archive.ids.galleryPost, isViewable: true, images: [{ id: archive.ids.galleryImage }] }, isSkipped: false }],
      ['phaseBegin', { phase: 'saveInfo', target: { type: 'post', id: archive.ids.galleryPost } }],
      ['phaseBegin', { phase: 'batchDownload', batch }],
      ['callback', emitTaskEvents]
    ], async () => {
      const executor = createDownloaderJobExecutor(archive.root, account());
      const result = await executor(`https://www.patreon.com/posts/${archive.ids.galleryPost}`, {
        signal: new AbortController().signal,
        reportProgress() {}
      });
      assert.equal(result.retrieval, 'retrieved');
      assert.equal(result.metrics.newlyCompletedFiles, 6);
      assert.ok(result.metrics.newlyDownloadedBytes > 0);
      assert.equal(result.metrics.networkTransferredBytes, 1024);
      assert.ok(result.metrics.averageBytesPerSecond > 0);
      assert.ok(result.metrics.jobWideAverageBytesPerSecond > 0);
      assert.ok(result.metrics.averageBytesPerSecond >= result.metrics.jobWideAverageBytesPerSecond);
      assert.equal(
        result.metrics.jobWideAverageBytesPerSecond,
        result.metrics.networkTransferredBytes / (result.metrics.elapsedMs / 1000)
      );
      assert.deepEqual(result.metrics.mediaCounters, {
        galleryImages: 1, attachments: 1, videos: 1, audio: 1,
        thumbnails: 1, campaignAssets: 1, metadataRecords: 1
      });
    });
  }
  finally { archive.cleanup(); }
});
