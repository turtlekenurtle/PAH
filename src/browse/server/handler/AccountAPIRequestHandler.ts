import type { Request, Response } from 'express';
import type { AccountConnectionProvider } from '../../auth/AccountConnectionProvider.js';

export default class AccountAPIRequestHandler {
  #provider: AccountConnectionProvider;

  constructor(provider: AccountConnectionProvider) {
    this.#provider = provider;
  }

  getStatus(_req: Request, res: Response) {
    res.json(this.#provider.getStatus());
  }

  async connect(_req: Request, res: Response) {
    try {
      const status = await this.#provider.connect();
      res.json(status);
    }
    catch {
      res.status(503).json({
        state: 'unavailable',
        checkedAt: null,
        expiresAt: null
      });
    }
  }
}
