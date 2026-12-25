import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFragment } from 'parse5';

import API from '../dist/browse/api/index.js';

const REMOTE_IMAGE = 'https://example.invalid/image.png';

function image(id = '101', downloaded = true) {
  return {
    type: 'image',
    imageType: 'default',
    id,
    filename: `${id}.png`,
    mimeType: 'image/png',
    downloaded: downloaded ? { path: `synthetic/${id}.png`, mimeType: 'image/png' } : undefined
  };
}

function attachment(id = '201', downloaded = true) {
  return {
    type: 'attachment',
    id,
    filename: `${id}.txt`,
    mimeType: 'text/plain',
    downloaded: downloaded ? { path: `synthetic/${id}.txt` } : undefined
  };
}

function post(content, overrides = {}) {
  return {
    type: 'post', id: '100', title: 'Synthetic archive post', content,
    images: [], attachments: [], linkedAttachments: [], raw: {}, ...overrides
  };
}

function product(description, overrides = {}) {
  return { type: 'product', id: '300', name: 'Synthetic product', description, raw: {}, ...overrides };
}

function createAPI(entity, existingPosts = []) {
  const db = {
    getContent(id, type) {
      return entity.id === id && entity.type === type ? structuredClone(entity) : null;
    },
    getContentList() { return { items: [structuredClone(entity)], total: 1 }; },
    checkContentExists(id, type) { return type === 'post' && existingPosts.includes(id); }
  };
  return API.getInstance(db);
}

function elements(root) {
  const result = [];
  const pending = [...root.childNodes].reverse();
  while (pending.length > 0) {
    const node = pending.pop();
    if (node.tagName) result.push(node);
    if (node.childNodes) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
    }
    if (node.content?.childNodes) {
      for (let index = node.content.childNodes.length - 1; index >= 0; index--) pending.push(node.content.childNodes[index]);
    }
  }
  return result;
}

function findAll(root, tagName, predicate = () => true) {
  return elements(root).filter(element => element.tagName === tagName && predicate(element));
}

function attr(element, name) {
  return element?.attrs.find(item => item.name === name)?.value;
}

function hasAttr(element, name) {
  return element?.attrs.some(item => item.name === name) || false;
}

function textContent(root) {
  let value = '';
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (node.nodeName === '#text') value += node.value;
    if (node.childNodes) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
    }
  }
  return value;
}

function processPost(entity, existingPosts = []) {
  const result = createAPI(entity, existingPosts).getPost(entity.id);
  assert.ok(result);
  return { result, tree: parseFragment(result.content || '') };
}

test('API: preserve downloaded inline image and gallery order', () => {
  const entity = post(`<p><img data-media-id="101" src="${REMOTE_IMAGE}"></p>`, {
    images: [image('101'), image('102')]
  });
  const { result, tree } = processPost(entity);
  const images = findAll(tree, 'img');
  const links = findAll(tree, 'a', element => attr(element, 'class') === 'lightgallery-item');
  assert.equal(attr(images[0], 'src'), '/media/101');
  assert.equal(attr(links[0], 'href'), '/media/101');
  assert.equal(findAll(tree, 'span', element => attr(element, 'class') === 'post-card__inline-media-wrapper').length, 1);
  assert.deepEqual(result.images.map(item => item.id), ['102']);
  assert.deepEqual(entity.images.map(item => item.id), ['101', '102']);
});

test('API: reconstruct multiple inline images in source order', () => {
  const { result, tree } = processPost(post('<img data-media-id="101"><img data-media-id="102">', {
    images: [image('101'), image('102')]
  }));
  assert.deepEqual(findAll(tree, 'img').map(element => attr(element, 'src')), ['/media/101', '/media/102']);
  assert.equal(findAll(tree, 'a', element => attr(element, 'class') === 'lightgallery-item').length, 2);
  assert.equal(result.images.length, 0);
});

test('API: duplicate inline references preserve both positions without duplicate archive entries', () => {
  const { result, tree } = processPost(post('<img data-media-id="101"><img data-media-id="101">', {
    images: [image()]
  }));
  assert.equal(findAll(tree, 'a', element => attr(element, 'class') === 'lightgallery-item').length, 2);
  assert.equal(result.images.length, 0);
});

test('API: preserve non-inlined gallery images', () => {
  const { result } = processPost(post('<img data-media-id="101">', {
    images: [image('101'), image('102')]
  }));
  assert.deepEqual(result.images.map(item => item.id), ['102']);
});

for (const downloaded of [undefined, {}, { path: null }, { path: '' }, { path: '   ' }]) {
  test(`API: reject incomplete download ${JSON.stringify(downloaded)}`, () => {
    const media = image();
    media.downloaded = downloaded;
    const { result, tree } = processPost(post(`<img data-media-id="101" src="${REMOTE_IMAGE}">`, {
      images: [media]
    }));
    assert.equal(findAll(tree, 'a', element => attr(element, 'class') === 'lightgallery-item').length, 0);
    assert.equal(findAll(tree, 'img').length, 0);
    assert.equal(result.images.length, 1);
    assert.match(textContent(tree), /Image not stored locally/);
  });
}

test('API: unknown and malformed inline media identifiers are not made local', () => {
  for (const id of ['999', '../outside']) {
    const { result, tree } = processPost(post(`<img data-media-id="${id}" src="${REMOTE_IMAGE}">`, {
      images: [image('101')]
    }));
    assert.equal(findAll(tree, 'a', element => attr(element, 'class') === 'lightgallery-item').length, 0);
    assert.equal(findAll(tree, 'img').length, 0);
    assert.equal(result.images.length, 1);
  }
});

test('API: external image without archived media metadata is removed', () => {
  const { tree } = processPost(post(`<img src="${REMOTE_IMAGE}">`));
  assert.equal(findAll(tree, 'img').length, 0);
  assert.match(textContent(tree), /Image not stored locally/);
});

test('API: sanitization removes forged gallery instructions and active content', () => {
  const { tree } = processPost(post(
    '<p>Safe content</p><script>syntheticMarker()</script><iframe src="https://example.invalid/"></iframe>' +
    '<img src="/media/101" onerror="syntheticMarker()">' +
    '<a class="lightgallery-item" href="javascript:alert(1)" data-sub-html="x" data-src="x" data-iframe="true">Unsafe</a>'
  ));
  assert.equal(findAll(tree, 'script').length, 0);
  assert.equal(findAll(tree, 'iframe').length, 0);
  assert.equal(elements(tree).some(element => hasAttr(element, 'onerror')), false);
  assert.equal(findAll(tree, 'a').some(element => /^\s*javascript:/i.test(attr(element, 'href') || '')), false);
  assert.equal(elements(tree).some(element => hasAttr(element, 'data-sub-html') || hasAttr(element, 'data-src') || hasAttr(element, 'data-iframe')), false);
  assert.equal(textContent(findAll(tree, 'p')[0]), 'Safe content');
});

test('API: preserve existing image hyperlink without nesting anchors', () => {
  const { result, tree } = processPost(post('<a href="/posts/200"><img data-media-id="101"></a>', {
    images: [image()]
  }));
  const anchors = findAll(tree, 'a');
  assert.equal(anchors.length, 1);
  assert.equal(attr(anchors[0], 'href'), '/posts/200');
  assert.equal(attr(findAll(tree, 'img')[0], 'src'), '/media/101');
  assert.equal(result.images.length, 1);
});

test('API: rewrite verified direct and linked attachments only', () => {
  const direct = processPost(post('<a href="https://www.patreon.com/file?h=100&amp;m=201" target="_blank">File</a>', {
    attachments: [attachment()], linkedAttachments: undefined
  }));
  assert.equal(attr(findAll(direct.tree, 'a')[0], 'href'), '/media/201');
  assert.equal(hasAttr(findAll(direct.tree, 'a')[0], 'target'), false);

  const linked = processPost(post('<a href="https://www.patreon.com/file?h=200&amp;m=201">File</a>', {
    linkedAttachments: [{ type: 'linkedAttachment', postId: '200', mediaId: '201', downloadable: attachment() }]
  }));
  assert.equal(attr(findAll(linked.tree, 'a')[0], 'href'), '/media/201?lapid=100');
});

test('API: undownloaded, malformed, and duplicate-parameter attachment URLs remain external', () => {
  const urls = [
    'https://www.patreon.com/file?h=100&m=201',
    'https://www.patreon.com/file?h=100&m=201&m=202',
    'https://www.patreon.com/file?h=100&h=200&m=201',
    'https://www.patreon.com/file?h=100&m=201&%6d=201',
    'javascript:alert(1)'
  ];
  for (const url of urls) {
    const { tree } = processPost(post(`<a href="${url}">Attachment</a>`, {
      attachments: [attachment('201', false)]
    }));
    assert.notEqual(attr(findAll(tree, 'a')[0], 'href')?.startsWith('/media/'), true);
  }
  const { tree } = processPost(post('<a href="https://www.patreon.com/file?h=100&amp;m=201">Attachment</a>', {
    attachments: [attachment('201', false)]
  }));
  const anchor = findAll(tree, 'a')[0];
  assert.equal(attr(anchor, 'target'), '_blank');
  assert.equal(attr(anchor, 'rel'), 'noopener noreferrer');
});

test('API: rewrite archived post links and leave unarchived links external', () => {
  const archived = processPost(post('<a href="https://www.patreon.com/posts/example-post-200">Archived</a>'), ['200']);
  assert.equal(attr(findAll(archived.tree, 'a')[0], 'href'), '/posts/200');
  assert.equal(hasAttr(findAll(archived.tree, 'a')[0], 'target'), false);

  const externalURL = 'https://www.patreon.com/posts/example-post-200';
  const unarchived = processPost(post(`<a href="${externalURL}">Post</a>`));
  assert.equal(attr(findAll(unarchived.tree, 'a')[0], 'href'), externalURL);
  assert.equal(attr(findAll(unarchived.tree, 'a')[0], 'target'), '_blank');
});

test('API: product descriptions remain sanitized', () => {
  const entity = product('<p>Product description</p><script>syntheticMarker()</script><img src="https://example.invalid/">');
  const api = createAPI(entity);
  const detail = api.getProduct('300');
  const listed = api.getContentList({ contentType: 'product' }).items[0];
  const tree = parseFragment(detail.description);
  assert.equal(detail.description, listed.description);
  assert.equal(findAll(tree, 'script').length, 0);
  assert.equal(findAll(tree, 'img').length, 0);
  assert.equal(textContent(findAll(tree, 'p')[0]), 'Product description');
});

test('API: malformed markup is safely normalized and post list matches detail', () => {
  const entity = post('<div><p>First<p>Second</div><img data-media-id="101">', { images: [image()] });
  const api = createAPI(entity);
  const detail = api.getPost('100');
  const listed = api.getContentList({ contentType: 'post' }).items[0];
  assert.deepEqual(listed, detail);
  assert.deepEqual(findAll(parseFragment(detail.content), 'p').map(textContent), ['First', 'Second']);
});

test('API: missing content remains null', () => {
  const api = createAPI(post('Example'));
  assert.equal(api.getPost('999'), null);
  assert.equal(api.getProduct('999'), null);
});

test('API: hostile deeply nested post HTML is replaced with a fixed safe notice', () => {
  const hostile = '<div>'.repeat(129) + '<script>private hostile payload</script>' + '</div>'.repeat(129);
  const result = createAPI(post(hostile)).getPost('100');
  assert.equal(result.content, '<p>Post content omitted because it exceeded local processing limits.</p>');
  assert.doesNotMatch(result.content, /private hostile payload|script/i);
});
