import {
  constants,
  openSync,
  closeSync,
  fstatSync,
  type Stats
} from 'node:fs';

import path from 'node:path';

export interface OpenArchiveFile {
  fd: number;
  stat: Stats;
  filename: string;
}

function reject(): never {
  throw new Error('Security policy: invalid archive file');
}

/**
 * Open an archive-relative regular file without following
 * symbolic links in archive path components.
 *
 * Linux only. The configured archive root and its parent
 * directories must be trusted.
 *
 * The caller owns the returned file descriptor and must
 * close it or transfer ownership to a read stream.
 */
export function openArchiveFile(
  archiveRoot: string,
  relativePath: unknown
): OpenArchiveFile {

  if (process.platform !== 'linux') {
    return reject();
  }

  if (
    typeof relativePath !== 'string' ||
    !relativePath ||
    relativePath.length > 4096 ||
    path.posix.isAbsolute(relativePath) ||
    path.win32.isAbsolute(relativePath) ||
    /^[a-zA-Z]:/.test(relativePath) ||
    // eslint-disable-next-line no-control-regex -- reject filesystem control bytes
    /[\x00-\x1f\x7f\\]/.test(relativePath)
  ) {
    return reject();
  }

  const components = relativePath.split('/');

  if (components.some(component =>
    !component ||
    component === '.' ||
    component === '..' ||
    component.toLowerCase() === '.patreon-dl'
  )) {
    return reject();
  }

  const directoryFlags =
    constants.O_RDONLY |
    constants.O_DIRECTORY |
    constants.O_NOFOLLOW |
    constants.O_NONBLOCK;

  const fileFlags =
    constants.O_RDONLY |
    constants.O_NOFOLLOW |
    constants.O_NONBLOCK;

  let directoryFd: number | undefined;
  let fileFd: number | undefined;

  try {
    directoryFd = openSync(
      archiveRoot,
      directoryFlags
    );

    for (const component of components.slice(0, -1)) {
      const nextFd = openSync(
        `/proc/self/fd/${directoryFd}/${component}`,
        directoryFlags
      );

      const previousFd = directoryFd;
      directoryFd = nextFd;
      closeSync(previousFd);
    }

    const filename = components[components.length - 1];

    fileFd = openSync(
      `/proc/self/fd/${directoryFd}/${filename}`,
      fileFlags
    );

    const stat = fstatSync(fileFd);

    if (!stat.isFile() || stat.nlink !== 1) {
      return reject();
    }

    const result = {
      fd: fileFd,
      stat,
      filename
    };

    fileFd = undefined;

    return result;
  }
  catch {
    return reject();
  }
  finally {
    if (fileFd !== undefined) {
      closeSync(fileFd);
    }

    if (directoryFd !== undefined) {
      closeSync(directoryFd);
    }
  }
}
