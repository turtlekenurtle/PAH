import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  assertBoundedHTMLInput,
  HTMLInputLimitError,
  MAX_HTML_ELEMENT_COUNT,
  MAX_HTML_INPUT_BYTES,
  MAX_HTML_NESTING_DEPTH
} from '../dist/utils/BoundedHTMLInput.js';

test('bounded HTML policy accepts ordinary and malformed post fragments', () => {
  assert.doesNotThrow(() => assertBoundedHTMLInput('<p>ordinary &amp; post</p><img src="/media/1">'));
  assert.doesNotThrow(() => assertBoundedHTMLInput('<p><b>unclosed formatting'));
});

test('bounded HTML policy rejects excessive byte length before parsing', () => {
  assert.throws(() => assertBoundedHTMLInput('x'.repeat(MAX_HTML_INPUT_BYTES + 1)), HTMLInputLimitError);
});

test('bounded HTML policy rejects deeply nested tags before DOM selection', () => {
  const hostile = '<div>'.repeat(MAX_HTML_NESTING_DEPTH + 1) + 'x' + '</div>'.repeat(MAX_HTML_NESTING_DEPTH + 1);
  assert.throws(() => assertBoundedHTMLInput(hostile), HTMLInputLimitError);
});

test('bounded HTML policy rejects wide documents with excessive elements', () => {
  const hostile = '<i></i>'.repeat(MAX_HTML_ELEMENT_COUNT + 1);
  assert.throws(() => assertBoundedHTMLInput(hostile), HTMLInputLimitError);
});

test('hostile depth and breadth stop within a constrained child process', () => {
  const script = `
    import { assertBoundedHTMLInput } from './dist/utils/BoundedHTMLInput.js';
    for (const input of [
      '<section>'.repeat(5000) + 'x' + '</section>'.repeat(5000),
      '<i></i>'.repeat(40000)
    ]) {
      try { assertBoundedHTMLInput(input); process.exitCode = 2; }
      catch (error) {
        if (error.name !== 'HTMLInputLimitError') process.exitCode = 3;
      }
    }
    console.log('bounded hostile fixtures rejected');
  `;
  const result = spawnSync(process.execPath, ['--max-old-space-size=64', '--input-type=module', '-e', script], {
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 1024 * 1024
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bounded hostile fixtures rejected/);
});
