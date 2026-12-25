import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import PostParser from '../dist/parsers/PostParser.js';
import PostsFetcher from '../dist/downloaders/PostsFetcher.js';
import StatusCache from '../dist/downloaders/cache/StatusCache.js';
import { getDefaultDownloaderOptions } from '../dist/downloaders/DownloaderOptions.js';
import { PostType } from '../dist/entities/Post.js';

test('creator-wide post fetching follows upstream cursor pagination and account filters', async () => {
  const calls = [];
  const first = {
    data: [{ id: 'post-one', type: 'post', attributes: { post_type: 'text_only', title: 'First', url: 'https://www.patreon.com/posts/first-1', current_user_can_view: true }, relationships: {} }],
    included: [], links: { next: 'https://www.patreon.com/api/posts?campaign_id=synthetic-campaign' },
    meta: { pagination: { total: 2, cursors: { next: 'cursor-two' } } }
  };
  const second = {
    data: [{ id: 'post-two', type: 'post', attributes: { post_type: 'text_only', title: 'Second', url: 'https://www.patreon.com/posts/second-2', current_user_can_view: true }, relationships: {} }],
    included: [], links: {}, meta: { pagination: { total: 2, cursors: {} } }
  };
  const fetcher = { get: async ({ url }) => {
    calls.push(url);
    return { json: new URL(url).searchParams.get('page[cursor]') ? second : first };
  }};
  const config = {
    postFetch: { type: 'byUser', vanity: 'synthetic-creator' },
    include: { lockedContent: false }, request: { maxRetries: 0 }
  };
  class FixturePostsFetcher extends PostsFetcher {
    async getInitialData() { return { campaignId: 'synthetic-campaign', currentUserId: 'synthetic-user' }; }
  }
  const posts = new FixturePostsFetcher({ config, fetcher });
  posts.begin();
  const page1 = await posts.next();
  const page2 = await posts.next();
  assert.deepEqual(page1.list.items.map(post => post.id), ['post-one']);
  assert.deepEqual(page2.list.items.map(post => post.id), ['post-two']);
  assert.equal(posts.getTotal(), 2);
  assert.equal(calls.length, 2);
  const initialURL = new URL(calls[0]);
  assert.equal(initialURL.searchParams.get('filter[campaign_id]'), 'synthetic-campaign');
  assert.equal(initialURL.searchParams.get('filter[accessible_by_user_id]'), 'synthetic-user');
  assert.equal(new URL(calls[1]).searchParams.get('page[cursor]'), 'cursor-two');
});

test('creator-wide enumeration accepts all complete pages and marks a short terminal page incomplete', async () => {
  const makePage = (ids, next, total) => ({
    data: ids.map(id => ({
      id, type: 'post', attributes: {
        post_type: 'text_only', title: `Post ${id}`,
        url: `https://www.patreon.com/posts/${id}`, current_user_can_view: true
      }, relationships: {}
    })),
    included: [], links: next ? { next } : {},
    meta: { pagination: { total, cursors: next ? { next: 'synthetic-next' } : {} } }
  });
  const completePages = [
    makePage(['p1', 'p2'], 'https://www.patreon.com/api/posts?fixture=2', 5),
    makePage(['p3', 'p4'], 'https://www.patreon.com/api/posts?fixture=3', 5),
    makePage(['p5'], null, 5)
  ];
  const config = {
    postFetch: { type: 'byUser', vanity: 'synthetic-creator' },
    include: { lockedContent: false }, request: { maxRetries: 0 }
  };
  class FixturePostsFetcher extends PostsFetcher {
    async getInitialData() { return { campaignId: 'synthetic-campaign', currentUserId: 'synthetic-user' }; }
  }
  let pageIndex = 0;
  const fetcher = {
    get: async ({ url }) => {
      assert.equal(new URL(url).hostname, 'www.patreon.com');
      const json = completePages[pageIndex++];
      assert.ok(json, 'only expected mock service pages are requested');
      return { json };
    }
  };
  const complete = new FixturePostsFetcher({ config, fetcher });
  complete.begin();
  const lists = [];
  while (complete.hasNext()) {
    const result = await complete.next();
    assert.equal(result.error, undefined);
    if (result.list) lists.push(result.list);
  }
  assert.deepEqual(lists.flatMap(list => list.items.map(post => post.id)), ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(complete.getStatus().status, 'completed');
  assert.equal(complete.getTotal(), 5);
  assert.equal(pageIndex, 3);

  let incompleteCalls = 0;
  const incompleteFetcher = {
    get: async ({ url }) => {
      assert.equal(new URL(url).hostname, 'www.patreon.com');
      incompleteCalls++;
      return { json: makePage(['p1'], null, 3) };
    }
  };
  const incomplete = new FixturePostsFetcher({ config, fetcher: incompleteFetcher });
  incomplete.begin();
  const partialPage = await incomplete.next();
  assert.equal(partialPage.list.items.length, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(incomplete.getStatus().status, 'error');
  assert.equal(incomplete.getStatus().error.message, 'Creator post enumeration was incomplete');
  assert.equal(incomplete.getTotal(), 3);
  assert.equal(incompleteCalls, 1);
});

test('post parser retains accessible originals, attachments, audio/video, and preview-only visibility', async () => {
  const parser = new PostParser({ test: async () => true });
  const media = [
    { id: 'image-a', type: 'media', attributes: { file_name: 'a.jpg', mimetype: 'image/jpeg', media_type: 'image', download_url: 'https://cdn.invalid/a', image_urls: { original: 'https://cdn.invalid/a-original' } } },
    { id: 'image-b', type: 'media', attributes: { file_name: 'b.jpg', mimetype: 'image/jpeg', media_type: 'image', download_url: 'https://cdn.invalid/b', image_urls: { original: 'https://cdn.invalid/b-original' } } },
    { id: 'attachment-a', type: 'media', attributes: { file_name: 'pack.zip', mimetype: 'application/zip', owner_relationship: 'attachment', download_url: 'https://cdn.invalid/pack' } },
    { id: 'audio-a', type: 'media', attributes: { file_name: 'track.mp3', mimetype: 'audio/mpeg', media_type: 'audio', image_urls: { original: 'https://cdn.invalid/audio' } } },
    { id: 'video-a', type: 'media', attributes: { file_name: 'clip.mp4', mimetype: 'video/mp4', media_type: 'video', display: { url: 'https://cdn.invalid/video' } } }
  ];
  const response = {
    data: [
      { id: 'original-post', type: 'post', attributes: { post_type: PostType.Image, current_user_can_view: true, title: 'Originals' }, relationships: { images: { data: [{ id: 'image-a', type: 'media' }, { id: 'image-b', type: 'media' }] }, attachments_media: { data: [{ id: 'attachment-a', type: 'media' }] }, audio: { data: { id: 'audio-a', type: 'media' } } } },
      { id: 'preview-post', type: 'post', attributes: { post_type: PostType.Image, current_user_can_view: false, title: 'Preview' }, relationships: { images: { data: [{ id: 'image-a', type: 'media' }] } } },
      { id: 'video-post', type: 'post', attributes: { post_type: PostType.Video, current_user_can_view: true, post_file: { media_id: 'video-a', download_url: 'https://cdn.invalid/video-original' } }, relationships: {} }
    ], included: media
  };
  const parsed = await parser.parsePostsAPIResponse(response, 'https://www.patreon.com/api/posts?fixture=1');
  const original = parsed.items[0];
  assert.equal(original.images.length, 2);
  assert.equal(original.images[0].imageURLs.original, 'https://cdn.invalid/a-original');
  assert.equal(original.attachments[0].downloadURL, 'https://cdn.invalid/pack');
  assert.equal(original.audio.url, 'https://cdn.invalid/audio');
  assert.equal(parsed.items[1].isViewable, false);
  assert.equal(parsed.items[1].images.length, 1);
  assert.equal(parsed.items[2].video.downloadURL, 'https://cdn.invalid/video-original');
});

test('post parser replaces hostile deep HTML before text extraction and media parsing', async () => {
  const parser = new PostParser({ test: async () => true });
  const hostile = '<div>'.repeat(129) + '<script>hostile-body</script>' + '</div>'.repeat(129);
  const response = {
    data: [{
      id: 'post-hostile', type: 'post',
      attributes: {
        post_type: 'text_only', title: 'Hostile fixture',
        url: 'https://www.patreon.com/posts/hostile-1',
        current_user_can_view: true, content: hostile
      },
      relationships: {}
    }],
    included: []
  };
  const parsed = await parser.parsePostsAPIResponse(response, 'https://www.patreon.com/api/posts?fixture=hostile');
  assert.equal(parsed.items[0].content, '<p>Post content omitted because it exceeded local processing limits.</p>');
  assert.doesNotMatch(parsed.items[0].contentText, /hostile-body|script/i);
});

test('status cache invalidates previously archived posts when authorized visibility changes', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-status-compat-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = getDefaultDownloaderOptions();
  options.outDir = root;
  const cacheDir = path.join(root, 'cache');
  const destination = path.join(root, 'creator', 'post-one');
  mkdirSync(destination, { recursive: true });
  const cache = new StatusCache(options, cacheDir);
  const post = { id: 'post-one', type: 'post', isViewable: false, editedAt: null, commentCount: 0 };
  cache.updateOnDownload(post, destination, false, options);
  assert.equal(cache.validate(post, destination, options).invalidated, false);
  const nowViewable = { ...post, isViewable: true };
  const result = cache.validate(nowViewable, destination, options);
  assert.equal(result.invalidated, true);
  assert.deepEqual(result.scope, ['post']);
});
