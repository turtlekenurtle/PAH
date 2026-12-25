import {
  constants,
  openSync,
  fstatSync,
  readSync,
  closeSync,
  readFileSync,
  lstatSync,
  realpathSync
} from 'node:fs';

import path from 'node:path';

const MAX_COOKIE_SIZE = 16384;

type CredentialSource = 'private' | 'systemd';

function rejectCredential(): never {
  throw new Error(
    'Security policy: invalid credential source or permissions'
  );
}

/**
 * Validate the protected systemd credential mount.
 *
 * Do not trust CREDENTIALS_DIRECTORY alone.
 */
function validateSystemdDirectory(directory: string): void {
  if (
    !/^\/run\/credentials\/[A-Za-z0-9_.@:-]+\.service$/
      .test(directory) ||
    path.normalize(directory) !== directory ||
    realpathSync(directory) !== directory
  ) {
    rejectCredential();
  }

  const stat = lstatSync(directory);

  if (
    !stat.isDirectory() ||
    stat.uid !== 0 ||
    stat.gid !== 0 ||
    (stat.mode & 0o777) !== 0o550
  ) {
    rejectCredential();
  }

  const mounts = readFileSync(
    '/proc/self/mountinfo',
    'utf8'
  ).trim().split('\n');

  const matching = mounts.filter(line => {
    const fields = line.split(' ');
    return fields[4] === directory;
  });

  if (matching.length !== 1) {
    rejectCredential();
  }

  const fields = matching[0].split(' ');
  const separator = fields.indexOf('-');

  if (separator < 0) {
    rejectCredential();
  }

  const options = new Set(fields[5].split(','));

  if (
    fields[separator + 1] !== 'tmpfs' ||
    !options.has('ro') ||
    !options.has('nosuid') ||
    !options.has('nodev') ||
    !options.has('noexec')
  ) {
    rejectCredential();
  }
}

/**
 * Read a bounded credential without exposing its
 * contents through command arguments or logs.
 */
function readCookie(
  file: string,
  source: CredentialSource
): string {
  if (
    process.platform !== 'linux' ||
    !process.getuid
  ) {
    throw new Error(
      'Security policy: credential files require Linux'
    );
  }

  const fd = openSync(
    file,
    constants.O_RDONLY |
    constants.O_NOFOLLOW |
    constants.O_NONBLOCK
  );

  const buffer = Buffer.alloc(MAX_COOKIE_SIZE + 1);

  try {
    const stat = fstatSync(fd);

    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > MAX_COOKIE_SIZE
    ) {
      rejectCredential();
    }

    if (source === 'private') {
      if (
        stat.uid !== process.getuid() ||
        (stat.mode & 0o077) !== 0
      ) {
        rejectCredential();
      }
    }
    else {
      if (
        stat.uid !== 0 ||
        stat.gid !== 0 ||
        (stat.mode & 0o777) !== 0o440
      ) {
        rejectCredential();
      }
    }

    let length = 0;

    while (length < buffer.length) {
      const count = readSync(
        fd,
        buffer,
        length,
        buffer.length - length,
        null
      );

      if (!count) {
        break;
      }

      length += count;
    }

    if (length > MAX_COOKIE_SIZE) {
      rejectCredential();
    }

    const cookie = buffer
      .subarray(0, length)
      .toString('utf8')
      .replace(/\r?\n$/, '');

    if (
      !cookie ||
      cookie.length > MAX_COOKIE_SIZE ||
      // eslint-disable-next-line no-control-regex -- cookies must not contain control bytes
      /[\x00-\x1f\x7f]/.test(cookie)
    ) {
      rejectCredential();
    }

    return cookie;
  }
  finally {
    buffer.fill(0);
    closeSync(fd);
  }
}

/**
 * Ordinary credential files retain the original
 * service-user ownership and privacy requirements.
 */
export function readPrivateCookie(file: string): string {
  return readCookie(file, 'private');
}

/**
 * Systemd credentials must be supplied through
 * the protected credential mount observed in
 * the validated Ubuntu deployment environment.
 */
export function readSystemdCookie(directory: string): string {
  validateSystemdDirectory(directory);

  return readCookie(
    path.join(directory, 'patreon-cookie'),
    'systemd'
  );
}

/**
 * Reject ambiguous credential sources.
 */
export function readConfiguredCookie(): string | undefined {
  const directory = process.env.CREDENTIALS_DIRECTORY;
  const file = process.env.PAH_COOKIE_FILE;

  if (directory && file) {
    throw new Error(
      'Security policy: ambiguous credential sources'
    );
  }

  if (directory) {
    return readSystemdCookie(directory);
  }

  return file
    ? readPrivateCookie(file)
    : undefined;
}
