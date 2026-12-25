import { closeSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import Downloader from '../../downloaders/Downloader.js';
import { TargetSkipReason } from '../../downloaders/DownloaderEvent.js';
import DB from '../db/index.js';
import { openArchiveFile } from '../../utils/ArchiveFilePolicy.js';
import type { AccountConnectionProvider } from '../auth/AccountConnectionProvider.js';
import type {
  DownloadJobExecutionContext,
  DownloadJobExecutionResult,
  DownloadJobExecutor,
  DownloadJobMetrics
} from './DownloadJobManager.js';
import type { DownloadJobMediaCounters } from '../types/DownloadJob.js';
import type { Post } from '../../entities/Post.js';
import type { Product } from '../../entities/Product.js';

interface TrackedTarget {
  id: string;
  type: 'post' | 'product';
  expectedMediaIds: string[];
}

interface PersistedMediaSummary {
  records: number;
  media: number;
  previewMedia: number;
  completedBytes: number;
  newFullMediaFiles: number;
  existingVerifiedFiles: number;
  existingVerifiedBytes: number;
  missingExpectedMedia: number;
}

type MediaCounterKey = keyof DownloadJobMediaCounters;
type RuntimeMetrics = Omit<DownloadJobMetrics, 'newlyDownloadedBytes' | 'newlyCompletedFiles' | 'mediaCounters'> & {
  newlyDownloadedBytes: number;
  newlyCompletedFiles: number;
  mediaCounters: DownloadJobMediaCounters;
};

interface NetworkTaskProgress {
  lastTransferred: number;
  startedAt: number;
  observedBytes: boolean;
}

function emptyMediaCounters(): DownloadJobMediaCounters {
  return { galleryImages: 0, attachments: 0, videos: 0, audio: 0, thumbnails: 0, campaignAssets: 0, metadataRecords: 0 };
}

function emptyMetrics(): RuntimeMetrics {
  return {
    filesDiscovered: 0,
    filesCompleted: 0,
    filesFailed: 0,
    filesSkipped: 0,
    newlyDownloadedBytes: 0,
    existingVerifiedBytes: null,
    networkTransferredBytes: null,
    newlyCompletedFiles: 0,
    existingVerifiedFiles: null,
    mediaCounters: emptyMediaCounters(),
    completedBytes: 0,
    elapsedMs: 0,
    transferRateBytesPerSecond: null,
    averageBytesPerSecond: null,
    jobWideAverageBytesPerSecond: null,
    estimatedRemainingSeconds: null
  };
}

function safeCompletedFileSize(dataDir: string, filePath: string | null | undefined) {
  if (!filePath) return 0;
  const root = path.resolve(dataDir);
  const absolute = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(root, filePath);
  const relative = path.relative(root, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return 0;
  try {
    const file = openArchiveFile(root, relative.replace(/\\/g, '/'));
    try { return file.stat.size; }
    finally { closeSync(file.fd); }
  }
  catch { return 0; }
}

async function inspectPersistedMedia(
  dataDir: string,
  targets: Iterable<TrackedTarget>,
  newlyCompletedPaths: ReadonlySet<string>
): Promise<PersistedMediaSummary> {
  const targetList = [...targets];
  const expectedMediaIds = new Set(targetList.flatMap(target => target.expectedMediaIds));
  const empty: PersistedMediaSummary = { records: 0, media: 0, previewMedia: 0, completedBytes: 0, newFullMediaFiles: 0, existingVerifiedFiles: 0, existingVerifiedBytes: 0, missingExpectedMedia: expectedMediaIds.size };
  if (targetList.length === 0) return empty;
  const dbFile = path.join(path.resolve(dataDir), '.patreon-dl', 'db.sqlite');
  const db = await DB.getInstance(dbFile, false, null);
  const result = { ...empty };
  const seen = new Set<string>();
  const verifiedMediaIds = new Set<string>();
  try {
    for (const target of targetList) {
      const content = db.get<{ is_viewable: number }>(
        'SELECT is_viewable FROM content WHERE content_id = ? AND content_type = ?',
        [target.id, target.type]
      );
      if (!content) continue;
      result.records++;
      const media = db.all<{ media_id: string; is_preview: number; download_path: string }>(`
        SELECT media.media_id, content_media.is_preview, media.download_path
        FROM content_media
        INNER JOIN media ON media.media_id = content_media.media_id
        WHERE content_media.content_id = ? AND content_media.content_type = ?
      `, [target.id, target.type]);
      for (const row of media) {
        if (seen.has(row.media_id)) continue;
        const bytes = safeCompletedFileSize(dataDir, row.download_path);
        if (bytes < 1) continue;
        seen.add(row.media_id);
        result.completedBytes += bytes;
        const absolute = path.isAbsolute(row.download_path)
          ? path.resolve(row.download_path)
          : path.resolve(path.resolve(dataDir), row.download_path);
        if (!newlyCompletedPaths.has(absolute)) {
          result.existingVerifiedFiles++;
          result.existingVerifiedBytes += bytes;
        }
        if (row.is_preview) result.previewMedia++;
        else if (content.is_viewable) {
          result.media++;
          if (newlyCompletedPaths.has(absolute)) result.newFullMediaFiles++;
          verifiedMediaIds.add(row.media_id);
        }
      }
    }
    result.missingExpectedMedia = [...expectedMediaIds].filter(id => !verifiedMediaIds.has(id)).length;
  }
  finally { db.close(); }
  return result;
}

function targetMediaIds(target: Post | Product): string[] {
  const accessible = target.type === 'post' ? target.isViewable : target.isAccessible;
  if (!accessible) return [];
  const media = target.type === 'post'
    ? [...(target.images ?? []), ...(target.attachments ?? []), target.audio, target.video]
    : (target.contentMedia ?? []);
  return [...new Set(media.filter(item => item !== null).map(item => item?.id).filter((id): id is string => typeof id === 'string'))];
}

function taskMediaCounter(task: { downloadType: string; srcEntity: { type: string; imageType?: string } }): Exclude<MediaCounterKey, 'metadataRecords'> | null {
  if (task.downloadType === 'thumbnail' || task.srcEntity.type === 'dummy') return 'thumbnails';
  switch (task.srcEntity.type) {
    case 'image': return task.srcEntity.imageType === 'default' || task.srcEntity.imageType === 'single' ? 'galleryImages' : 'campaignAssets';
    case 'attachment':
    case 'file': return 'attachments';
    case 'video': return 'videos';
    case 'audio': return 'audio';
    default: return null;
  }
}

export function createDownloaderJobExecutor(
  dataDir: string,
  account: AccountConnectionProvider
): DownloadJobExecutor {
  return async (targetURL, context) => {
    const status = account.getStatus();
    if (status.state === 'expired' || status.state === 'unavailable' || status.state === 'verifying') {
      throw new Error('Account connection must be verified');
    }

    if (status.state === 'connected') {
      const refreshed = await account.connect(context.signal);
      if (refreshed.state !== 'connected') {
        throw new Error('Account connection has expired or is unavailable');
      }
      return account.withAuthorizedCredential(cookie => runDownloader(targetURL, dataDir, cookie, context));
    }
    return runDownloader(targetURL, dataDir, undefined, context);
  };
}

async function runDownloader(
  targetURL: string,
  dataDir: string,
  cookie: string | undefined,
  context: DownloadJobExecutionContext
): Promise<DownloadJobExecutionResult> {
  const startedAt = performance.now();
  const metrics = emptyMetrics();
  const targets = new Map<string, TrackedTarget>();
  const activeRates = new Map<string, number>();
  const activeNetworkTasks = new Map<string, NetworkTaskProgress>();
  const newlyCompletedPaths = new Set<string>();
  const countedMediaItems = new Map<Exclude<MediaCounterKey, 'metadataRecords'>, Set<string>>();
  let observedNetworkBytes = 0;
  let networkProgressObserved = false;
  let networkActiveDurationMs = 0;
  let finalTaskError = false;
  let inaccessibleTargets = 0;
  const elapsed = () => Math.max(0, Math.round(performance.now() - startedAt));
  const report = (message: string) => {
    metrics.elapsedMs = elapsed();
    metrics.networkTransferredBytes = networkProgressObserved ? observedNetworkBytes : null;
    metrics.transferRateBytesPerSecond = activeRates.size
      ? [...activeRates.values()].reduce((sum, rate) => sum + rate, 0)
      : null;
    context.reportProgress(null, message, metrics);
  };

  report('Preparing downloader');
  const downloader = await Downloader.getInstance(targetURL, { outDir: dataDir, cookie });
  downloader.on('fetchBegin', () => report('Fetching target and archive metadata'));
  downloader.on('targetEnd', event => {
    if (event.target.type === 'post' || event.target.type === 'product') {
      targets.set(`${event.target.type}:${event.target.id}`, {
        id: event.target.id,
        type: event.target.type,
        expectedMediaIds: targetMediaIds(event.target)
      });
    }
    if (event.isSkipped && event.skipReason === TargetSkipReason.Inaccessible) inaccessibleTargets++;
  });
  downloader.on('phaseBegin', event => {
    if (!('batch' in event)) {
      if (event.phase === 'saveInfo') metrics.mediaCounters.metadataRecords++;
      report(event.phase === 'saveInfo' ? 'Saving archive metadata' : 'Preparing media files');
      return;
    }
    const { batch } = event;
    metrics.filesDiscovered += batch.getTasks().length;
    report(`${metrics.filesCompleted} of ${metrics.filesDiscovered} discovered files completed`);
    const closeNetworkTask = (taskId: string) => {
      const state = activeNetworkTasks.get(taskId);
      if (state?.observedBytes) networkActiveDurationMs += Math.max(0, performance.now() - state.startedAt);
      activeNetworkTasks.delete(taskId);
      activeRates.delete(taskId);
    };
    batch.on('taskStart', ({ task }) => {
      closeNetworkTask(String(task.id));
      activeNetworkTasks.set(String(task.id), { lastTransferred: 0, startedAt: performance.now(), observedBytes: false });
    });
    batch.on('taskProgress', ({ task, progress }) => {
      const taskId = String(task.id);
      if (progress?.lengthUnit === 'byte' && Number.isSafeInteger(progress.lengthDownloaded) && progress.lengthDownloaded >= 0) {
        networkProgressObserved = true;
        const state = activeNetworkTasks.get(taskId) ?? { lastTransferred: 0, startedAt: performance.now(), observedBytes: false };
        const current = progress.lengthDownloaded;
        observedNetworkBytes += current >= state.lastTransferred ? current - state.lastTransferred : current;
        state.lastTransferred = current;
        state.observedBytes = true;
        activeNetworkTasks.set(taskId, state);
        if (Number.isFinite(progress.speed) && progress.speed >= 0) activeRates.set(taskId, progress.speed * 1000);
        else activeRates.delete(taskId);
      }
      else activeRates.delete(taskId);
      report(`${metrics.filesCompleted} of ${metrics.filesDiscovered} discovered files completed`);
    });
    batch.on('taskSpawn', () => {
      metrics.filesDiscovered++;
      report(`${metrics.filesCompleted} of ${metrics.filesDiscovered} discovered files`);
    });
    batch.on('taskComplete', ({ task }) => {
      closeNetworkTask(String(task.id));
      metrics.filesCompleted++;
      metrics.newlyCompletedFiles++;
      const size = safeCompletedFileSize(dataDir, task.resolvedDestPath);
      metrics.newlyDownloadedBytes += size;
      if (task.resolvedDestPath && size > 0) newlyCompletedPaths.add(path.resolve(task.resolvedDestPath));
      const category = taskMediaCounter(task);
      if (category) {
        let counted = countedMediaItems.get(category);
        if (!counted) { counted = new Set<string>(); countedMediaItems.set(category, counted); }
        const itemId = task.srcEntity.id;
        if (!counted.has(itemId)) {
          counted.add(itemId);
          metrics.mediaCounters[category]++;
        }
      }
      report(`${metrics.filesCompleted} of ${metrics.filesDiscovered} discovered files completed`);
    });
    batch.on('taskSkip', ({ task }) => {
      closeNetworkTask(String(task.id));
      metrics.filesSkipped++;
      report(`${metrics.filesCompleted} completed; ${metrics.filesSkipped} skipped`);
    });
    batch.on('taskAbort', ({ task }) => {
      closeNetworkTask(String(task.id));
      report(`${metrics.filesCompleted} completed; ${metrics.filesSkipped} skipped; download task aborted`);
    });
    batch.on('taskError', ({ error, willRetry }) => {
      if (!willRetry) {
        metrics.filesFailed++;
        finalTaskError = true;
      }
      closeNetworkTask(String(error.task.id));
      report(`${metrics.filesCompleted} completed; ${metrics.filesFailed} failed`);
    });
  });

  const endResult: { value: { aborted: boolean; error?: unknown } | null } = { value: null };
  downloader.once('end', result => { endResult.value = result; });
  await downloader.start({ signal: context.signal });
  metrics.elapsedMs = elapsed();
  metrics.transferRateBytesPerSecond = null;
  metrics.networkTransferredBytes = networkProgressObserved ? observedNetworkBytes : null;
  metrics.averageBytesPerSecond = networkProgressObserved && networkActiveDurationMs > 0
    ? observedNetworkBytes / (networkActiveDurationMs / 1000)
    : null;
  metrics.jobWideAverageBytesPerSecond = networkProgressObserved && metrics.elapsedMs > 0
    ? observedNetworkBytes / (metrics.elapsedMs / 1000)
    : null;
  metrics.estimatedRemainingSeconds = null;
  if (context.signal.aborted || endResult.value?.aborted) {
    return { retrieval: 'failed', metrics, message: 'Download cancelled' };
  }

  const persisted = await inspectPersistedMedia(dataDir, targets.values(), newlyCompletedPaths);
  metrics.completedBytes = persisted.completedBytes;
  metrics.existingVerifiedBytes = persisted.existingVerifiedBytes;
  metrics.existingVerifiedFiles = persisted.existingVerifiedFiles;
  if (inaccessibleTargets > 0 && persisted.media === 0 && persisted.previewMedia === 0) {
    return { retrieval: 'inaccessible', metrics };
  }
  if (finalTaskError || endResult.value?.error || inaccessibleTargets > 0) {
    return persisted.media + persisted.previewMedia > 0
      ? { retrieval: 'partial', metrics }
      : { retrieval: 'failed', metrics };
  }
  if (persisted.missingExpectedMedia > 0) {
    if (persisted.media === 0 && persisted.previewMedia > 0) return { retrieval: 'preview_only', metrics };
    return persisted.media + persisted.previewMedia > 0
      ? { retrieval: 'partial', metrics }
      : { retrieval: 'failed', metrics };
  }
  if (persisted.newFullMediaFiles > 0) return { retrieval: 'retrieved', metrics };
  if (persisted.media > 0) return { retrieval: 'up_to_date', metrics };
  if (persisted.previewMedia > 0) return { retrieval: 'preview_only', metrics };
  if (persisted.records > 0) return { retrieval: 'metadata_only', metrics };
  return { retrieval: 'unverified', metrics };
}
