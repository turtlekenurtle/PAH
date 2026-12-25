import { isIP } from 'node:net';

/** Conservative URL policy: DNS names only. OS-level filtering is still required. */
export function assertPublicHostname(url: URL): void {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const bare = host.replace(/^\[|\]$/g, '');
  if (isIP(bare) || !host.includes('.') || host.endsWith('.localhost') ||
      host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa') ||
      host.endsWith('.lan') || host.endsWith('.ts.net')) {
    throw new Error('Security policy: literal or local network hostname blocked');
  }
}

/** Pure policy for GET/HEAD redirects. No credential forwarding across origins. */
export function trustedPatreon(url: URL): boolean {
  return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    ['patreon.com', 'www.patreon.com'].includes(url.hostname);
}
export function redirectTarget(current: string, location: string, authenticated: boolean): URL {
  const from = new URL(current);
  const to = new URL(location, from);
  if (to.protocol !== 'https:' || to.username || to.password || to.port) {
    throw new Error('Security policy: unsafe redirect destination');
  }
  assertPublicHostname(to);
  if (authenticated && (!trustedPatreon(from) || !trustedPatreon(to) || from.origin !== to.origin)) {
    throw new Error('Security policy: cross-origin authenticated redirect blocked');
  }
  return to;
}
