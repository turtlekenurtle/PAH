export interface ByteRange {
  start: number;
  end: number;
}

export type RangeResult =
  | { kind: 'full' }
  | { kind: 'partial'; range: ByteRange }
  | { kind: 'invalid' };

const INLINE_MEDIA_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/flac'
]);

export function isSafeInlineMediaType(
  mimeType: unknown
): boolean {
  return typeof mimeType === 'string' &&
    INLINE_MEDIA_TYPES.has(mimeType.toLowerCase());
}

export function getMediaResponsePolicy(
  detectedMimeType: unknown
) {
  const inline = isSafeInlineMediaType(
    detectedMimeType
  );

  return {
    contentType: inline
      ? String(detectedMimeType).toLowerCase()
      : 'application/octet-stream',
    disposition: inline
      ? 'inline'
      : 'attachment'
  } as const;
}

export function parseMediaRange(
  header: unknown,
  size: number
): RangeResult {
  if (!Number.isSafeInteger(size) || size < 0) {
    return { kind: 'invalid' };
  }

  if (header === undefined) {
    return { kind: 'full' };
  }

  if (
    typeof header !== 'string' ||
    header.length > 128 ||
    size === 0
  ) {
    return { kind: 'invalid' };
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(header);

  if (!match || (!match[1] && !match[2])) {
    return { kind: 'invalid' };
  }

  const [, first, last] = match;

  if (!first) {
    const suffix = Number(last);

    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return { kind: 'invalid' };
    }

    return {
      kind: 'partial',
      range: {
        start: Math.max(0, size - suffix),
        end: size - 1
      }
    };
  }

  const start = Number(first);
  const requestedEnd = last ? Number(last) : size - 1;

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start >= size ||
    requestedEnd < start
  ) {
    return { kind: 'invalid' };
  }

  return {
    kind: 'partial',
    range: {
      start,
      end: Math.min(requestedEnd, size - 1)
    }
  };
}
