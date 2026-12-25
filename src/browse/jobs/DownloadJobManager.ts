import { randomUUID } from 'node:crypto';
import URLHelper from '../../utils/URLHelper.js';
import type { DownloadJobStore } from './DownloadJobStore.js';
import { storedJob } from './DownloadJobStore.js';
import type { DownloadJob, DownloadJobMediaCounters } from '../types/DownloadJob.js';

export interface DownloadJobExecutionContext {
  signal: AbortSignal;
  reportProgress: (progress: number | null, message: string, metrics?: Partial<DownloadJobMetrics>) => void;
}
export interface DownloadJobMetrics {
  filesDiscovered: number;
  filesCompleted: number;
  filesFailed: number;
  filesSkipped: number;
  newlyDownloadedBytes: number | null;
  existingVerifiedBytes: number | null;
  networkTransferredBytes: number | null;
  newlyCompletedFiles: number | null;
  existingVerifiedFiles: number | null;
  mediaCounters: DownloadJobMediaCounters | null;
  completedBytes: number;
  elapsedMs: number;
  transferRateBytesPerSecond: number | null;
  averageBytesPerSecond: number | null;
  jobWideAverageBytesPerSecond: number | null;
  estimatedRemainingSeconds: number | null;
}
export type DownloadJobRetrieval = 'unverified' | 'retrieved' | 'up_to_date' | 'preview_only' | 'inaccessible' | 'partial' | 'metadata_only' | 'failed';
export interface DownloadJobExecutionResult {
  retrieval: DownloadJobRetrieval;
  metrics?: Partial<DownloadJobMetrics>;
  message?: string;
}
export type DownloadJobExecutor = (targetURL: string, context: DownloadJobExecutionContext) => Promise<DownloadJobExecutionResult | 'credentialed_attempt' | 'preview' | undefined>;

export class DownloadJobManagerError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'DownloadJobManagerError';
    this.statusCode = statusCode;
  }
}

interface JobRecord {
  job: DownloadJob;
  targetURL: string;
  attempt: number;
  controller: AbortController | null;
}

export interface DownloadJobManagerOptions {
  executor: DownloadJobExecutor;
  concurrency?: number;
  maxQueued?: number;
  maxRetained?: number;
  now?: () => number;
  store?: DownloadJobStore;
}

export class DownloadJobManager {
  #options: Required<Omit<DownloadJobManagerOptions, 'store'>>;
  #jobs = new Map<string, JobRecord>();
  #active = 0;
  #idleWaiters: Array<() => void> = [];
  #store?: DownloadJobStore;

  constructor(options: DownloadJobManagerOptions) {
    const concurrency = options.concurrency ?? 1;
    const maxQueued = options.maxQueued ?? 20;
    const maxRetained = options.maxRetained ?? 100;
    if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4) {
      throw new Error('Invalid download job concurrency');
    }
    if (!Number.isSafeInteger(maxQueued) || maxQueued < 1 || maxQueued > 100) {
      throw new Error('Invalid download queue limit');
    }
    if (!Number.isSafeInteger(maxRetained) || maxRetained < maxQueued || maxRetained > 500) {
      throw new Error('Invalid download job retention limit');
    }
    this.#options = {
      executor: options.executor,
      concurrency,
      maxQueued,
      maxRetained,
      now: options.now ?? Date.now
    };
    this.#store = options.store;
    this.#restoreStoredJobs();
  }

  attachStore(store: DownloadJobStore) {
    if (!this.#store) {
      this.#store = store;
      this.#restoreStoredJobs();
    }
    else {
      store.close();
    }
  }

  #restoreStoredJobs() {
    for (const row of this.#store?.load() ?? []) {
      const restored = storedJob(row);
      this.#jobs.set(restored.job.id, { ...restored, controller: null });
    }
  }

  start() { this.#pump(); }

  submit(value: unknown): DownloadJob {
    const targetURL = this.#validateTarget(value);
    this.#prune();
    const duplicate = [...this.#jobs.values()].find(({ job, targetURL: existing }) =>
      existing === targetURL && ['queued', 'running', 'cancelling'].includes(job.state));
    if (duplicate) throw new DownloadJobManagerError('This target is already queued or running', 409);
    const pending = [...this.#jobs.values()]
      .filter(({ job }) => job.state === 'queued').length;
    if (pending >= this.#options.maxQueued) {
      throw new DownloadJobManagerError('Download queue is full', 429);
    }
    if (this.#jobs.size >= this.#options.maxRetained) {
      throw new DownloadJobManagerError('Download history is full', 429);
    }

    const now = new Date(this.#options.now()).toISOString();
    const job: DownloadJob = {
      id: randomUUID(),
      target: this.#displayTarget(targetURL),
      state: 'queued',
      progress: null,
      message: 'Waiting in queue',
      retrieval: 'unverified',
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
      estimatedRemainingSeconds: null,
      attempt: 0,
      createdAt: now,
      updatedAt: now
    };
    this.#jobs.set(job.id, {
      job,
      targetURL,
      attempt: 0,
      controller: null
    });
    this.#pump();
    return { ...this.#jobs.get(job.id)!.job };
  }

  retry(id: string): DownloadJob | null {
    const record = this.#jobs.get(id);
    if (!record) return null;
    if (!['failed', 'cancelled'].includes(record.job.state) || record.attempt >= 3) {
      throw new DownloadJobManagerError('This job cannot be retried', 409);
    }
    const pending = [...this.#jobs.values()].filter(({ job }) => job.state === 'queued').length;
    if (pending >= this.#options.maxQueued) throw new DownloadJobManagerError('Download queue is full', 429);
    record.attempt++;
    this.#update(record, { state: 'queued', progress: null, attempt: record.attempt, message: 'Retry queued' });
    this.#pump();
    return { ...record.job };
  }

  list(): DownloadJob[] {
    return [...this.#jobs.values()]
      .map(({ job }) => ({ ...job }))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  get(id: string): DownloadJob | null {
    const record = this.#jobs.get(id);
    return record ? { ...record.job } : null;
  }

  cancel(id: string): DownloadJob | null {
    const record = this.#jobs.get(id);
    if (!record) {
      return null;
    }
    if (record.job.state === 'queued') {
      this.#update(record, {
        state: 'cancelled',
        message: 'Cancelled before starting'
      });
    }
    else if (record.job.state === 'running' && record.controller) {
      this.#update(record, {
        state: 'cancelling',
        message: 'Cancellation requested'
      });
      record.controller.abort();
    }
    return { ...record.job };
  }

  cancelAll() {
    for (const record of this.#jobs.values()) {
      if (record.job.state === 'queued') {
        this.#update(record, {
          state: 'cancelled',
          message: 'Cancelled before starting'
        });
      }
      else if (record.job.state === 'running' && record.controller) {
        this.#update(record, {
          state: 'cancelling',
          message: 'Cancellation requested'
        });
        record.controller.abort();
      }
    }
  }

  waitForIdle(): Promise<void> {
    if (this.#active === 0) {
      return Promise.resolve();
    }
    return new Promise(resolve => this.#idleWaiters.push(resolve));
  }

  close() { this.#store?.close(); }

  #validateTarget(value: unknown): string {
    if (typeof value !== 'string' || value.length > 2048) {
      throw new DownloadJobManagerError('Invalid download target', 400);
    }
    let url: URL;
    try {
      url = new URL(value.trim());
    }
    catch {
      throw new DownloadJobManagerError('Invalid download target', 400);
    }
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !['patreon.com', 'www.patreon.com'].includes(url.hostname) ||
      !URLHelper.analyzeURL(url.toString())
    ) {
      throw new DownloadJobManagerError('Unsupported download target', 400);
    }
    url.search = '';
    url.hash = '';
    return url.toString();
  }

  #displayTarget(targetURL: string) {
    const url = new URL(targetURL);
    return `${url.origin}${url.pathname}`;
  }

  #pump() {
    while (this.#active < this.#options.concurrency) {
      const next = [...this.#jobs.values()]
        .find(({ job }) => job.state === 'queued');
      if (!next) {
        return;
      }
      this.#active++;
      void this.#run(next);
    }
  }

  async #run(record: JobRecord) {
    const controller = new AbortController();
    record.controller = controller;
    this.#update(record, {
      state: 'running',
      message: 'Starting download'
    });
    try {
      const result = await this.#options.executor(record.targetURL, {
        signal: controller.signal,
        reportProgress: (progress, message, metrics) => {
          if (
            record.job.state !== 'running' ||
            (progress !== null && !Number.isFinite(progress))
          ) {
            return;
          }
          const nextProgress = progress === null ? null : Math.min(99, Math.max(0, Math.floor(progress)));
          if (nextProgress !== null && record.job.progress !== null && nextProgress < record.job.progress) {
            return;
          }
          const safeMessage = typeof message === 'string'
            ? message.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) // eslint-disable-line no-control-regex
            : 'Downloading';
          this.#update(record, {
            ...(nextProgress !== null && nextProgress >= (record.job.progress ?? 0) ? { progress: nextProgress } : {}),
            ...sanitizeMetricUpdate(metrics),
            message: safeMessage || 'Downloading'
          });
        }
      });
      if (controller.signal.aborted) {
        this.#update(record, {
          state: 'cancelled',
          message: 'Download cancelled'
        });
      }
      else {
        const normalized = normalizeExecutionResult(result);
        const failed = ['failed', 'inaccessible', 'partial'].includes(normalized.retrieval);
        const fallbackMessage = normalized.retrieval === 'retrieved' ? `Retrieved ${normalized.metrics.filesCompleted} files` :
          normalized.retrieval === 'up_to_date' ? `Up to date; ${normalized.metrics.existingVerifiedFiles ?? 'existing'} files verified` :
          normalized.retrieval === 'preview_only' ? `Preview-only retrieval: ${normalized.metrics.filesCompleted} files` :
          normalized.retrieval === 'inaccessible' ? 'Target is inaccessible to this account' :
          normalized.retrieval === 'partial' ? `Partial retrieval: ${normalized.metrics.filesCompleted} files completed; some items failed` :
          normalized.retrieval === 'metadata_only' ? 'Post metadata saved; no media files were retrieved' :
          normalized.retrieval === 'failed' ? 'Download failed' :
          normalized.retrieval === 'unverified' ? 'Download ended; archive media outcome was not verified' :
          'Download completed';
        this.#update(record, {
          state: failed ? 'failed' : 'completed',
          progress: failed ? null : 100,
          retrieval: normalized.retrieval,
          ...normalized.metrics,
          message: safeJobMessage(normalized.message || fallbackMessage)
        });
      }
    }
    catch {
      this.#update(record, controller.signal.aborted ? {
        state: 'cancelled',
        message: 'Download cancelled'
      } : {
        state: 'failed',
        retrieval: 'failed',
        message: 'Download failed; check trusted server diagnostics'
      });
    }
    finally {
      record.controller = null;
      this.#active--;
      this.#pump();
      if (this.#active === 0) {
        for (const resolve of this.#idleWaiters.splice(0)) {
          resolve();
        }
      }
    }
  }

  #update(
    record: JobRecord,
    update: Partial<DownloadJob>
  ) {
    record.job = {
      ...record.job,
      ...update,
      updatedAt: new Date(this.#options.now()).toISOString()
    };
    this.#store?.save(record.job, record.targetURL, record.attempt);
  }

  #prune() {
    if (this.#jobs.size < this.#options.maxRetained) {
      return;
    }
    for (const [id, record] of this.#jobs) {
      if (
        record.job.state === 'completed' ||
        record.job.state === 'failed' ||
        record.job.state === 'cancelled'
      ) {
        this.#jobs.delete(id);
        this.#store?.delete(id);
        if (this.#jobs.size < this.#options.maxRetained) {
          return;
        }
      }
    }
  }
}

function safeJobMessage(message: string) {
  return message.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) || 'Download finished'; // eslint-disable-line no-control-regex -- job messages reject control characters
}

function nonNegativeInteger(value: unknown, fallback: number) {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fallback;
}

function emptyMediaCounters(): DownloadJobMediaCounters {
  return { galleryImages: 0, attachments: 0, videos: 0, audio: 0, thumbnails: 0, campaignAssets: 0, metadataRecords: 0 };
}

function sanitizeMediaCounters(value: unknown): DownloadJobMediaCounters {
  const counters = value && typeof value === 'object' ? value as Partial<DownloadJobMediaCounters> : {};
  const result = emptyMediaCounters();
  for (const key of Object.keys(result) as Array<keyof DownloadJobMediaCounters>) {
    const count = counters[key];
    result[key] = Number.isSafeInteger(count) && (count as number) >= 0 ? count as number : 0;
  }
  return result;
}

function sanitizeMetricUpdate(metrics?: Partial<DownloadJobMetrics>): Partial<DownloadJobMetrics> {
  if (!metrics) return {};
  const result: Partial<DownloadJobMetrics> = {};
  for (const key of ['filesDiscovered', 'filesCompleted', 'filesFailed', 'filesSkipped', 'completedBytes', 'elapsedMs'] as const) {
    if (metrics[key] === undefined) continue;
    if (Number.isSafeInteger(metrics[key]) && metrics[key] >= 0) result[key] = metrics[key];
  }
  for (const key of ['newlyDownloadedBytes', 'newlyCompletedFiles', 'existingVerifiedBytes', 'existingVerifiedFiles'] as const) {
    const value = metrics[key];
    if (value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)) result[key] = value;
  }
  for (const key of ['transferRateBytesPerSecond', 'averageBytesPerSecond', 'jobWideAverageBytesPerSecond', 'estimatedRemainingSeconds'] as const) {
    const value = metrics[key];
    if (value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)) result[key] = value;
  }
  const networkTransferredBytes = metrics.networkTransferredBytes;
  if (networkTransferredBytes === null || (typeof networkTransferredBytes === 'number' && Number.isSafeInteger(networkTransferredBytes) && networkTransferredBytes >= 0)) {
    result.networkTransferredBytes = networkTransferredBytes;
  }
  if (metrics.mediaCounters !== undefined) result.mediaCounters = metrics.mediaCounters === null ? null : sanitizeMediaCounters(metrics.mediaCounters);
  return result;
}

function normalizeExecutionResult(result: DownloadJobExecutionResult | 'credentialed_attempt' | 'preview' | undefined): { retrieval: DownloadJobRetrieval; metrics: DownloadJobMetrics; message?: string } {
  const value: DownloadJobExecutionResult = result === 'preview' ? { retrieval: 'preview_only' } :
    result === 'credentialed_attempt' || result === undefined ? { retrieval: 'unverified' } : result;
  const metrics = value.metrics || {};
  return {
    retrieval: value.retrieval,
    message: value.message,
    metrics: {
      filesDiscovered: nonNegativeInteger(metrics.filesDiscovered, 0),
      filesCompleted: nonNegativeInteger(metrics.filesCompleted, 0),
      filesFailed: nonNegativeInteger(metrics.filesFailed, 0),
      filesSkipped: nonNegativeInteger(metrics.filesSkipped, 0),
      newlyDownloadedBytes: metrics.newlyDownloadedBytes === null || metrics.newlyDownloadedBytes === undefined
        ? null : nonNegativeInteger(metrics.newlyDownloadedBytes, 0),
      existingVerifiedBytes: metrics.existingVerifiedBytes === null || metrics.existingVerifiedBytes === undefined
        ? null : nonNegativeInteger(metrics.existingVerifiedBytes, 0),
      networkTransferredBytes: typeof metrics.networkTransferredBytes === 'number' && Number.isSafeInteger(metrics.networkTransferredBytes) && metrics.networkTransferredBytes >= 0 ? metrics.networkTransferredBytes : null,
      newlyCompletedFiles: metrics.newlyCompletedFiles !== null && metrics.newlyCompletedFiles !== undefined
        ? nonNegativeInteger(metrics.newlyCompletedFiles, 0)
        : metrics.filesCompleted !== undefined ? nonNegativeInteger(metrics.filesCompleted, 0) : null,
      existingVerifiedFiles: metrics.existingVerifiedFiles === null || metrics.existingVerifiedFiles === undefined
        ? null : nonNegativeInteger(metrics.existingVerifiedFiles, 0),
      mediaCounters: metrics.mediaCounters === null || metrics.mediaCounters === undefined
        ? null : sanitizeMediaCounters(metrics.mediaCounters),
      completedBytes: nonNegativeInteger(metrics.completedBytes, 0),
      elapsedMs: nonNegativeInteger(metrics.elapsedMs, 0),
      transferRateBytesPerSecond: typeof metrics.transferRateBytesPerSecond === 'number' && Number.isFinite(metrics.transferRateBytesPerSecond) && metrics.transferRateBytesPerSecond >= 0 ? metrics.transferRateBytesPerSecond : null,
      averageBytesPerSecond: typeof metrics.averageBytesPerSecond === 'number' && Number.isFinite(metrics.averageBytesPerSecond) && metrics.averageBytesPerSecond >= 0 ? metrics.averageBytesPerSecond : null,
      jobWideAverageBytesPerSecond: typeof metrics.jobWideAverageBytesPerSecond === 'number' && Number.isFinite(metrics.jobWideAverageBytesPerSecond) && metrics.jobWideAverageBytesPerSecond >= 0 ? metrics.jobWideAverageBytesPerSecond : null,
      estimatedRemainingSeconds: typeof metrics.estimatedRemainingSeconds === 'number' && Number.isFinite(metrics.estimatedRemainingSeconds) && metrics.estimatedRemainingSeconds >= 0 ? metrics.estimatedRemainingSeconds : null
    }
  };
}
