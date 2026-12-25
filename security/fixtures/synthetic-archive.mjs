import assert from 'node:assert/strict';

import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  statSync
} from 'node:fs';

import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

import DB from '../../dist/browse/db/index.js';

export const IDS = Object.freeze({
  creator: '9000',
  campaign: '9001',
  reward: '9002',
  richPost: '9101',
  galleryPost: '9102',
  videoPost: '9103',
  audioPost: '9104',
  embedPost: '9105',
  product: '9201',
  inlineImage: '9301',
  galleryImage: '9302',
  video: '9303',
  audio: '9304',
  attachment: '9305',
  pdf: '9306',
  productImage: '9307'
});

export const MARKERS = Object.freeze({
  richText: 'Synthetic rich text archive',
  search: 'syntheticsearchcanary',
  galleryTitle: 'Synthetic <strong>literal</strong> & title',
  productText: 'Synthetic product description',
  campaignText: 'Synthetic campaign summary',
  rewardText: 'Synthetic reward description',
  remoteImage: 'https://example.invalid/image.png',
  externalLink: 'https://example.invalid/reference',
  youtubeURL:
    'https://www.youtube.com/watch?v=AbCdEf12345'
});

const DATE = '2026-01-01T12:00:00.000Z';

function ffmpeg(args) {
  execFileSync(
    '/usr/bin/ffmpeg',
    [
      '-hide_banner',
      '-loglevel', 'error',
      '-nostdin',
      '-y',
      ...args
    ],
    {
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe']
    }
  );
}

function generatePDF() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R ' +
      '/MediaBox [0 0 200 200] ' +
      '/Resources << /Font << /F1 4 0 R >> >> ' +
      '/Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 ' +
      '/BaseFont /Helvetica >>'
  ];

  const stream =
    'BT /F1 12 Tf 20 100 Td ' +
    '(Synthetic archive PDF) Tj ET\n';

  objects.push(
    `<< /Length ${Buffer.byteLength(stream)} >>\n` +
    `stream\n${stream}endstream`
  );

  let pdf = '%PDF-1.4\n';
  const offsets = [0];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf));

    pdf +=
      `${i + 1} 0 obj\n` +
      `${objects[i]}\nendobj\n`;
  }

  const xref = Buffer.byteLength(pdf);

  pdf += `xref\n0 ${offsets.length}\n`;
  pdf += '0000000000 65535 f \n';

  for (const offset of offsets.slice(1)) {
    pdf +=
      String(offset).padStart(10, '0') +
      ' 00000 n \n';
  }

  pdf +=
    `trailer\n<< /Size ${offsets.length} ` +
    '/Root 1 0 R >>\n' +
    `startxref\n${xref}\n%%EOF\n`;

  return Buffer.from(pdf, 'ascii');
}

function generateMedia(root) {
  const media = path.join(root, 'media');

  mkdirSync(media, { mode: 0o700 });

  ffmpeg([
    '-f', 'lavfi',
    '-i', 'color=c=blue:s=64x64:d=1',
    '-frames:v', '1',
    '-threads', '1',
    path.join(media, 'image.png')
  ]);

  ffmpeg([
    '-f', 'lavfi',
    '-i', 'color=c=blue:s=32x32:d=1',
    '-frames:v', '1',
    '-threads', '1',
    path.join(media, 'thumbnail.png')
  ]);

  ffmpeg([
    '-f', 'lavfi',
    '-i', 'testsrc2=size=160x120:rate=15',
    '-t', '3',
    '-an',
    '-c:v', 'libvpx',
    '-pix_fmt', 'yuv420p',
    '-threads', '1',
    '-b:v', '150k',
    path.join(media, 'video.webm')
  ]);

  ffmpeg([
    '-f', 'lavfi',
    '-i', 'sine=frequency=440:sample_rate=44100',
    '-t', '3',
    '-c:a', 'pcm_s16le',
    path.join(media, 'audio.wav')
  ]);

  writeFileSync(
    path.join(media, 'attachment.txt'),
    'Synthetic archive attachment\n',
    { mode: 0o600 }
  );

  writeFileSync(
    path.join(media, 'document.pdf'),
    generatePDF(),
    { mode: 0o600 }
  );

  for (const filename of [
    'image.png',
    'thumbnail.png',
    'video.webm',
    'audio.wav',
    'attachment.txt',
    'document.pdf'
  ]) {
    const info = statSync(
      path.join(media, filename)
    );

    assert.ok(info.isFile());
    assert.ok(info.size > 0);
  }
}

function downloaded(
  filename,
  mimeType,
  thumbnail = false
) {
  return {
    path: `media/${filename}`,
    mimeType,
    ...(thumbnail ? {
      thumbnail: {
        path: 'media/thumbnail.png',
        mimeType: 'image/png',
        width: 32,
        height: 32
      }
    } : {})
  };
}

function image(id) {
  return {
    type: 'image',
    imageType: 'default',
    id,
    filename: 'image.png',
    mimeType: 'image/png',
    createdAt: DATE,
    downloadURL: null,
    imageURLs: {
      default: null,
      defaultSmall: null,
      original: null,
      thumbnail: null,
      thumbnailLarge: null,
      thumbnailSmall: null
    },
    thumbnailURL: null,
    downloaded: downloaded(
      'image.png',
      'image/png',
      true
    )
  };
}

function singleImage(id) {
  return {
    type: 'image',
    imageType: 'single',
    id,
    filename: 'image.png',
    mimeType: 'image/png',
    imageURL: null,
    thumbnailURL: null,
    downloaded: downloaded(
      'image.png',
      'image/png'
    )
  };
}

function createEntities() {
  const creator = {
    type: 'user',
    id: IDS.creator,
    firstName: 'Synthetic',
    lastName: 'Creator',
    fullName: 'Synthetic Creator',
    createdAt: DATE,
    image: singleImage(
      `user:${IDS.creator}:image`
    ),
    thumbnail: singleImage(
      `user:${IDS.creator}:thumbnail`
    ),
    url: 'https://example.invalid/creator',
    vanity: 'synthetic-creator',
    raw: {}
  };

  const reward = {
    type: 'reward',
    id: IDS.reward,
    title: 'Synthetic reward',
    description:
      `<p>${MARKERS.rewardText}</p>` +
      '<script>syntheticMarker()</script>' +
      `<img src="${MARKERS.remoteImage}">`,
    amount: '$1',
    createdAt: DATE,
    publishedAt: DATE,
    editedAt: null,
    image: image(
      `reward:${IDS.reward}:image`
    ),
    url: null
  };

  const campaign = {
    type: 'campaign',
    id: IDS.campaign,
    name: 'Synthetic Archive Campaign',
    createdAt: DATE,
    publishedAt: DATE,
    avatarImage: image(
      `campaign:${IDS.campaign}:avatar`
    ),
    coverPhoto: {
      ...image(`campaign:${IDS.campaign}:cover`),
      imageType: 'campaignCoverPhoto',
      imageURLs: {
        large: null,
        medium: null,
        small: null,
        xlarge: null,
        xsmall: null
      }
    },
    summary:
      `<p>${MARKERS.campaignText}</p>` +
      '<iframe src="https://example.invalid/"></iframe>',
    url: 'https://example.invalid/campaign',
    currency: 'USD',
    rewards: [reward],
    creator,
    raw: {
      attributes: {
        creation_name: 'Synthetic archive fixtures'
      }
    }
  };

  function post(id, title, overrides = {}) {
    return {
      type: 'post',
      id,
      postType: 'text_only',
      isViewable: true,
      url: `https://www.patreon.com/posts/${id}`,
      title,
      content: '<p>Synthetic post</p>',
      contentText: 'Synthetic post',
      teaserText: null,
      publishedAt: DATE,
      editedAt: null,
      commentCount: 0,
      coverImage: null,
      thumbnail: null,
      tiers: [],
      collections: [],
      tags: [],
      embed: null,
      attachments: [],
      linkedAttachments: [],
      audio: null,
      audioPreview: null,
      images: [],
      videoPreview: null,
      video: null,
      campaign,
      raw: {},
      ...overrides
    };
  }

  const attachment = {
    type: 'attachment',
    id: IDS.attachment,
    filename: 'attachment.txt',
    mimeType: 'text/plain',
    downloadURL: null,
    downloaded: downloaded(
      'attachment.txt',
      'text/plain'
    )
  };

  const richPost = post(
    IDS.richPost,
    'Synthetic rich text post',
    {
      postType: 'image_file',
      content:
        `<p>${MARKERS.richText}</p>` +
        `<p>${MARKERS.search}</p>` +
        '<strong>Preserved formatting</strong>' +
        `<img data-media-id="${IDS.inlineImage}" ` +
        `src="${MARKERS.remoteImage}">` +
        `<img src="${MARKERS.remoteImage}">` +
        '<script>syntheticMarker()</script>' +
        '<iframe src="https://example.invalid/"></iframe>' +
        '<div class="lightgallery-item" ' +
        'data-sub-html="synthetic">Untrusted markup</div>' +
        `<a href="${MARKERS.externalLink}">` +
        'External reference</a>' +
        `<a href="https://www.patreon.com/file?` +
        `h=${IDS.richPost}&m=${IDS.attachment}">` +
        'Local attachment</a>' +
        `<a href="https://www.patreon.com/posts/` +
        `${IDS.galleryPost}">Local post</a>`,
      contentText:
        `${MARKERS.richText} ${MARKERS.search}`,
      images: [image(IDS.inlineImage)],
      attachments: [attachment]
    }
  );

  const galleryPost = post(
    IDS.galleryPost,
    MARKERS.galleryTitle,
    {
      postType: 'image_file',
      images: [image(IDS.galleryImage)]
    }
  );

  const videoPost = post(
    IDS.videoPost,
    'Synthetic downloaded video',
    {
      postType: 'video_external_file',
      video: {
        type: 'video',
        id: IDS.video,
        filename: 'video.webm',
        mimeType: 'video/webm',
        createdAt: DATE,
        size: {
          width: 160,
          height: 120
        },
        duration: 3,
        downloadURL: null,
        displayURL: null,
        thumbnailURL: null,
        downloaded: downloaded(
          'video.webm',
          'video/webm',
          true
        )
      }
    }
  );

  const audioPost = post(
    IDS.audioPost,
    'Synthetic downloaded audio',
    {
      postType: 'audio_file',
      audio: {
        type: 'audio',
        id: IDS.audio,
        filename: 'audio.wav',
        mimeType: 'audio/wav',
        createdAt: DATE,
        url: null,
        thumbnailURL: null,
        downloaded: downloaded(
          'audio.wav',
          'audio/wav',
          true
        )
      }
    }
  );

  const embedPost = post(
    IDS.embedPost,
    'Synthetic external embed',
    {
      postType: 'video_embed',
      embed: {
        type: 'videoEmbed',
        id: `${IDS.embedPost}-embed`,
        postId: IDS.embedPost,
        postURL: null,
        description: 'Synthetic external video',
        html:
          '<iframe src="https://example.invalid/"></iframe>' +
          '<script>syntheticMarker()</script>',
        provider: 'YouTube',
        providerURL: 'https://www.youtube.com/',
        subject: 'Synthetic video',
        url: MARKERS.youtubeURL,
        thumbnailURL: MARKERS.remoteImage
      }
    }
  );

  const product = {
    type: 'product',
    id: IDS.product,
    productType: 'digital_commerce',
    isAccessible: true,
    name: 'Synthetic archive product',
    description: MARKERS.productText,
    descriptionText: MARKERS.productText,
    price: '$1',
    publishedAt: DATE,
    url: `https://example.invalid/shop/${IDS.product}`,
    previewMedia: [],
    contentMedia: [
      image(IDS.productImage),
      {
        type: 'file',
        id: IDS.pdf,
        filename: 'document.pdf',
        mimeType: 'application/pdf',
        createdAt: DATE,
        downloadURL: null,
        downloaded: downloaded(
          'document.pdf',
          'application/pdf'
        )
      }
    ],
    campaign,
    raw: {
      data: {
        attributes: {
          description_rich_text:
            `<p>${MARKERS.productText}</p>` +
            '<script>syntheticMarker()</script>' +
            `<img src="${MARKERS.remoteImage}">`
        }
      }
    }
  };

  return {
    creator,
    reward,
    campaign,
    posts: [
      richPost,
      galleryPost,
      videoPost,
      audioPost,
      embedPost
    ],
    product
  };
}

export async function createSyntheticArchive() {
  const root = mkdtempSync(
    path.join(tmpdir(), 'pah-synthetic-archive-')
  );

  const internal = path.join(
    root,
    '.patreon-dl'
  );

  const dbFile = path.join(
    internal,
    'db.sqlite'
  );

  let db;

  function cleanup() {
    rmSync(root, {
      recursive: true,
      force: true
    });
  }

  try {
    mkdirSync(internal, { mode: 0o700 });

    generateMedia(root);

    const entities = createEntities();

    db = await DB.getInstance(dbFile);

    db.saveCampaign(
      entities.campaign,
      new Date(DATE)
    );

    for (const post of entities.posts) {
      db.saveContent(post);
    }

    db.saveContent(entities.product);

    // Native save methods may log and swallow
    // insertion failures. Verify persisted rows.
    assert.equal(
      db.get('SELECT COUNT(*) AS n FROM campaign').n,
      1
    );

    assert.equal(
      db.get('SELECT COUNT(*) AS n FROM user').n,
      1
    );

    assert.equal(
      db.get('SELECT COUNT(*) AS n FROM reward').n,
      1
    );

    assert.equal(
      db.get(`
        SELECT COUNT(*) AS n FROM content
        WHERE content_type = 'post'
      `).n,
      5
    );

    assert.equal(
      db.get(`
        SELECT COUNT(*) AS n FROM content
        WHERE content_type = 'product'
      `).n,
      1
    );

    assert.equal(
      db.get(`
        SELECT COUNT(*) AS n FROM content_media
      `).n,
      7
    );

    for (const id of [
      IDS.inlineImage,
      IDS.galleryImage,
      IDS.video,
      IDS.audio,
      IDS.attachment,
      IDS.pdf,
      IDS.productImage
    ]) {
      const media = db.getMediaByID(id);

      assert.ok(media?.path);

      assert.ok(
        statSync(
          path.join(root, media.path)
        ).size > 0
      );
    }

    const storedPost = db.getContent(
      IDS.richPost,
      'post'
    );

    assert.ok(storedPost);

    assert.equal(
      storedPost.content,
      entities.posts[0].content
    );

    assert.equal(
      db.get('PRAGMA integrity_check').integrity_check,
      'ok'
    );

    db.close();
    db = undefined;

    return {
      root,
      dbFile,
      entities,
      ids: IDS,
      markers: MARKERS,

      readMedia(filename) {
        assert.ok([
          'image.png',
          'thumbnail.png',
          'video.webm',
          'audio.wav',
          'attachment.txt',
          'document.pdf'
        ].includes(filename));

        return readFileSync(
          path.join(root, 'media', filename)
        );
      },

      cleanup
    };
  }
  catch (error) {
    try {
      db?.close();
    }
    finally {
      cleanup();
    }

    throw error;
  }
}
