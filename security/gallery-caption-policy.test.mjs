import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFragment } from 'parse5';

import {
  createGalleryCaption
} from '../dist/utils/GalleryCaptionPolicy.js';

function elements(root, tagName) {
  const result = [];
  const pending = [root];

  while (pending.length) {
    const node = pending.pop();

    if (node.tagName === tagName) {
      result.push(node);
    }

    pending.push(...(node.childNodes || []));
  }

  return result.reverse();
}

function textContent(node) {
  if (node.nodeName === '#text') {
    return node.value;
  }

  return (node.childNodes || []).map(textContent).join('');
}

function attribute(node, name) {
  return node.attrs?.find(attr => attr.name === name)?.value;
}

function parse(html) {
  return parseFragment(html);
}

for (const title of [
  undefined,
  null,
  false,
  123,
  {},
  [],
  '',
  '   ',
  '\n'
]) {
  test(
    `caption: reject invalid title ${JSON.stringify(title)}`,
    () => {
      assert.equal(
        createGalleryCaption(title),
        undefined
      );
    }
  );
}

for (const title of [
  'Synthetic archive title',
  'Example & test',
  'Example "quoted" title',
  "Creator's archive",
  'Unicode: 日本語',
  '<strong>Literal title</strong>',
  '&lt;example&gt;'
]) {
  test(`caption: preserve literal title ${title}`, () => {
    const html = createGalleryCaption(title);
    const root = parse(html);

    const headings = elements(root, 'h4');
    assert.equal(headings.length, 1);
    assert.equal(textContent(headings[0]), title);
    assert.equal(headings[0].childNodes.length, 1);
    assert.equal(headings[0].childNodes[0].nodeName, '#text');
    assert.equal(elements(root, 'a').length, 0);
  });
}

for (const title of [
  '<script>syntheticMarker()</script>',
  '<img src="https://example.invalid/image.png">',
  '<iframe src="https://example.invalid/"></iframe>',
  '<svg>synthetic marker</svg>',
  '</h4><p>Unexpected element</p>',
  '<a href="https://example.invalid/">Link</a>'
]) {
  test(`caption: render markup as literal text ${title}`, () => {
    const html = createGalleryCaption(title);
    const root = parse(html);

    const headings = elements(root, 'h4');
    assert.equal(headings.length, 1);
    assert.equal(textContent(headings[0]), title);
    assert.equal(headings[0].childNodes.length, 1);
    assert.equal(headings[0].childNodes[0].nodeName, '#text');

    for (const tag of ['script', 'img', 'iframe', 'svg', 'p', 'a']) {
      assert.equal(elements(root, tag).length, 0);
    }
  });
}

for (const url of [
  '/posts/123',
  '/posts/example-post-123',
  '/products/456',
  '/products/example-product-456',
  '/collections/789'
]) {
  test(`caption: preserve local source ${url}`, () => {
    const title = 'Example & archive';

    const html = createGalleryCaption(title, url);

    const root = parse(html);

    const headings = elements(root, 'h4');
    const links = elements(root, 'a');
    assert.equal(headings.length, 1);
    assert.equal(links.length, 1);
    assert.equal(textContent(links[0]), title);
    assert.equal(attribute(links[0], 'href'), url);

    assert.equal(attribute(links[0], 'class'), 'media-gallery__source-link');

    assert.equal(attribute(links[0], 'target'), undefined);
  });
}

for (const url of [
  undefined,
  null,
  123,
  {},
  '',
  'javascript:void(0)',
  'data:text/html,example',
  'https://example.invalid/',
  '//example.invalid/',
  'file:///synthetic/example',
  '/api/settings/browse',
  '/media/123',
  '/posts/../outside',
  '/posts/%2e%2e',
  '/posts/123?unexpected=1',
  '/posts/123#fragment',
  '/posts/123" unexpected="value',
  '/posts/123\n',
  '/products/a\\b'
]) {
  test(
    `caption: invalid source becomes plain text ${JSON.stringify(url)}`,
    () => {
      const title = 'Synthetic source';

      const html = createGalleryCaption(title, url);

      const root = parse(html);

      const headings = elements(root, 'h4');
      assert.equal(headings.length, 1);
      assert.equal(textContent(headings[0]), title);
      assert.equal(elements(root, 'a').length, 0);

      const pending = [root];
      while (pending.length) {
        const node = pending.pop();
        assert.equal((node.attrs || []).some(attr => attr.name === 'href'), false);
        pending.push(...(node.childNodes || []));
      }
    }
  );
}

test('caption: linked title remains literal text', () => {
  const title = '<strong>Literal title</strong>';

  const html = createGalleryCaption(
    title,
    '/posts/123'
  );

  const root = parse(html);

  const headings = elements(root, 'h4');
  const links = elements(root, 'a');
  assert.equal(headings.length, 1);
  assert.equal(links.length, 1);
  assert.equal(textContent(links[0]), title);
  assert.equal(elements(root, 'strong').length, 0);
  assert.equal(links[0].childNodes.length, 1);
  assert.equal(links[0].childNodes[0].nodeName, '#text');
});

test('caption: empty title does not create a link', () => {
  assert.equal(
    createGalleryCaption('', '/posts/123'),
    undefined
  );
});
