import type { Request, Response } from 'express';
import {
  DownloadJobManagerError
} from '../../jobs/DownloadJobManager.js';
import type { DownloadJobManager } from '../../jobs/DownloadJobManager.js';
import fs from 'node:fs';
import path from 'node:path';

export default class DownloadJobsAPIRequestHandler {
  #manager: DownloadJobManager;
  #dataDir: string;

  constructor(manager: DownloadJobManager, dataDir = process.cwd()) {
    this.#manager = manager;
    this.#dataDir = dataDir;
  }

  list(_req: Request, res: Response) {
    res.json({ jobs: this.#manager.list() });
  }

  submit(req: Request, res: Response) {
    if (!req.is('application/json')) {
      res.status(415).json({ error: 'Unsupported content type' });
      return;
    }
    try {
      const job = this.#manager.submit(req.body?.target);
      res.status(202).json({ job });
    }
    catch (error) {
      if (error instanceof DownloadJobManagerError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(400).json({ error: 'Invalid download target' });
    }
  }

  cancel(req: Request, res: Response) {
    const job = this.#manager.cancel(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Download job not found' });
      return;
    }
    res.json({ job });
  }

  retry(req: Request, res: Response) {
    try {
      const job = this.#manager.retry(req.params.id);
      if (!job) {
        res.status(404).json({ error: 'Download job not found' });
        return;
      }
      res.status(202).json({ job });
    }
    catch (error) {
      if (error instanceof DownloadJobManagerError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(400).json({ error: 'Invalid retry request' });
    }
  }

  storageUsage(_req: Request, res: Response) {
    let bytes = 0;
    const visit = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) visit(target);
        else if (entry.isFile()) bytes += fs.statSync(target).size;
      }
    };
    try { visit(this.#dataDir); res.json({ bytes }); }
    catch { res.status(503).json({ error: 'Archive storage usage unavailable' }); }
  }
}
