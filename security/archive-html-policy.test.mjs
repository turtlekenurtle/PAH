import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  sanitizeArchiveHTML
} from '../dist/utils/ArchiveHTMLPolicy.js';

for (const input of [
  undefined,
  null,
  false,
  123,
  {},
  [],
  ''
]) {
  test(`invalid input: ${JSON.stringify(input)}`, () => {
    assert.equal(sanitizeArchiveHTML(input), '');
  });
}

for (const input of [
  '<p>Example paragraph</p>',
  '<h2>Example heading</h2>',
  '<strong>Bold</strong>',
  '<em>Italic</em>',
  '<u>Underline</u>',
  '<blockquote>Quote</blockquote>',
  '<pre><code>Example code</code></pre>',
  '<ul><li>Example item</li></ul>',
  '<ol><li>Example item</li></ol>',
  '<table><tbody><tr><td>Cell</td></tr></tbody></table>',
  '<p>Unicode: 日本語</p>'
]) {
  test(`preserve formatting: ${input}`, () => {
    assert.equal(sanitizeArchiveHTML(input), input);
  });
}

for (const [name, input] of [
  ['script', '<script>alert(1)</script>'],
  ['iframe', '<iframe src="https://example.invalid"></iframe>'],
  ['object', '<object data="https://example.invalid"></object>'],
  ['embed', '<embed src="https://example.invalid">'],
  ['svg', '<svg><script>alert(1)</script></svg>'],
  ['math', '<math><mi>Example</mi></math>'],
  ['style', '<style>body{display:none}</style>'],
  ['template', '<template><p>Hidden</p></template>']
]) {
  test(`remove active content: ${name}`, () => {
    const output = sanitizeArchiveHTML(input);
    assert.equal(output, '');
  });
}

test('remove event handlers', () => {
  assert.equal(
    sanitizeArchiveHTML(
      '<p onclick="alert(1)">Text</p>'
    ),
    '<p>Text</p>'
  );
});

test('remove inline CSS', () => {
  assert.equal(
    sanitizeArchiveHTML(
      '<p style="display:none">Text</p>'
    ),
    '<p>Text</p>'
  );
});

test('remove arbitrary classes', () => {
  assert.equal(
    sanitizeArchiveHTML(
      '<div class="modal fixed-top">Text</div>'
    ),
    '<div>Text</div>'
  );
});

test('remove gallery instructions from archive HTML', () => {
  const output = sanitizeArchiveHTML(
    '<a class="lightgallery-item" ' +
    'data-sub-html="unsafe" ' +
    'data-iframe="true" ' +
    'href="/media/123">Image</a>'
  );

  assert.equal(
    output,
    '<a href="/media/123">Image</a>'
  );
});

test('remove arbitrary IDs and names', () => {
  const output = sanitizeArchiveHTML(
    '<p id="root" name="location">Text</p>'
  );

  assert.equal(output, '<p>Text</p>');
});

test('remove form controls', () => {
  const output = sanitizeArchiveHTML(
    '<form action="/api/settings/browse">' +
    '<input name="theme">' +
    '<button>Submit</button></form>'
  );

  assert.doesNotMatch(
    output,
    /<(form|input|button)\b/i
  );
});

for (const href of [
  '/media/123',
  '/media/123?t=1',
  '/media/123?lapid=456',
  '/posts/123',
  '/products/456',
  '/collections/789'
]) {
  test(`preserve local link: ${href}`, () => {
    assert.equal(
      sanitizeArchiveHTML(
        `<a href="${href}">Link</a>`
      ),
      `<a href="${href}">Link</a>`
    );
  });
}

for (const href of [
  'https://example.invalid/',
  'http://example.invalid/'
]) {
  test(`isolate external hyperlink: ${href}`, () => {
    assert.equal(
      sanitizeArchiveHTML(
        `<a href="${href}">Link</a>`
      ),
      `<a href="${href}" target="_blank" ` +
      'rel="noopener noreferrer">Link</a>'
    );
  });
}

for (const href of [
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  'java&#x73;cript:alert(1)',
  'java&#10;script:alert(1)',
  'data:text/html,example',
  'file:///etc/passwd',
  'ftp://example.invalid/',
  'mailto:test@example.invalid',
  '//example.invalid/',
  '/api/settings/browse',
  '/media/../outside',
  '/media/%2e%2e',
  'http://localhost:3000/',
  'http://127.0.0.1:3000/'
]) {
  test(`reject unsafe hyperlink: ${href}`, () => {
    assert.equal(
      sanitizeArchiveHTML(
        `<a href="${href}">Link</a>`
      ),
      '<span>Link</span>'
    );
  });
}

test('external link attributes are replaced', () => {
  const output = sanitizeArchiveHTML(
    '<a href="https://example.invalid/" ' +
    'target="_self" rel="opener" ' +
    'ping="https://example.invalid/ping">Link</a>'
  );

  assert.equal(
    output,
    '<a href="https://example.invalid/" ' +
    'target="_blank" ' +
    'rel="noopener noreferrer">Link</a>'
  );
});

test('preserve local inline image', () => {
  assert.equal(
    sanitizeArchiveHTML(
      '<img src="/media/123" alt="Example">'
    ),
    '<img src="/media/123" alt="Example" loading="lazy" />'
  );
});

test('preserve valid image dimensions', () => {
  const output = sanitizeArchiveHTML(
    '<img src="/media/123" width="640" height="480">'
  );

  assert.match(output, /width="640"/);
  assert.match(output, /height="480"/);
});

test('remove invalid image dimensions', () => {
  const output = sanitizeArchiveHTML(
    '<img src="/media/123" width="99999" height="-1">'
  );

  assert.doesNotMatch(output, /width=|height=/);
});

test('remove image event handlers and srcset', () => {
  const output = sanitizeArchiveHTML(
    '<img src="/media/123" ' +
    'srcset="https://example.invalid/a.png 2x" ' +
    'onerror="alert(1)">'
  );

  assert.match(output, /src="\/media\/123"/);
  assert.doesNotMatch(output, /srcset|onerror/);
  assert.doesNotMatch(output, /example\.invalid/);
});

for (const src of [
  'https://example.invalid/image.png',
  'http://example.invalid/image.png',
  '//example.invalid/image.png',
  'data:image/png;base64,AAAA',
  'blob:http://archive.invalid/example',
  'file:///etc/passwd',
  '/api/settings/browse',
  '/media/../outside',
  '/media/%2e%2e',
  '/media/123?t=2',
  '/media/123?t=1&t=1',
  ''
]) {
  test(`block non-approved image: ${src}`, () => {
    const output = sanitizeArchiveHTML(
      `<img src="${src}">`
    );

    assert.doesNotMatch(output, /<img\b/i);
    assert.doesNotMatch(output, /\bsrc=/i);
  });
}

test('mixed document preserves safe content', () => {
  const output = sanitizeArchiveHTML(
    '<h2>Archive title</h2>' +
    '<script>alert(1)</script>' +
    '<p>Legitimate text</p>' +
    '<img src="/media/123">' +
    '<iframe src="https://example.invalid"></iframe>'
  );

  assert.match(output, /<h2>Archive title<\/h2>/);
  assert.match(output, /<p>Legitimate text<\/p>/);
  assert.match(output, /src="\/media\/123"/);

  assert.doesNotMatch(
    output,
    /<script|<iframe|example\.invalid/
  );
});

test('sanitize escaped attribute delimiters', () => {
  const output = sanitizeArchiveHTML(
    '<img src="/media/123" ' +
    'alt="&quot; onerror=&quot;alert(1)">'
  );

  assert.match(output, /src="\/media\/123"/);
  assert.match(output, /&quot;/);
  assert.doesNotMatch(output, /" onerror="/);
});

for (const input of [
  '<p>Text</p>',
  '<a href="/posts/123">Post</a>',
  '<a href="https://example.invalid/">Link</a>',
  '<img src="/media/123">',
  '<img src="https://example.invalid/image.png">',
  '<script>alert(1)</script>'
]) {
  test(`sanitization idempotence: ${input}`, () => {
    const first = sanitizeArchiveHTML(input);

    assert.equal(
      sanitizeArchiveHTML(first),
      first
    );
  });
}
