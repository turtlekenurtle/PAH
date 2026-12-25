import {
  isExternalHyperlink
} from './ArchiveURLPolicy.js';

/**
 * Safe presentation metadata for an archived
 * external embed.
 *
 * Raw embed HTML is deliberately excluded.
 */
export interface ArchiveEmbedPresentation {
  provider: string;
  externalURL: string | null;
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

function normalizeProvider(
  value: unknown
): string {
  if (typeof value !== 'string') {
    return 'External provider';
  }

  switch (value.trim().toLowerCase()) {
    case 'youtube':
      return 'YouTube';

    case 'vimeo':
      return 'Vimeo';

    default:
      return 'External provider';
  }
}

function getApprovedProviderURL(
  provider: string,
  value: unknown
): string | null {
  if (!isExternalHyperlink(value)) {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }

    const host = url.hostname.toLowerCase();

    if (provider === 'YouTube') {
      const videoId =
        /^[A-Za-z0-9_-]{11}$/;

      let id: string | null = null;

      if (host === 'youtu.be') {
        id = url.pathname.slice(1);
      }
      else if (
        host === 'youtube.com' ||
        host === 'www.youtube.com' ||
        host === 'm.youtube.com'
      ) {
        if (
          url.pathname === '/watch' &&
          url.searchParams.getAll('v').length === 1
        ) {
          id = url.searchParams.get('v');
        }
        else {
          const match =
            /^\/(?:embed|shorts|live)\/([^/]+)$/
              .exec(url.pathname);

          id = match?.[1] || null;
        }
      }
      else if (
        host === 'www.youtube-nocookie.com' ||
        host === 'youtube-nocookie.com'
      ) {
        const match =
          /^\/embed\/([^/]+)$/.exec(url.pathname);

        id = match?.[1] || null;
      }

      if (id && videoId.test(id)) {
        return (
          'https://www.youtube.com/watch?v=' +
          id
        );
      }

      return null;
    }

    if (provider === 'Vimeo') {
      let match: RegExpExecArray | null = null;

      if (
        host === 'vimeo.com' ||
        host === 'www.vimeo.com'
      ) {
        match = /^\/([0-9]{1,20})$/
          .exec(url.pathname);
      }
      else if (host === 'player.vimeo.com') {
        match = /^\/video\/([0-9]{1,20})$/
          .exec(url.pathname);
      }

      if (match) {
        return `https://vimeo.com/${match[1]}`;
      }
    }

    return null;
  }
  catch {
    return null;
  }
}

/**
 * Describe an unavailable external embed without
 * parsing its HTML or initiating network requests.
 *
 * Downloaded media remains the responsibility of
 * the existing local media rendering pipeline.
 */
export function getArchiveEmbedPresentation(
  embed: unknown
): ArchiveEmbedPresentation | null {
  if (!isRecord(embed)) {
    return null;
  }

  const downloaded = embed.downloaded;

  if (
    isRecord(downloaded) &&
    typeof downloaded.path === 'string' &&
    downloaded.path.trim().length > 0
  ) {
    return null;
  }

  const provider = normalizeProvider(
    embed.provider
  );

  return {
    provider,
    externalURL: getApprovedProviderURL(
      provider,
      embed.url
    )
  };
}
