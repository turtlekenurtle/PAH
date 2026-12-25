export interface BrowserRequestContext {
  method: unknown;
  host: unknown;
  origin?: unknown;
  fetchSite?: unknown;
  fetchMode?: unknown;
  fetchDest?: unknown;
}

export type BrowserRequestDecision =
  | {
      allowed: true;
    }
  | {
      allowed: false;
      status: 400 | 403 | 405;
      reason: string;
    };

function deny(
  status: 400 | 403 | 405,
  reason: string
): BrowserRequestDecision {
  return {
    allowed: false,
    status,
    reason
  };
}

function isValidPort(port: number): boolean {
  return Number.isSafeInteger(port) &&
    port >= 1 &&
    port <= 65535;
}

/**
 * Validate and canonicalize the optional HTTPS origin.
 * The configured value must be an origin, not a URL path
 * or a wildcard pattern. Empty environment values mean unset.
 */
export function parseExternalBrowserOrigin(
  value: unknown
): string | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }

  if (typeof value !== 'string' || value.length > 512) {
    throw new Error('Invalid PAH_EXTERNAL_ORIGIN');
  }

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);

    if (code <= 0x20 || code === 0x7f) {
      throw new Error('Invalid PAH_EXTERNAL_ORIGIN');
    }
  }

  if (value.includes('*')) {
    throw new Error('Invalid PAH_EXTERNAL_ORIGIN');
  }

  let parsed: URL;

  try {
    parsed = new URL(value);
  }
  catch {
    throw new Error('Invalid PAH_EXTERNAL_ORIGIN');
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.pathname !== '/' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.origin !== value ||
    parsed.hostname.includes('*')
  ) {
    throw new Error('Invalid PAH_EXTERNAL_ORIGIN');
  }

  return parsed.origin;
}

function externalAuthority(
  externalOrigin: string | undefined
): string | undefined {
  if (externalOrigin === undefined) {
    return undefined;
  }

  return new URL(externalOrigin).host.toLowerCase();
}

/**
 * Only trust explicit local authorities and, when configured,
 * one exact HTTPS authority. Never derive trust from forwarded
 * headers, DNS resolution, or request URLs.
 */
export function getAllowedBrowserHosts(
  port: number,
  configuredExternalOrigin?: unknown
): string[] {
  if (!isValidPort(port)) {
    throw new Error('Invalid browser server port');
  }

  const hosts = port === 80
    ? [
        '127.0.0.1',
        '127.0.0.1:80',
        'localhost',
        'localhost:80'
      ]
    : [
        `127.0.0.1:${port}`,
        `localhost:${port}`
      ];

  const authority = externalAuthority(
    parseExternalBrowserOrigin(configuredExternalOrigin)
  );

  if (authority !== undefined) {
    hosts.push(authority);
  }

  return hosts;
}

export function isAllowedBrowserHost(
  host: unknown,
  port: number,
  configuredExternalOrigin?: unknown
): host is string {
  if (typeof host !== 'string' || host.length === 0) {
    return false;
  }

  const externalOrigin = parseExternalBrowserOrigin(
    configuredExternalOrigin
  );
  const maxLength = externalOrigin === undefined ? 64 : 512;

  if (host.length > maxLength) {
    return false;
  }

  return getAllowedBrowserHosts(port, externalOrigin)
    .includes(host.toLowerCase());
}

/**
 * Match an HTTP loopback Origin or the exact configured HTTPS
 * Origin for its corresponding Host authority.
 */
export function isMatchingBrowserOrigin(
  origin: unknown,
  host: string,
  port: number,
  configuredExternalOrigin?: unknown
): boolean {
  if (
    typeof origin !== 'string' ||
    origin.length === 0 ||
    origin.length > 512
  ) {
    return false;
  }

  const externalOrigin = parseExternalBrowserOrigin(
    configuredExternalOrigin
  );

  if (!isAllowedBrowserHost(host, port, externalOrigin)) {
    return false;
  }

  const authority = externalAuthority(externalOrigin);

  if (authority !== undefined && host.toLowerCase() === authority) {
    return origin === externalOrigin;
  }

  if (host.length > 64) {
    return false;
  }

  const expectedHost = host.toLowerCase();
  const canonicalHost = port === 80
    ? expectedHost.replace(/:80$/, '')
    : expectedHost;

  return origin === `http://${canonicalHost}`;
}

function isExternalAccessNavigation(
  request: BrowserRequestContext,
  externalOrigin: string | undefined
): boolean {
  const authority = externalAuthority(externalOrigin);

  return authority !== undefined &&
    typeof request.host === 'string' &&
    request.host.toLowerCase() === authority &&
    request.method === 'GET' &&
    request.origin === undefined &&
    request.fetchSite === 'cross-site' &&
    request.fetchMode === 'navigate' &&
    request.fetchDest === 'document';
}

/**
 * Browser-origin protection for the loopback-only PAH archive
 * server, optionally reached by a separately authenticated HTTPS
 * reverse proxy. This policy is not authentication.
 */
export function evaluateBrowserRequest(
  request: BrowserRequestContext,
  port: number,
  configuredExternalOrigin?: unknown
): BrowserRequestDecision {
  if (!isValidPort(port)) {
    return deny(400, 'Invalid server configuration');
  }

  let externalOrigin: string | undefined;

  try {
    externalOrigin = parseExternalBrowserOrigin(
      configuredExternalOrigin
    );
  }
  catch {
    return deny(400, 'Invalid server configuration');
  }

  if (!isAllowedBrowserHost(request.host, port, externalOrigin)) {
    return deny(400, 'Invalid request host');
  }

  if (
    request.method !== 'GET' &&
    request.method !== 'HEAD' &&
    request.method !== 'POST'
  ) {
    return deny(405, 'Method not allowed');
  }

  const accessNavigation = isExternalAccessNavigation(
    request,
    externalOrigin
  );

  if (
    request.fetchSite !== undefined &&
    request.fetchSite !== 'same-origin' &&
    request.fetchSite !== 'none' &&
    !accessNavigation
  ) {
    return deny(403, 'Request origin rejected');
  }

  if (
    request.origin !== undefined &&
    !isMatchingBrowserOrigin(
      request.origin,
      request.host,
      port,
      externalOrigin
    )
  ) {
    return deny(403, 'Request origin rejected');
  }

  if (
    request.method === 'POST' &&
    request.origin === undefined
  ) {
    return deny(403, 'Request origin required');
  }

  return {
    allowed: true
  };
}
