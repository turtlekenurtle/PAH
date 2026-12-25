import type { Request, Response } from 'express';
import type { MemberArchiveImportService } from '../../import/MemberArchiveImportService.js';

export default class MemberArchiveImportAPIRequestHandler {
  #service: MemberArchiveImportService;

  constructor(service: MemberArchiveImportService) { this.#service = service; }

  create(req: Request, res: Response) {
    if (!req.is('application/json')) {
      res.status(415).json({ error: 'Unsupported content type' });
      return;
    }
    try { res.status(201).json(this.#service.createIntent(req.body)); }
    catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid import request' }); }
  }

  async upload(req: Request, res: Response) {
    if (!req.is('application/octet-stream')) {
      res.status(415).json({ error: 'Unsupported content type' });
      return;
    }
    const rawLength = req.headers['content-length'];
    const length = rawLength && /^\d{1,10}$/.test(rawLength) ? Number(rawLength) : undefined;
    try {
      const result = await this.#service.importFile(req.params.id, req, length);
      res.status(result.duplicate ? 200 : 201).json(result);
    }
    catch (error) {
      req.resume();
      const safeMessages = new Set([
        'Import request expired', 'Invalid import file size', 'Import file is too large',
        'Import file size mismatch', 'File content does not match its extension',
        'Invalid import destination', 'Could not index imported file'
      ]);
      const message = error instanceof Error && safeMessages.has(error.message)
        ? error.message
        : 'Import failed safely';
      res.status(message === 'Import failed safely' ? 500 : 400).json({ error: message });
    }
  }
}
