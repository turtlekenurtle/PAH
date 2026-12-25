import { type Request, type Response } from 'express';
import { type Logger } from '../../../utils/logging';
import { type DBInstance } from '../../db';
import { type Downloaded } from '../../../entities';

import {
  closeSync,
  readSync,
  createReadStream
} from 'node:fs';

import { pipeline } from 'node:stream/promises';
import { fileTypeFromBuffer } from 'file-type';

import {
  openArchiveFile,
  type OpenArchiveFile
} from '../../../utils/ArchiveFilePolicy.js';

import {
  getMediaResponsePolicy,
  parseMediaRange
} from '../../../utils/MediaResponsePolicy.js';

import Basehandler from './BaseHandler.js';

const MIME_INSPECTION_BYTES = 65536;

export default class MediaRequestHandler extends Basehandler {
  name = 'MediaRequestHandler';

  #db: DBInstance;
  #dataDir: string;

  constructor(
    db: DBInstance,
    dataDir: string,
    logger?: Logger | null
  ) {
    super(logger);
    this.#db = db;
    this.#dataDir = dataDir;
  }

  #tryOpen(relativePath: unknown): OpenArchiveFile | undefined {
    try {
      return openArchiveFile(this.#dataDir, relativePath);
    }
    catch {
      return undefined;
    }
  }

  async #detectMime(file: OpenArchiveFile): Promise<string | undefined> {
    const length = Math.min(
      file.stat.size,
      MIME_INSPECTION_BYTES
    );

    if (length <= 0) {
      return undefined;
    }

    const buffer = Buffer.alloc(length);

    let bytesRead = 0;

    while (bytesRead < length) {
      const count = readSync(
        file.fd,
        buffer,
        bytesRead,
        length - bytesRead,
        bytesRead
      );

      if (count === 0) {
        break;
      }

      bytesRead += count;
    }

    try {
      const detected = await fileTypeFromBuffer(
        buffer.subarray(0, bytesRead)
      );

      return detected?.mime;
    }
    catch {
      // Unknown or incomplete signatures must not
      // cause an unsafe inline response.
      return undefined;
    }
  }

  async handleMediaRequest(
    req: Request,
    res: Response,
    id: string
  ) {
    let file: OpenArchiveFile | undefined;

    try {
      const { t, lapid } = req.query;

      res.setHeader(
        'X-Content-Type-Options',
        'nosniff'
      );

      res.setHeader(
        'Cross-Origin-Resource-Policy',
        'same-origin'
      );

      res.setHeader(
        'Cache-Control',
        'private, no-store'
      );

      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; sandbox"
      );

      if (
        (t !== undefined && t !== '1') ||
        (lapid !== undefined &&
          (typeof lapid !== 'string' ||
           !lapid ||
           lapid.length > 256))
      ) {
        res.status(400).send('Invalid media request');
        return;
      }

      const wantsThumbnail = t === '1';

      let downloaded: Downloaded | null | undefined;

      if (typeof lapid === 'string') {
        const post = this.#db.getContent(lapid, 'post');

        const attachment = post?.linkedAttachments?.find(
          (att) => att.mediaId === id
        );

        downloaded = attachment?.downloadable?.downloaded;
      }
      else {
        downloaded = this.#db.getMediaByID(id);
      }

      if (!downloaded) {
        res.status(404).send('Media not found');
        return;
      }

      let isThumbnail = false;

      if (wantsThumbnail && downloaded.thumbnail?.path) {
        file = this.#tryOpen(downloaded.thumbnail.path);
        isThumbnail = file !== undefined;
      }

      if (!file) {
        file = this.#tryOpen(downloaded.path);
      }

      if (!file) {
        res.status(404).send('Media not found');
        return;
      }

      const size = file.stat.size;

      if (!Number.isSafeInteger(size) || size < 0) {
        res.status(404).send('Media not found');
        return;
      }

      const detectedMime = await this.#detectMime(file);

      const policy = getMediaResponsePolicy(detectedMime);

      if (
        (wantsThumbnail || isThumbnail) &&
        (
          policy.disposition !== 'inline' ||
          !policy.contentType.startsWith('image/')
        )
      ) {
        res.status(404).send('Media not found');
        return;
      }

      if (res.destroyed) {
        return;
      }

      // Without validators, an If-Range request cannot
      // safely be treated as a matching conditional range.
      const rangeHeader =
        req.method === 'HEAD' ||
        req.headers['if-range'] !== undefined
          ? undefined
          : req.headers.range;

      const result = parseMediaRange(
        rangeHeader,
        size
      );

      res.setHeader('Accept-Ranges', 'bytes');

      if (result.kind === 'invalid') {
        res.setHeader(
          'Content-Range',
          `bytes */${size}`
        );

        res.status(416).end();
        return;
      }

      if (policy.disposition === 'attachment') {
        res.attachment(file.filename);
      }
      else {
        res.setHeader(
          'Content-Disposition',
          'inline'
        );
      }

      // Express attachment() may infer MIME from the
      // extension. Always override with our policy.
      res.setHeader(
        'Content-Type',
        policy.contentType
      );

      let start = 0;
      let end = size - 1;

      if (result.kind === 'partial') {
        start = result.range.start;
        end = result.range.end;

        res.status(206);

        res.setHeader(
          'Content-Range',
          `bytes ${start}-${end}/${size}`
        );
      }
      else {
        res.status(200);
      }

      res.setHeader(
        'Content-Length',
        size === 0 ? 0 : end - start + 1
      );

      if (req.method === 'HEAD' || size === 0) {
        res.end();
        return;
      }

      const stream = createReadStream('', {
        fd: file.fd,
        autoClose: true,
        start,
        end
      });

      // Transfer descriptor ownership to the stream.
      file = undefined;

      await pipeline(stream, res);
    }
    catch {
      this.log(
        'warn',
        'Media request could not be completed'
      );

      if (res.destroyed) {
        return;
      }

      if (res.headersSent) {
        res.destroy();
      }
      else {
        res.removeHeader('Content-Length');
        res.removeHeader('Content-Range');
        res.removeHeader('Content-Disposition');
        res.removeHeader('Accept-Ranges');

        res.status(500)
          .type('text/plain')
          .send('Media request failed');
      }
    }
    finally {
      if (file !== undefined) {
        closeSync(file.fd);
      }
    }
  }
}
