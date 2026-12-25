/**
 * URL and HTML escaping policies for the local
 * archive browser.
 *
 * These policies do not authorize downloader
 * network requests or filesystem access.
 */

const LOCAL_ORIGIN = 'http://archive.invalid';

const MAX_URL_LENGTH = 4096;

const SAFE_IDENTIFIER =
  /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,255}$/;

function isValidURLInput(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_URL_LENGTH &&
    value === value.trim() &&
    // eslint-disable-next-line no-control-regex -- reject URL control characters
    !/[\u0000-\u0020\u007f\\]/.test(value)
  );
}

export function isSafeArchiveIdentifier(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value === value.trim() &&
    SAFE_IDENTIFIER.test(value) &&
    value !== '.' &&
    value !== '..'
  );
}

/**
 * Validate a local media endpoint and its
 * explicitly supported query parameters.
 */
export function isLocalMediaURL(
  value: unknown
): value is string {
  if (
    !isValidURLInput(value) ||
    !value.startsWith('/media/') ||
    value.includes('#') ||
    value.includes('%')
  ) {
    return false;
  }

  const match =
    /^\/media\/([^/?]+)(?:\?([^#]+))?$/.exec(value);

  if (
    !match ||
    !isSafeArchiveIdentifier(match[1])
  ) {
    return false;
  }

  if (match[2] === undefined) {
    return true;
  }

  const seen = new Set<string>();

  for (const parameter of match[2].split('&')) {
    const parts = parameter.split('=');

    if (parts.length !== 2) {
      return false;
    }

    const [name, parameterValue] = parts;

    if (seen.has(name)) {
      return false;
    }

    seen.add(name);

    if (name === 't') {
      if (parameterValue !== '1') {
        return false;
      }
    }
    else if (name === 'lapid') {
      if (!isSafeArchiveIdentifier(parameterValue)) {
        return false;
      }
    }
    else {
      return false;
    }
  }

  return true;
}

/**
 * Validate local post, product and collection
 * navigation paths.
 */
export function isLocalContentURL(
  value: unknown
): value is string {
  if (
    !isValidURLInput(value) ||
    value.includes('%') ||
    value.includes('?') ||
    value.includes('#')
  ) {
    return false;
  }

  const match =
    /^\/(?:posts|products|collections)\/([^/]+)$/
      .exec(value);

  return (
    match !== null &&
    isSafeArchiveIdentifier(match[1])
  );
}

/**
 * Allow ordinary HTTP(S) hyperlinks for explicit
 * user navigation, not automatic resource loading.
 */
function isLocalHyperlinkHost(
  hostname: string
): boolean {
  const host = hostname.toLowerCase()
    .replace(/\.+$/, '');

  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.startsWith('127.') ||
    host === '0.0.0.0' ||
    host.startsWith('[')
  );
}

export function isExternalHyperlink(
  value: unknown
): value is string {
  if (
    !isValidURLInput(value) ||
    !/^https?:\/\//i.test(value)
  ) {
    return false;
  }

  try {
    const url = new URL(value);

    return (
      (url.protocol === 'https:' ||
       url.protocol === 'http:') &&
      url.hostname.length > 0 &&
      !url.username &&
      !url.password &&
      url.origin !== LOCAL_ORIGIN &&
      !isLocalHyperlinkHost(url.hostname)
    );
  }
  catch {
    return false;
  }
}

export function isAllowedArchiveHyperlink(
  value: unknown
): value is string {
  return (
    isLocalMediaURL(value) ||
    isLocalContentURL(value) ||
    isExternalHyperlink(value)
  );
}

/**
 * Escape untrusted text before inserting it into
 * HTML consumed by third-party gallery libraries.
 *
 * Also suitable for quoted HTML attribute values.
 * URL attributes must be validated separately.
 */
export function escapeArchiveHTML(
  value: string
): string {
  return value.replace(
    /[&<>"']/g,
    character => {
      switch (character) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        case "'":
          return '&#39;';
        default:
          return character;
      }
    }
  );
}
