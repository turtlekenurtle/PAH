/**
 * Security response headers for the local archive
 * browser.
 *
 * This policy applies to the compiled production
 * frontend, not the Vite development server.
 */

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "worker-src 'none'",
  "manifest-src 'self'"
].join('; ');

const PERMISSIONS_POLICY = [
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'hid=()',
  'display-capture=()',
  'accelerometer=()',
  'gyroscope=()',
  'magnetometer=()',
  'midi=()',
  'fullscreen=(self)'
].join(', ');

const SECURITY_HEADERS: Readonly<
  Record<string, string>
> = Object.freeze({
  'Content-Security-Policy':
    CONTENT_SECURITY_POLICY,

  'X-Content-Type-Options':
    'nosniff',

  'X-Frame-Options':
    'DENY',

  'Referrer-Policy':
    'no-referrer',

  'Permissions-Policy':
    PERMISSIONS_POLICY,

  'Cross-Origin-Resource-Policy':
    'same-origin',

  'Cross-Origin-Opener-Policy':
    'same-origin',

  'Cache-Control':
    'private, no-store',

  'X-DNS-Prefetch-Control':
    'off'
});

/**
 * Return an independent header inventory.
 * Callers cannot modify the shared policy.
 *
 * Specialized handlers may replace the global CSP
 * with a more restrictive policy.
 */
export function getBrowserSecurityHeaders():
  Record<string, string> {
  return { ...SECURITY_HEADERS };
}
