import Database from 'better-sqlite3';
import type { DownloadJob, DownloadJobState } from '../types/DownloadJob.js';

const MAX_STORED_JOBS = 500;

/** Durable, credential-free job metadata stored in the archive database. */
export class DownloadJobStore {
  #db: Database.Database;

  constructor(file: string) {
    this.#db = new Database(file, { timeout: 5000 });
    this.#db.pragma('busy_timeout = 5000');
    this.#db.transaction(() => {
      this.#db.exec(`
        CREATE TABLE IF NOT EXISTS pah_download_jobs (
          id TEXT PRIMARY KEY, target TEXT NOT NULL, target_url TEXT NOT NULL,
          state TEXT NOT NULL, progress INTEGER NOT NULL, message TEXT NOT NULL,
          retrieval TEXT NOT NULL DEFAULT 'preview',
          files_discovered INTEGER NOT NULL DEFAULT 0,
          files_completed INTEGER NOT NULL DEFAULT 0,
          files_failed INTEGER NOT NULL DEFAULT 0,
          files_skipped INTEGER NOT NULL DEFAULT 0,
          newly_downloaded_bytes INTEGER,
          existing_verified_bytes INTEGER,
          network_transferred_bytes INTEGER,
          newly_completed_files INTEGER,
          existing_verified_files INTEGER,
          media_counters TEXT,
          completed_bytes INTEGER NOT NULL DEFAULT 0,
          elapsed_ms INTEGER NOT NULL DEFAULT 0,
          transfer_rate_bytes_per_second REAL,
          average_bytes_per_second REAL,
          job_wide_average_bytes_per_second REAL,
          estimated_remaining_seconds REAL,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          attempt INTEGER NOT NULL DEFAULT 0
        );
      `);
      // Existing archive databases may contain an older version of this table.
      const columns = new Set((this.#db.pragma('table_info(pah_download_jobs)') as Array<{ name: string }>).map(column => column.name));
      const additions: Array<[string, string]> = [
        ['target_url', "TEXT NOT NULL DEFAULT ''"],
        ['retrieval', "TEXT NOT NULL DEFAULT 'preview'"],
        ['attempt', 'INTEGER NOT NULL DEFAULT 0'],
        ['files_discovered', 'INTEGER NOT NULL DEFAULT 0'],
        ['files_completed', 'INTEGER NOT NULL DEFAULT 0'],
        ['files_failed', 'INTEGER NOT NULL DEFAULT 0'],
        ['files_skipped', 'INTEGER NOT NULL DEFAULT 0'],
        ['newly_downloaded_bytes', 'INTEGER'],
        ['existing_verified_bytes', 'INTEGER'],
        ['network_transferred_bytes', 'INTEGER'],
        ['newly_completed_files', 'INTEGER'],
        ['existing_verified_files', 'INTEGER'],
        ['media_counters', 'TEXT'],
        ['completed_bytes', 'INTEGER NOT NULL DEFAULT 0'],
        ['elapsed_ms', 'INTEGER NOT NULL DEFAULT 0'],
        ['transfer_rate_bytes_per_second', 'REAL'],
        ['average_bytes_per_second', 'REAL'],
        ['job_wide_average_bytes_per_second', 'REAL'],
        ['estimated_remaining_seconds', 'REAL']
      ];
      for (const [name, declaration] of additions) {
        if (!columns.has(name)) this.#db.exec(`ALTER TABLE pah_download_jobs ADD COLUMN ${name} ${declaration}`);
      }
      if (!columns.has('target_url')) this.#db.exec("UPDATE pah_download_jobs SET target_url=target WHERE target_url=''");
      this.#db.exec('CREATE INDEX IF NOT EXISTS pah_download_jobs_created ON pah_download_jobs(created_at DESC)');
      this.#db.prepare("UPDATE pah_download_jobs SET state='failed', message='Interrupted by server restart', updated_at=? WHERE state IN ('running','cancelling')")
        .run(new Date().toISOString());
      this.#db.prepare(`DELETE FROM pah_download_jobs WHERE id IN (
        SELECT id FROM pah_download_jobs ORDER BY created_at DESC LIMIT -1 OFFSET ?
      )`).run(MAX_STORED_JOBS);
    })();
  }

  load() {
    return this.#db.prepare('SELECT * FROM pah_download_jobs ORDER BY created_at DESC LIMIT ?').all(MAX_STORED_JOBS) as Array<Record<string, unknown>>;
  }

  save(job: DownloadJob, targetURL: string, attempt: number) {
    const save = this.#db.transaction(() => {
      this.#db.prepare(`INSERT INTO pah_download_jobs (
          id,target,target_url,state,progress,message,retrieval,files_discovered,files_completed,
          files_failed,files_skipped,newly_downloaded_bytes,existing_verified_bytes,network_transferred_bytes,
          newly_completed_files,existing_verified_files,media_counters,completed_bytes,elapsed_ms,transfer_rate_bytes_per_second,
          average_bytes_per_second,job_wide_average_bytes_per_second,estimated_remaining_seconds,created_at,updated_at,attempt
        ) VALUES (
          @id,@target,@targetURL,@state,@progress,@message,@retrieval,@filesDiscovered,@filesCompleted,
          @filesFailed,@filesSkipped,@newlyDownloadedBytes,@existingVerifiedBytes,@networkTransferredBytes,
          @newlyCompletedFiles,@existingVerifiedFiles,@mediaCounters,@completedBytes,@elapsedMs,@transferRateBytesPerSecond,
          @averageBytesPerSecond,@jobWideAverageBytesPerSecond,@estimatedRemainingSeconds,@createdAt,@updatedAt,@attempt
        )
        ON CONFLICT(id) DO UPDATE SET
          state=@state,progress=@progress,message=@message,retrieval=@retrieval,
          files_discovered=@filesDiscovered,files_completed=@filesCompleted,files_failed=@filesFailed,
          files_skipped=@filesSkipped,newly_downloaded_bytes=@newlyDownloadedBytes,
          existing_verified_bytes=@existingVerifiedBytes,network_transferred_bytes=@networkTransferredBytes,
          newly_completed_files=@newlyCompletedFiles,existing_verified_files=@existingVerifiedFiles,
          media_counters=@mediaCounters,completed_bytes=@completedBytes,elapsed_ms=@elapsedMs,
          transfer_rate_bytes_per_second=@transferRateBytesPerSecond,
          average_bytes_per_second=@averageBytesPerSecond,
          job_wide_average_bytes_per_second=@jobWideAverageBytesPerSecond,
          estimated_remaining_seconds=@estimatedRemainingSeconds,updated_at=@updatedAt,attempt=@attempt`)
        .run({
          ...job,
          progress: job.progress ?? -1,
          filesDiscovered: job.filesDiscovered ?? 0,
          filesCompleted: job.filesCompleted ?? 0,
          filesFailed: job.filesFailed ?? 0,
          filesSkipped: job.filesSkipped ?? 0,
          newlyDownloadedBytes: job.newlyDownloadedBytes ?? null,
          existingVerifiedBytes: job.existingVerifiedBytes ?? null,
          networkTransferredBytes: job.networkTransferredBytes ?? null,
          newlyCompletedFiles: job.newlyCompletedFiles ?? null,
          existingVerifiedFiles: job.existingVerifiedFiles ?? null,
          mediaCounters: job.mediaCounters ? JSON.stringify(job.mediaCounters) : null,
          completedBytes: job.completedBytes ?? 0,
          elapsedMs: job.elapsedMs ?? 0,
          transferRateBytesPerSecond: job.transferRateBytesPerSecond ?? null,
          averageBytesPerSecond: job.averageBytesPerSecond ?? null,
          jobWideAverageBytesPerSecond: job.jobWideAverageBytesPerSecond ?? null,
          estimatedRemainingSeconds: job.estimatedRemainingSeconds ?? null,
          targetURL,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          attempt
        });
      this.#db.prepare(`DELETE FROM pah_download_jobs WHERE id IN (
        SELECT id FROM pah_download_jobs ORDER BY created_at DESC LIMIT -1 OFFSET ?
      )`).run(MAX_STORED_JOBS);
    });
    save();
  }

  delete(id: string) { this.#db.prepare('DELETE FROM pah_download_jobs WHERE id=?').run(id); }

  close() { this.#db.close(); }
}

export function storedJob(row: Record<string, unknown>): { job: DownloadJob; targetURL: string; attempt: number } {
  const retrieval = ['unverified', 'retrieved', 'up_to_date', 'preview_only', 'inaccessible', 'partial', 'metadata_only', 'failed', 'credentialed_attempt', 'preview'].includes(String(row.retrieval))
    ? String(row.retrieval) as DownloadJob['retrieval']
    : 'unverified';
  const nullableInteger = (value: unknown) => value === null || value === undefined || !Number.isSafeInteger(Number(value)) || Number(value) < 0 ? null : Number(value);
  let mediaCounters: DownloadJob['mediaCounters'] = null;
  if (typeof row.media_counters === 'string') {
    try {
      const parsed: unknown = JSON.parse(row.media_counters);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const object = parsed as Record<string, unknown>;
        const keys = ['galleryImages', 'attachments', 'videos', 'audio', 'thumbnails', 'campaignAssets', 'metadataRecords'] as const;
        if (keys.every(key => Number.isSafeInteger(object[key]) && Number(object[key]) >= 0)) {
          mediaCounters = {
            galleryImages: Number(object.galleryImages), attachments: Number(object.attachments),
            videos: Number(object.videos), audio: Number(object.audio),
            thumbnails: Number(object.thumbnails), campaignAssets: Number(object.campaignAssets),
            metadataRecords: Number(object.metadataRecords)
          };
        }
      }
    }
    catch { /* Corrupt optional metrics remain unavailable; other job data stays readable. */ }
  }
  return {
    job: {
      id: String(row.id), target: String(row.target), state: String(row.state) as DownloadJobState,
      progress: row.progress === null || row.progress === undefined || Number(row.progress) < 0 ? null : Number(row.progress), message: String(row.message),
      retrieval,
      filesDiscovered: Number(row.files_discovered ?? 0),
      filesCompleted: Number(row.files_completed ?? 0),
      filesFailed: Number(row.files_failed ?? 0),
      filesSkipped: Number(row.files_skipped ?? 0),
      newlyDownloadedBytes: nullableInteger(row.newly_downloaded_bytes),
      existingVerifiedBytes: nullableInteger(row.existing_verified_bytes),
      networkTransferredBytes: nullableInteger(row.network_transferred_bytes),
      newlyCompletedFiles: nullableInteger(row.newly_completed_files),
      existingVerifiedFiles: nullableInteger(row.existing_verified_files),
      mediaCounters,
      completedBytes: Number(row.completed_bytes ?? 0),
      elapsedMs: Number(row.elapsed_ms ?? 0),
      transferRateBytesPerSecond: row.transfer_rate_bytes_per_second === null || row.transfer_rate_bytes_per_second === undefined ? null : Number(row.transfer_rate_bytes_per_second),
      averageBytesPerSecond: row.average_bytes_per_second === null || row.average_bytes_per_second === undefined ? null : Number(row.average_bytes_per_second),
      jobWideAverageBytesPerSecond: row.job_wide_average_bytes_per_second === null || row.job_wide_average_bytes_per_second === undefined ? null : Number(row.job_wide_average_bytes_per_second),
      estimatedRemainingSeconds: row.estimated_remaining_seconds === null || row.estimated_remaining_seconds === undefined ? null : Number(row.estimated_remaining_seconds),
      attempt: Number(row.attempt ?? 0),
      createdAt: String(row.created_at), updatedAt: String(row.updated_at)
    },
    targetURL: String(row.target_url || row.target), attempt: Number(row.attempt ?? 0)
  };
}
