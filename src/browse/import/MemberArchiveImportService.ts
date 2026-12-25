import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, openSync, readSync, closeSync, unlinkSync, constants } from 'node:fs';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type DBInstance } from '../db/index.js';
import type { Campaign } from '../../entities/Campaign.js';
import type { Post } from '../../entities/Post.js';
import type { User } from '../../entities/User.js';

const MAX_FILE_BYTES = 128 * 1024 * 1024;
const INTENT_TTL_MS = 10 * 60 * 1000;
const EXTENSION_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf', '.epub': 'application/epub+zip', '.txt': 'text/plain',
  '.rtf': 'application/rtf', '.doc': 'application/msword', '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime'
};

export interface MemberImportMetadata {
  creator: string;
  creatorURL?: string;
  postURL: string;
  title: string;
  filename: string;
  publishedAt?: string;
}

interface Intent extends MemberImportMetadata {
  expiresAt: number;
}

function boundedText(value: unknown, max: number): value is string {
  // eslint-disable-next-line no-control-regex -- metadata controls are rejected to prevent header, path, and display injection
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !/[\x00-\x1f\x7f]/.test(value);
}

function patreonURL(value: unknown, optional = false): value is string | undefined {
  if (optional && value === undefined) return true;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['patreon.com', 'www.patreon.com'].includes(url.hostname) && !url.username && !url.password;
  }
  catch { return false; }
}

function validateMetadata(input: unknown): MemberImportMetadata {
  if (!input || typeof input !== 'object') throw new Error('Invalid import metadata');
  const value = input as Record<string, unknown>;
  if (!boundedText(value.creator, 160) || !boundedText(value.title, 240) || !patreonURL(value.postURL) || !patreonURL(value.creatorURL, true)) {
    throw new Error('Invalid import metadata');
  }
  if (value.publishedAt !== undefined && (!boundedText(value.publishedAt, 40) || !Number.isFinite(Date.parse(value.publishedAt)))) {
    throw new Error('Invalid import metadata');
  }
  if (!boundedText(value.filename, 240) || value.filename !== path.posix.basename(value.filename) || value.filename !== path.win32.basename(value.filename) || /[\\/]/.test(value.filename)) {
    throw new Error('Invalid import filename');
  }
  const extension = path.extname(value.filename).toLowerCase();
  if (!EXTENSION_TYPES[extension]) throw new Error('Unsupported import file type');
  return {
    creator: value.creator.trim(),
    creatorURL: value.creatorURL,
    postURL: String(value.postURL),
    title: value.title.trim(),
    filename: value.filename,
    publishedAt: value.publishedAt
  };
}

function safeSegment(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}

function openImportDirectory(root: string, segments: string[]) {
  const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  let directoryFd = openSync(root, flags);
  try {
    for (const segment of segments) {
      const nextPath = `/proc/self/fd/${directoryFd}/${segment}`;
      try { mkdirSync(nextPath, { mode: 0o700 }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
      const nextFd = openSync(nextPath, flags);
      closeSync(directoryFd);
      directoryFd = nextFd;
    }
    return directoryFd;
  }
  catch {
    closeSync(directoryFd);
    throw new Error('Invalid import destination');
  }
}

function validateSignature(file: string, extension: string) {
  const fd = openSync(file, 'r');
  const bytes = Buffer.alloc(16);
  try { readSync(fd, bytes, 0, bytes.length, 0); }
  finally { closeSync(fd); }
  const signatures: Record<string, (value: Buffer) => boolean> = {
    '.pdf': value => value.subarray(0, 5).toString() === '%PDF-',
    '.png': value => value.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
    '.jpg': value => value[0] === 0xff && value[1] === 0xd8,
    '.jpeg': value => value[0] === 0xff && value[1] === 0xd8,
    '.gif': value => ['GIF87a', 'GIF89a'].includes(value.subarray(0, 6).toString()),
    '.zip': value => value[0] === 0x50 && value[1] === 0x4b,
    '.epub': value => value[0] === 0x50 && value[1] === 0x4b,
    '.7z': value => value.subarray(0, 6).equals(Buffer.from([0x37,0x7a,0xbc,0xaf,0x27,0x1c])),
    '.rtf': value => value.subarray(0, 5).toString() === '{\\rtf',
    '.doc': value => value.subarray(0, 8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])),
    '.mp3': value => value.subarray(0, 3).toString() === 'ID3' || (value[0] === 0xff && (value[1] & 0xe0) === 0xe0),
    '.m4a': value => value.subarray(4, 8).toString() === 'ftyp',
    '.mp4': value => value.subarray(4, 8).toString() === 'ftyp',
    '.mov': value => value.subarray(4, 8).toString() === 'ftyp',
    '.txt': value => {
      if (value.includes(0)) return false;
      try { new TextDecoder('utf-8', { fatal: true }).decode(value); return true; }
      catch { return false; }
    }
  };
  const check = signatures[extension];
  if (check && !check(bytes)) throw new Error('File content does not match its extension');
}

export class MemberArchiveImportService {
  #db: DBInstance;
  #dataDir: string;
  #intents = new Map<string, Intent>();

  constructor(db: DBInstance, dataDir: string) {
    this.#db = db;
    this.#dataDir = path.resolve(dataDir);
    this.#db.exec(`CREATE TABLE IF NOT EXISTS pah_import_hashes (sha256 TEXT PRIMARY KEY, content_id TEXT NOT NULL, filename TEXT NOT NULL, imported_at INTEGER NOT NULL)`);
  }

  createIntent(input: unknown) {
    this.#prune();
    if (this.#intents.size >= 20) throw new Error('Import queue is full');
    const metadata = validateMetadata(input);
    const id = randomUUID();
    this.#intents.set(id, { ...metadata, expiresAt: Date.now() + INTENT_TTL_MS });
    return { id, expiresInSeconds: INTENT_TTL_MS / 1000, maxBytes: MAX_FILE_BYTES };
  }

  async importFile(id: string, request: Readable, contentLength: number | undefined) {
    const metadata = this.#intents.get(id);
    this.#intents.delete(id);
    if (!metadata || metadata.expiresAt <= Date.now()) throw new Error('Import request expired');
    if (!Number.isSafeInteger(contentLength) || (contentLength as number) < 1 || (contentLength as number) > MAX_FILE_BYTES) {
      throw new Error('Invalid import file size');
    }
    const extension = path.extname(metadata.filename).toLowerCase();
    const creatorKey = metadata.creatorURL || metadata.creator;
    const creatorId = `local-${safeSegment(creatorKey)}`;
    const campaignId = `local-campaign-${safeSegment(creatorKey)}`;
    const postId = `local-post-${safeSegment(metadata.postURL)}`;
    const mediaId = `sha256-${randomUUID()}`;
    const directoryFd = openImportDirectory(this.#dataDir, ['imports', safeSegment(creatorKey), safeSegment(metadata.postURL)]);
    const stagingName = `.${randomUUID()}.part`;
    const staging = `/proc/self/fd/${directoryFd}/${stagingName}`;
    let createdDestination: string | undefined;
    const hash = createHash('sha256');
    let total = 0;
    const counter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      if (total > MAX_FILE_BYTES) return callback(new Error('Import file is too large'));
      hash.update(chunk);
      callback(null, chunk);
    }});
    try {
      await pipeline(request, counter, createWriteStream(staging, { flags: 'wx', mode: 0o600 }));
      if (total !== contentLength) throw new Error('Import file size mismatch');
      validateSignature(staging, extension);
      const sha256 = hash.digest('hex');
      const duplicate = this.#db.get<{ content_id: string; filename: string }>('SELECT content_id, filename FROM pah_import_hashes WHERE sha256 = ?', [sha256]);
      if (duplicate) {
        unlinkSync(staging);
        return { duplicate: true, contentId: duplicate.content_id, filename: duplicate.filename };
      }
      const filename = `${sha256.slice(0, 16)}-${metadata.filename}`;
      const relativePath = path.posix.join('imports', safeSegment(creatorKey), safeSegment(metadata.postURL), filename);
      const destination = `/proc/self/fd/${directoryFd}/${filename}`;
      // Exclusive creation through a held no-follow directory descriptor prevents traversal and overwrite.
      await pipeline(createReadStream(staging), createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
      createdDestination = destination;
      unlinkSync(staging);
      const mimeType = EXTENSION_TYPES[extension];
      const creator: User = {
        type: 'user', id: creatorId, firstName: metadata.creator, lastName: '', fullName: metadata.creator,
        createdAt: null, image: { type: 'image', imageType: 'single', id: `${creatorId}-image`, filename: null, mimeType: null, imageURL: null, thumbnailURL: null },
        thumbnail: { type: 'image', imageType: 'single', id: `${creatorId}-thumb`, filename: null, mimeType: null, imageURL: null, thumbnailURL: null },
        url: metadata.creatorURL || metadata.postURL, vanity: null, raw: { imported: true }
      };
      const campaign: Campaign = {
        type: 'campaign', id: campaignId, name: metadata.creator, createdAt: null, publishedAt: null,
        avatarImage: { type: 'image', imageType: 'default', id: `${campaignId}-avatar`, filename: null, mimeType: null, createdAt: null, downloadURL: null, imageURLs: { default: null, defaultSmall: null, original: null, thumbnail: null, thumbnailLarge: null, thumbnailSmall: null }, thumbnailURL: null },
        coverPhoto: { type: 'image', imageType: 'campaignCoverPhoto', id: `${campaignId}-cover`, filename: null, mimeType: null, imageURLs: { large: null, medium: null, small: null, xlarge: null, xsmall: null } },
        summary: 'Locally imported member downloads', url: metadata.creatorURL || null, currency: null, rewards: [], creator, raw: { imported: true }
      };
      const post: Post = {
        type: 'post', id: postId, postType: 'text_only', isViewable: true, url: metadata.postURL,
        title: metadata.title, content: `Locally imported file: ${metadata.filename}`, contentText: `Locally imported file: ${metadata.filename}`,
        teaserText: null, publishedAt: metadata.publishedAt || null, editedAt: null, commentCount: 0,
        coverImage: null, thumbnail: null, tiers: [], embed: null, attachments: [{
          type: 'attachment', id: mediaId, filename: metadata.filename, mimeType,
          downloadURL: null, downloaded: { path: relativePath, mimeType }
        }], audio: null, audioPreview: null, images: [], videoPreview: null, video: null,
        campaign, raw: { imported: true, sha256 }
      };
      const existing = this.#db.getContent(postId, 'post');
      if (existing) post.attachments = [...existing.attachments, ...post.attachments];
      this.#db.saveContent(post);
      if (!this.#db.checkContentExists(post.id, 'post', campaign)) {
        unlinkSync(destination);
        throw new Error('Could not index imported file');
      }
      this.#db.run('INSERT INTO pah_import_hashes (sha256, content_id, filename, imported_at) VALUES (?, ?, ?, ?)', [sha256, postId, metadata.filename, Date.now()]);
      createdDestination = undefined;
      return { duplicate: false, contentId: postId, filename: metadata.filename };
    }
    catch (error) {
      try { unlinkSync(staging); } catch { /* staging file may already be linked or removed */ }
      if (createdDestination) {
        try { unlinkSync(createdDestination); } catch { /* destination may already be absent */ }
      }
      throw error;
    }
    finally {
      closeSync(directoryFd);
    }
  }

  #prune() {
    const now = Date.now();
    for (const [id, intent] of this.#intents) if (intent.expiresAt <= now) this.#intents.delete(id);
  }
}
