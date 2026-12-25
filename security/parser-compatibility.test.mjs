import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFragment, serialize } from 'parse5';

import Parser from '../dist/parsers/Parser.js';

class FixtureParser extends Parser {
  name = 'fixture';

  extract(content, included = []) {
    return this.parseInlineMedia('post-1', content, included);
  }
}

function elements(root, tagName) {
  const result = [];
  const pending = [...root.childNodes].reverse();
  while (pending.length > 0) {
    const node = pending.pop();
    if (node.tagName) {
      if (!tagName || node.tagName === tagName) result.push(node);
    }
    if (node.childNodes) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) {
        pending.push(node.childNodes[index]);
      }
    }
  }
  return result;
}

function attribute(element, name) {
  return element?.attrs.find(item => item.name === name)?.value;
}

test('parse5 decodes entities and serializes fragments without document wrappers', () => {
  const fragment = parseFragment('<p>Example &amp; test</p>');
  assert.equal(fragment.childNodes[0].childNodes[0].value, 'Example & test');
  assert.equal(serialize(fragment), '<p>Example &amp; test</p>');
});

test('parse5 preserves HTML5 recovery for malformed and misnested markup', () => {
  const fragment = parseFragment('<div><p>First<p>Second</div><b><i>nested</b> tail');
  const paragraphs = elements(fragment, 'p');
  assert.equal(paragraphs.length, 2);
  assert.equal(paragraphs[0].childNodes[0].value, 'First');
  assert.equal(paragraphs[1].childNodes[0].value, 'Second');
  assert.match(serialize(fragment), /<b><i>nested<\/i><\/b><i> tail<\/i>/);
});

test('production post parser extracts image media in gallery order and validated attachments', () => {
  const parser = new FixtureParser();
  const result = parser.extract(
    '<img data-media-id="image-2" src="https://cdn.invalid/2.png">' +
    '<a href="https://www.patreon.com/file?h=owner-1&amp;m=attachment-3">File</a>' +
    '<img data-media-id="image-1" src="https://cdn.invalid/1.jpg">' +
    '<a href="https://www.patreon.com/file?h=owner-1&amp;m=attachment-3">Duplicate</a>'
  );

  assert.deepEqual(result.images.map(image => image.id), ['image-2', 'image-1']);
  assert.deepEqual(result.images.map(image => image.imageURLs.original), [
    'https://cdn.invalid/2.png',
    'https://cdn.invalid/1.jpg'
  ]);
  assert.deepEqual(result.linkedAttachments, [{
    type: 'linkedAttachment',
    url: 'https://www.patreon.com/file?h=owner-1&m=attachment-3',
    postId: 'owner-1',
    mediaId: 'attachment-3'
  }]);
});

test('production post parser preserves explicitly identified media and ignores unrelated links', () => {
  const parser = new FixtureParser();
  const result = parser.extract(
    '<img src="https://cdn.invalid/no-id.png">' +
    '<img data-media-id="../escape" src="https://cdn.invalid/bad.png">' +
    '<a href="javascript:alert(1)">unsafe</a>' +
    '<a href="https://example.invalid/file">unrelated</a>'
  );

  assert.deepEqual(result.images.map(image => image.id), ['../escape']);
  assert.equal(result.images[0].filename, 'escape.png');
  assert.deepEqual(result.linkedAttachments, []);
});

test('production post parser rejects hostile HTML before DOM traversal', () => {
  const parser = new FixtureParser();
  const hostile = '<div>'.repeat(129) + '<img data-media-id="x">' + '</div>'.repeat(129);
  assert.deepEqual(parser.extract(hostile), { images: [], linkedAttachments: [] });
});
