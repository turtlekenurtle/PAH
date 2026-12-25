import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream, closeSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { imageSize } from 'image-size';
import type { DBInstance } from '../db/index.js';
import type { Campaign } from '../../entities/Campaign.js';
import type { Post } from '../../entities/Post.js';
import type { User } from '../../entities/User.js';

const MAX_IMAGE_BYTES = 128 * 1024 * 1024;
const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
};

export interface BrowserGalleryImageInput {
  index: number;
  filename: string;
  stream: Readable;
  contentLength: number;
}

export interface BrowserGalleryPostMetadata {
  creator: string;
  creatorURL?: string;
  postURL: string;
  title: string;
  publishedAt?: string;
}

function safeSegment(value: string) { return createHash('sha256').update(value).digest('hex').slice(0, 24); }
function validText(value: unknown, max: number): value is string {
  // eslint-disable-next-line no-control-regex -- metadata controls are rejected to prevent path and display injection
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !/[\x00-\x1f\x7f]/.test(value);
}
function validateURL(value: unknown, optional = false): value is string | undefined {
  if (optional && value === undefined) return true;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['patreon.com', 'www.patreon.com'].includes(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}
function validateMetadata(value: BrowserGalleryPostMetadata) {
  if (!validText(value.creator, 160) || !validText(value.title, 240) || !validateURL(value.postURL) || !validateURL(value.creatorURL, true)) throw new Error('Invalid browser archive metadata');
  if (value.publishedAt !== undefined && (!validText(value.publishedAt, 40) || !Number.isFinite(Date.parse(value.publishedAt)))) throw new Error('Invalid browser archive metadata');
}
function openSafeDirectory(root: string) {
  const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const rootFd = openSync(root, flags);
  try {
    const base = `/proc/self/fd/${rootFd}/browser-gallery`;
    try { mkdirSync(base, { mode: 0o700 }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    const fd = openSync(base, flags);
    closeSync(rootFd);
    return fd;
  } catch { closeSync(rootFd); throw new Error('Invalid browser archive destination'); }
}
function validateImage(file: string, extension: string) {
  const bytes = readFileSync(file);
  if (!bytes.length) throw new Error('Empty browser image');
  let dimensions: ReturnType<typeof imageSize>;
  try { dimensions = imageSize(bytes); } catch { throw new Error('Browser image content does not match its filename'); }
  const format = dimensions.type;
  const supported = new Set(['png', 'jpg', 'gif', 'webp']);
  if (!format || !supported.has(format) || MIME_BY_EXTENSION[extension] !== `image/${format === 'jpg' ? 'jpeg' : format}` || !dimensions.width || !dimensions.height) {
    throw new Error('Browser image content does not match its filename');
  }
  return { width: dimensions.width, height: dimensions.height };
}

/**
 * Local handoff for files Chromium has already completed through its normal download UI.
 * This service never receives browser credentials, media URLs, or a browser handle.
 */
export class BrowserGalleryHandoffService {
  #db: DBInstance;
  #dataDir: string;

  constructor(db: DBInstance, dataDir: string) {
    this.#db = db;
    this.#dataDir = path.resolve(dataDir);
    this.#db.exec('CREATE TABLE IF NOT EXISTS pah_browser_gallery_blobs (sha256 TEXT PRIMARY KEY, filename TEXT NOT NULL, mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL)');
  }

  async importGallery(metadata: BrowserGalleryPostMetadata, images: BrowserGalleryImageInput[]) {
    validateMetadata(metadata);
    if (!Array.isArray(images) || images.length < 1 || images.length > 100) throw new Error('Invalid browser gallery batch');
    const sorted = [...images].sort((a, b) => a.index - b.index);
    if (sorted.some((image, i) => !Number.isSafeInteger(image.index) || image.index < 0 || (i > 0 && image.index === sorted[i - 1].index))) throw new Error('Invalid browser gallery order');
    const creatorKey = metadata.creatorURL || metadata.creator;
    const creatorId = `local-${safeSegment(creatorKey)}`;
    const campaignId = `local-campaign-${safeSegment(creatorKey)}`;
    const postId = `local-post-${safeSegment(metadata.postURL)}`;
    const directoryFd = openSafeDirectory(this.#dataDir);
    const items: Array<{ index: number; filename: string; mimeType: string; relativePath: string; sha256: string; width: number; height: number; duplicate: boolean }> = [];
    const created: string[] = [];
    const pendingByHash = new Map<string, string>();
    let archiveSaved = false;
    try {
      for (const image of sorted) {
        const extension = path.extname(image.filename).toLowerCase();
        if (!validText(image.filename, 240) || path.posix.basename(image.filename) !== image.filename || path.win32.basename(image.filename) !== image.filename || /[\\/]/.test(image.filename) || !MIME_BY_EXTENSION[extension]) throw new Error('Invalid browser image filename');
        if (!Number.isSafeInteger(image.contentLength) || image.contentLength < 1 || image.contentLength > MAX_IMAGE_BYTES) throw new Error('Invalid browser image size');
        const stageName = `.${randomUUID()}.part`;
        const stage = `/proc/self/fd/${directoryFd}/${stageName}`;
        const hash = createHash('sha256');
        let total = 0;
        const limiter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
          total += chunk.length;
          if (total > MAX_IMAGE_BYTES) return callback(new Error('Browser image exceeds size limit'));
          hash.update(chunk); callback(null, chunk);
        }});
        try {
          await pipeline(image.stream, limiter, createWriteStream(stage, { flags: 'wx', mode: 0o600 }));
          if (total !== image.contentLength) throw new Error('Browser image size mismatch');
          const dimensions = validateImage(stage, extension);
          const sha256 = hash.digest('hex');
          const known = this.#db.get<{ filename: string; mime_type: string; byte_size: number }>('SELECT filename, mime_type, byte_size FROM pah_browser_gallery_blobs WHERE sha256 = ?', [sha256]);
          let filename: string;
          const pending = pendingByHash.get(sha256);
          const duplicate = Boolean(known || pending);
          if (known) {
            if (known.mime_type !== MIME_BY_EXTENSION[extension] || known.byte_size !== total) throw new Error('Stored browser image metadata mismatch');
            filename = known.filename;
            unlinkSync(stage);
          } else if (pending) {
            filename = pending;
            unlinkSync(stage);
          } else {
            filename = `${sha256}.${extension.slice(1)}`;
            const destination = `/proc/self/fd/${directoryFd}/${filename}`;
            await pipeline(createReadStream(stage), createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
            created.push(destination);
            unlinkSync(stage);
            pendingByHash.set(sha256, filename);
          }
          items.push({ index: image.index, filename: image.filename, mimeType: MIME_BY_EXTENSION[extension], relativePath: path.posix.join('browser-gallery', filename), sha256, ...dimensions, duplicate });
        } catch (error) { try { unlinkSync(stage); } catch { /* staging file may already be removed */ } throw error; }
      }

      const creator: User = { type: 'user', id: creatorId, firstName: metadata.creator, lastName: '', fullName: metadata.creator, createdAt: null,
        image: { type: 'image', imageType: 'single', id: `${creatorId}-image`, filename: null, mimeType: null, imageURL: null, thumbnailURL: null },
        thumbnail: { type: 'image', imageType: 'single', id: `${creatorId}-thumb`, filename: null, mimeType: null, imageURL: null, thumbnailURL: null },
        url: metadata.creatorURL || metadata.postURL, vanity: null, raw: { browserImported: true } };
      const campaign: Campaign = { type: 'campaign', id: campaignId, name: metadata.creator, createdAt: null, publishedAt: null,
        avatarImage: { type: 'image', imageType: 'default', id: `${campaignId}-avatar`, filename: null, mimeType: null, createdAt: null, downloadURL: null, imageURLs: { default: null, defaultSmall: null, original: null, thumbnail: null, thumbnailLarge: null, thumbnailSmall: null }, thumbnailURL: null },
        coverPhoto: { type: 'image', imageType: 'campaignCoverPhoto', id: `${campaignId}-cover`, filename: null, mimeType: null, imageURLs: { large: null, medium: null, small: null, xlarge: null, xsmall: null } },
        summary: 'User-selected browser downloads', url: metadata.creatorURL || null, currency: null, rewards: [], creator, raw: { browserImported: true } };
      const existing = this.#db.getContent(postId, 'post') as Post | null;
      const gallery: Post['images'] = items.map(item => ({ type: 'image', imageType: 'default', id: `browser-${item.sha256.slice(0, 24)}-${item.index}`, index: item.index,
        filename: item.filename, mimeType: item.mimeType, createdAt: null, downloadURL: null,
        imageURLs: { default: null, defaultSmall: null, original: null, thumbnail: null, thumbnailLarge: null, thumbnailSmall: null }, thumbnailURL: null,
        downloaded: { path: item.relativePath, mimeType: item.mimeType, thumbnail: { width: item.width, height: item.height } } }));
      const post: Post = existing ? { ...existing, images: [...existing.images.filter(item => !item.id.startsWith('browser-')), ...gallery], campaign } : {
        type: 'post', id: postId, postType: 'image_file', isViewable: true, url: metadata.postURL, title: metadata.title,
        content: 'Images saved through the user-selected browser download interface', contentText: metadata.title, teaserText: null,
        publishedAt: metadata.publishedAt || null, editedAt: null, commentCount: 0, coverImage: null, thumbnail: null, tiers: [], embed: null,
        attachments: [], audio: null, audioPreview: null, images: gallery, videoPreview: null, video: null, campaign, raw: { browserImported: true, source: 'normal-browser-download' }
      };
      post.images.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      this.#db.saveContent(post);
      if (!this.#db.checkContentExists(post.id, 'post', campaign)) throw new Error('Could not index browser gallery');
      archiveSaved = true;
      const activeMediaIds = new Set(post.images.map(image => image.id));
      for (const oldImage of existing?.images.filter(image => image.id.startsWith('browser-') && !activeMediaIds.has(image.id)) || []) {
        this.#db.run('DELETE FROM content_media WHERE content_id = ? AND media_id = ?', [postId, oldImage.id]);
        this.#db.run('DELETE FROM media WHERE media_id = ?', [oldImage.id]);
      }
      for (const item of items) {
        if (!item.duplicate) this.#db.run('INSERT INTO pah_browser_gallery_blobs (sha256, filename, mime_type, byte_size) VALUES (?, ?, ?, ?)', [item.sha256, path.basename(item.relativePath), item.mimeType, sorted.find(image => image.index === item.index)!.contentLength]);
      }
      return { contentId: postId, images: items.map(({ index, filename, sha256, width, height, duplicate }) => ({ index, filename, sha256, width, height, duplicate })) };
    } catch (error) {
      if (!archiveSaved) for (const file of created) { try { unlinkSync(file); } catch { /* cleanup is best effort */ } }
      throw error;
    } finally { closeSync(directoryFd); }
  }
}
