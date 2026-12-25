import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getArchiveEmbedPresentation
} from '../dist/utils/ArchiveEmbedPolicy.js';

const VIDEO_ID = 'AbCdEf12345';

const YOUTUBE_URL =
  `https://www.youtube.com/watch?v=${VIDEO_ID}`;

const VIMEO_URL =
  'https://vimeo.com/123456789';

for (const value of [
  undefined,
  null,
  false,
  123,
  '',
  [],
  'synthetic'
]) {
  test(`embed: reject invalid input ${JSON.stringify(value)}`, () => {
    assert.equal(
      getArchiveEmbedPresentation(value),
      null
    );
  });
}

for (const provider of [
  'YouTube',
  'Vimeo',
  'Unknown',
  null
]) {
  test(`embed: preserve local playback ${provider}`, () => {
    assert.equal(
      getArchiveEmbedPresentation({
        provider,
        downloaded: {
          path: 'synthetic/video.mp4'
        }
      }),
      null
    );
  });
}

for (const downloaded of [
  undefined,
  null,
  {},
  { path: null },
  { path: '' },
  { path: '   ' }
]) {
  test(`embed: incomplete download ${JSON.stringify(downloaded)}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider: 'YouTube',
        url: YOUTUBE_URL,
        downloaded
      }),
      {
        provider: 'YouTube',
        externalURL: YOUTUBE_URL
      }
    );
  });
}

for (const provider of [
  'YouTube',
  'youtube',
  'YOUTUBE',
  ' YouTube '
]) {
  test(`embed: normalize YouTube provider ${provider}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider,
        url: YOUTUBE_URL
      }),
      {
        provider: 'YouTube',
        externalURL: YOUTUBE_URL
      }
    );
  });
}

for (const url of [
  YOUTUBE_URL,
  `https://youtube.com/watch?v=${VIDEO_ID}`,
  `https://m.youtube.com/watch?v=${VIDEO_ID}`,
  `https://youtu.be/${VIDEO_ID}`,
  `https://www.youtube.com/embed/${VIDEO_ID}`,
  `https://www.youtube.com/shorts/${VIDEO_ID}`,
  `https://www.youtube.com/live/${VIDEO_ID}`,
  `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
  `https://youtube-nocookie.com/embed/${VIDEO_ID}`,
  `${YOUTUBE_URL}&tracking=synthetic`,
  `https://youtu.be/${VIDEO_ID}?si=synthetic`
]) {
  test(`embed: canonical YouTube URL ${url}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider: 'YouTube',
        url
      }),
      {
        provider: 'YouTube',
        externalURL: YOUTUBE_URL
      }
    );
  });
}

for (const url of [
  VIMEO_URL,
  'https://www.vimeo.com/123456789',
  'https://player.vimeo.com/video/123456789',
  `${VIMEO_URL}?tracking=synthetic`
]) {
  test(`embed: canonical Vimeo URL ${url}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider: 'Vimeo',
        url
      }),
      {
        provider: 'Vimeo',
        externalURL: VIMEO_URL
      }
    );
  });
}

for (const url of [
  undefined,
  null,
  '',
  'javascript:void(0)',
  'data:text/html,synthetic',
  'file:///synthetic/video.mp4',
  '//www.youtube.com/watch?v=AbCdEf12345',
  'https://example.invalid/',
  'https://www.youtube.com.example.invalid/',
  'https://youtube.com@example.invalid/',
  `http://www.youtube.com/watch?v=${VIDEO_ID}`,
  `https://www.youtube.com:8443/watch?v=${VIDEO_ID}`,
  `https://user@www.youtube.com/watch?v=${VIDEO_ID}`,
  `https://www.youtube.com/watch?v=${VIDEO_ID}&v=duplicate`,
  'https://www.youtube.com/watch?v=short',
  'https://www.youtube.com/watch',
  'https://www.youtube.com/redirect',
  'https://youtu.be/',
  'https://www.youtube.com/embed/invalid',
  'http://localhost:3000/',
  'http://127.0.0.1/',
  VIMEO_URL
]) {
  test(`embed: reject unapproved YouTube URL ${JSON.stringify(url)}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider: 'YouTube',
        url
      }),
      {
        provider: 'YouTube',
        externalURL: null
      }
    );
  });
}

for (const url of [
  'https://vimeo.com/',
  'https://vimeo.com/invalid',
  'https://player.vimeo.com/',
  'https://player.vimeo.com/video/invalid',
  'https://vimeo.com.example.invalid/123456789',
  'http://vimeo.com/123456789',
  YOUTUBE_URL
]) {
  test(`embed: reject unapproved Vimeo URL ${url}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider: 'Vimeo',
        url
      }),
      {
        provider: 'Vimeo',
        externalURL: null
      }
    );
  });
}

for (const provider of [
  undefined,
  null,
  '',
  'Unknown',
  '<strong>Synthetic provider</strong>'
]) {
  test(`embed: unknown provider ${JSON.stringify(provider)}`, () => {
    assert.deepEqual(
      getArchiveEmbedPresentation({
        provider,
        url: 'https://example.invalid/'
      }),
      {
        provider: 'External provider',
        externalURL: null
      }
    );
  });
}

test('embed: raw HTML excluded from presentation', () => {
  const result = getArchiveEmbedPresentation({
    provider: 'YouTube',
    url: YOUTUBE_URL,
    html: '<iframe src="https://example.invalid/"></iframe>',
    providerURL: 'https://example.invalid/',
    thumbnailURL: 'https://example.invalid/image.png'
  });

  assert.deepEqual(result, {
    provider: 'YouTube',
    externalURL: YOUTUBE_URL
  });

  assert.equal(
    Object.hasOwn(result, 'html'),
    false
  );

  assert.equal(
    Object.hasOwn(result, 'thumbnailURL'),
    false
  );
});

test('embed: raw HTML is not inspected', () => {
  const embed = {
    provider: 'YouTube',
    url: YOUTUBE_URL
  };

  Object.defineProperty(embed, 'html', {
    get() {
      throw new Error('Raw HTML accessed');
    }
  });

  assert.deepEqual(
    getArchiveEmbedPresentation(embed),
    {
      provider: 'YouTube',
      externalURL: YOUTUBE_URL
    }
  );
});

test('embed: HTML alone cannot authorize external navigation', () => {
  assert.deepEqual(
    getArchiveEmbedPresentation({
      provider: 'YouTube',
      html: `<iframe src="${YOUTUBE_URL}"></iframe>`
    }),
    {
      provider: 'YouTube',
      externalURL: null
    }
  );
});

test('embed: input metadata remains unchanged', () => {
  const embed = Object.freeze({
    provider: 'youtube',
    url: `${YOUTUBE_URL}&tracking=synthetic`,
    html: '<iframe></iframe>'
  });

  getArchiveEmbedPresentation(embed);

  assert.equal(embed.provider, 'youtube');
  assert.equal(
    embed.url,
    `${YOUTUBE_URL}&tracking=synthetic`
  );
  assert.equal(embed.html, '<iframe></iframe>');
});
