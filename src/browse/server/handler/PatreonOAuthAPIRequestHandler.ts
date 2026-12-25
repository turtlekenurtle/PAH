import type { Request, Response } from 'express';
import type { PatreonOAuthProvider } from '../../auth/PatreonOAuthProvider.js';

export default class PatreonOAuthAPIRequestHandler {
  #provider: PatreonOAuthProvider;

  constructor(provider: PatreonOAuthProvider) {
    this.#provider = provider;
  }

  status(_req: Request, res: Response) {
    res.json(this.#provider.getStatus());
  }

  start(_req: Request, res: Response) {
    const location = this.#provider.beginAuthorization();
    if (!location) {
      res.status(503).json({ state: 'not_configured' });
      return;
    }
    res.redirect(302, location);
  }

  async callback(req: Request, res: Response) {
    await this.#provider.handleCallback({
      state: req.query.state,
      code: req.query.code,
      error: req.query.error
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.redirect(303, '/auth/patreon/complete');
  }

  complete(_req: Request, res: Response) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(200).send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Patreon authorization complete</title></head>
<body><main><h1>Patreon authorization response received</h1><p>Return to PAH to view the safe connection status.</p><p><a href="/downloads">Continue to the download manager</a></p></main></body></html>`);
  }
}
