import type {
  RequestHandler
} from 'express';

import {
  evaluateBrowserRequest,
  parseExternalBrowserOrigin
} from '../../utils/BrowserOriginPolicy.js';

import {
  getBrowserSecurityHeaders
} from '../../utils/BrowserSecurityHeaders.js';

const SINGLE_VALUE_HEADERS = new Set([
  'host',
  'origin',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest'
]);

/**
 * Inspect raw headers because Node.js may normalize
 * or discard duplicate HTTP header values.
 */
function hasDuplicateSecurityHeaders(
  rawHeaders: readonly string[]
): boolean {
  const seen = new Set<string>();

  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i].toLowerCase();

    if (!SINGLE_VALUE_HEADERS.has(name)) {
      continue;
    }

    if (seen.has(name)) {
      return true;
    }

    seen.add(name);
  }

  return false;
}

/**
 * Apply browser security controls before request
 * body parsing, static resources and API routing.
 *
 * This middleware is not an authentication layer.
 */
export function createBrowserSecurityMiddleware(
  configuredExternalOrigin: unknown = process.env.PAH_EXTERNAL_ORIGIN
):
  RequestHandler {

  const externalOrigin = parseExternalBrowserOrigin(
    configuredExternalOrigin
  );

  return (req, res, next) => {
    for (const [name, value] of Object.entries(
      getBrowserSecurityHeaders()
    )) {
      res.setHeader(name, value);
    }

    if (hasDuplicateSecurityHeaders(req.rawHeaders)) {
      res.status(400).json({
        error: 'Invalid request headers'
      });
      return;
    }

    // Use the actual local socket port rather than
    // trusting request-controlled header values.
    const port = req.socket.localPort;

    if (
      typeof port !== 'number' ||
      !Number.isSafeInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      res.status(500).json({
        error: 'Server configuration error'
      });
      return;
    }

    // OAuth callback exceptions remain route-scoped. Cloudflare Access may
    // return to the configured HTTPS authority as a cross-site top-level
    // document navigation; only that safe GET shape may pass Fetch Metadata.
    const oauthCallbackNavigation =
      req.method === 'GET' &&
      (req.path === '/auth/patreon/callback' || req.path === '/auth/patreon/complete') &&
      (req.headers.origin === undefined || req.headers.origin === 'https://www.patreon.com');
    const decision = evaluateBrowserRequest({
      method: req.method,
      host: req.headers.host,
      origin: oauthCallbackNavigation ? undefined : req.headers.origin,
      fetchSite: oauthCallbackNavigation ? undefined : req.headers['sec-fetch-site'],
      fetchMode: req.headers['sec-fetch-mode'],
      fetchDest: req.headers['sec-fetch-dest']
    }, port, externalOrigin);

    if (!decision.allowed) {
      if (decision.status === 405) {
        res.setHeader(
          'Allow',
          'GET, HEAD, POST'
        );
      }

      res.status(decision.status).json({
        error: decision.reason
      });

      return;
    }

    next();
  };
}
