/**
 * Input validation and literal full-text search
 * construction for the local archive browser.
 *
 * User input is not interpreted as raw FTS5 syntax.
 * Generated expressions must still be passed to
 * SQLite using bound parameters.
 */

export const MAX_ARCHIVE_SEARCH_LENGTH = 512;

export const MAX_ARCHIVE_SEARCH_TERMS = 64;

export class ArchiveSearchPolicyError extends Error {
  constructor() {
    super('Invalid search parameters');
    this.name = 'ArchiveSearchPolicyError';
  }
}

function reject(): never {
  throw new ArchiveSearchPolicyError();
}

/**
 * Validate a single search value.
 *
 * Missing and whitespace-only searches are
 * treated as unfiltered requests.
 */
export function normalizeArchiveSearch(
  value: unknown
): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (
    typeof value !== 'string' ||
    value.length > MAX_ARCHIVE_SEARCH_LENGTH ||
    // eslint-disable-next-line no-control-regex -- reject control characters in search input
    /[\u0000-\u001f\u007f-\u009f]/.test(value)
  ) {
    return reject();
  }

  const normalized = value.trim();

  if (!normalized) {
    return undefined;
  }

  if (
    normalized.split(/\s+/u).length >
    MAX_ARCHIVE_SEARCH_TERMS
  ) {
    return reject();
  }

  return normalized;
}

/**
 * Extract exactly one HTTP search parameter.
 *
 * URLSearchParams detects duplicate names after
 * percent decoding.
 */
export function readArchiveSearch(
  params: URLSearchParams
): string | undefined {
  const values = params.getAll('search');

  if (values.length > 1) {
    return reject();
  }

  return normalizeArchiveSearch(values[0]);
}

/**
 * Construct an FTS5 expression consisting only
 * of quoted literal terms joined by AND.
 *
 * Embedded quotation marks are doubled using
 * SQLite FTS5 string escaping.
 */
export function buildArchiveSearchExpression(
  value: unknown
): string | undefined {
  const normalized = normalizeArchiveSearch(value);

  if (normalized === undefined) {
    return undefined;
  }

  return normalized
    .split(/\s+/u)
    .map(term => '"' + term.replace(/"/g, '""') + '"')
    .join(' AND ');
}
