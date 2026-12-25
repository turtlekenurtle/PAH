import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getDefaultBrowseSettings,
  getBrowseSettingOptions,
  validateBrowseSettings,
  normalizeStoredBrowseSettings
} from '../src/utils/BrowseSettingsPolicy.ts';

function valid(overrides = {}) {
  return {
    ...getDefaultBrowseSettings(),
    ...overrides
  };
}

test('settings: valid defaults', () => {
  assert.deepEqual(
    validateBrowseSettings(valid()),
    valid()
  );
});

test('settings: preserve all supported themes', () => {
  const options = getBrowseSettingOptions();

  assert.equal(options.themes.length, 26);

  for (const theme of options.themes) {
    assert.equal(
      validateBrowseSettings(
        valid({ theme: theme.value })
      ).theme,
      theme.value
    );
  }
});

test('settings: preserve supported list sizes', () => {
  for (const size of [10, 20, 30, 50]) {
    assert.ok(validateBrowseSettings(
      valid({ listItemsPerPage: size })
    ));
  }
});

test('settings: preserve supported gallery sizes', () => {
  for (const size of [50, 100, 150, 200]) {
    assert.ok(validateBrowseSettings(
      valid({ galleryItemsPerPage: size })
    ));
  }
});

test('settings: preserve supported content widths', () => {
  for (const width of [
    'Narrower',
    'Standard',
    'Wider'
  ]) {
    assert.ok(validateBrowseSettings(
      valid({ maxContentWidth: width })
    ));
  }
});

const invalidValues = [
  ['theme', 'unknown'],
  ['theme', ''],
  ['theme', '../outside'],
  ['theme', 'https://example.com'],
  ['theme', null],
  ['theme', 123],
  ['theme', ['default']],
  ['listItemsPerPage', 0],
  ['listItemsPerPage', -1],
  ['listItemsPerPage', 1.5],
  ['listItemsPerPage', 1000000],
  ['listItemsPerPage', Infinity],
  ['listItemsPerPage', NaN],
  ['listItemsPerPage', '20'],
  ['listItemsPerPage', true],
  ['galleryItemsPerPage', 0],
  ['galleryItemsPerPage', -100],
  ['galleryItemsPerPage', 1000000],
  ['galleryItemsPerPage', 100.5],
  ['galleryItemsPerPage', Infinity],
  ['galleryItemsPerPage', '100'],
  ['maxContentWidth', 'invalid'],
  ['maxContentWidth', ''],
  ['maxContentWidth', null],
  ['maxContentWidth', ['Standard']]
];

for (const [key, value] of invalidValues) {
  test(
    `settings: reject ${key}=${String(value)}`,
    () => {
      assert.equal(
        validateBrowseSettings(
          valid({ [key]: value })
        ),
        null
      );
    }
  );
}

for (const value of [
  null,
  undefined,
  [],
  '',
  123,
  true
]) {
  test(
    `settings: reject invalid object ${String(value)}`,
    () => {
      assert.equal(
        validateBrowseSettings(value),
        null
      );
    }
  );
}

test('settings: reject missing fields', () => {
  for (const key of Object.keys(valid())) {
    const settings = valid();

    delete settings[key];

    assert.equal(
      validateBrowseSettings(settings),
      null
    );
  }
});

test('settings: reject unexpected fields', () => {
  assert.equal(
    validateBrowseSettings(
      valid({ unexpected: true })
    ),
    null
  );
});

test('settings: reject inherited preferences', () => {
  assert.equal(
    validateBrowseSettings(
      Object.create(valid())
    ),
    null
  );
});

test('settings: reject prototype-related field', () => {
  const settings = JSON.parse(
    JSON.stringify(valid()).replace(
      /}$/,
      ',"__proto__":{"unexpected":true}}'
    )
  );

  assert.equal(
    validateBrowseSettings(settings),
    null
  );
});

test('settings: reject accessor without invoking it', () => {
  const settings = valid();

  Object.defineProperty(settings, 'theme', {
    enumerable: true,
    get() {
      throw new Error('Getter must not execute');
    }
  });

  assert.equal(
    validateBrowseSettings(settings),
    null
  );
});

test('settings: validated result is independent', () => {
  const original = valid();
  const result = validateBrowseSettings(original);

  result.theme = 'darkly';

  assert.equal(original.theme, 'default');
});

test('settings: recover missing stored settings', () => {
  assert.deepEqual(
    normalizeStoredBrowseSettings(null),
    valid()
  );
});

test('settings: recover partially invalid settings', () => {
  assert.deepEqual(
    normalizeStoredBrowseSettings({
      theme: 'darkly',
      listItemsPerPage: 1000000,
      galleryItemsPerPage: 150,
      maxContentWidth: 'invalid'
    }),
    valid({
      theme: 'darkly',
      galleryItemsPerPage: 150
    })
  );
});

test('settings: preserve valid partial preferences', () => {
  assert.deepEqual(
    normalizeStoredBrowseSettings({
      theme: 'slate'
    }),
    valid({ theme: 'slate' })
  );
});

test('settings: discard unexpected stored fields', () => {
  assert.deepEqual(
    normalizeStoredBrowseSettings(
      valid({ unexpected: true })
    ),
    valid()
  );
});

test('settings: defaults cannot be modified globally', () => {
  const defaults = getDefaultBrowseSettings();

  defaults.theme = 'invalid';

  assert.equal(
    getDefaultBrowseSettings().theme,
    'default'
  );
});

test('settings: options cannot be modified globally', () => {
  const options = getBrowseSettingOptions();

  options.themes[0].value = 'invalid';
  options.themes[0].stylesheets[0] = 'invalid';
  options.listItemsPerPage.push(1000000);
  options.galleryItemsPerPage.push(1000000);
  options.maxContentWidth.push('invalid');

  const fresh = getBrowseSettingOptions();

  assert.equal(fresh.themes[0].value, 'default');

  assert.equal(
    fresh.themes[0].stylesheets[0],
    '/themes/bootstrap/default/css/bootstrap.min.css'
  );

  assert.deepEqual(
    fresh.listItemsPerPage,
    [10, 20, 30, 50]
  );

  assert.deepEqual(
    fresh.galleryItemsPerPage,
    [50, 100, 150, 200]
  );

  assert.deepEqual(
    fresh.maxContentWidth,
    ['Narrower', 'Standard', 'Wider']
  );
});
