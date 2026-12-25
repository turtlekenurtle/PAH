const HLS_ALLOWED_EXTENSIONS = 'm3u8,m4s,mp4,m4a,aac,mp3,ts,mpegts,vtt,webvtt';

/** Input-only options for the PAH HLS task. The protocol list also applies to
 * nested playlist and segment requests; local-file and concat are excluded. */
export const HLS_INPUT_OPTIONS = [
  '-f', 'hls',
  '-allowed_extensions', HLS_ALLOWED_EXTENSIONS,
  '-protocol_whitelist', 'http,https,tcp,tls'
] as const;

const YOUTUBE_INPUT_DEMUXERS: Readonly<Record<string, string>> = Object.freeze({
  '3gp': 'mov',
  'flv': 'flv',
  'm4a': 'mov',
  'mp4': 'mov',
  'webm': 'matroska'
});

export function youtubeInputOptions(extension: string | undefined): string[] {
  const normalized = extension?.replace(/^\./, '').toLowerCase();
  const demuxer = normalized ? YOUTUBE_INPUT_DEMUXERS[normalized] : undefined;
  if (!demuxer) {
    throw new Error('Unsupported YouTube stream container');
  }
  return ['-f', demuxer];
}

