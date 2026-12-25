import type {
  BrowseSettings,
  BrowseSettingOptions,
  BrowseTheme
} from '../browse/types/Settings.js';

const THEME_NAMES = [
  'brite',
  'cerulean',
  'cosmo',
  'cyborg',
  'darkly',
  'flatly',
  'litera',
  'lumen',
  'lux',
  'materia',
  'minty',
  'morph',
  'pulse',
  'quartz',
  'sandstone',
  'simplex',
  'sketchy',
  'slate',
  'solar',
  'spacelab',
  'superhero',
  'united',
  'vapor',
  'yeti',
  'zephyr'
] as const;

const THEMES: BrowseTheme[] = [
  {
    name: 'Default',
    value: 'default',
    stylesheets: [
      '/themes/bootstrap/default/css/bootstrap.min.css'
    ]
  },
  ...THEME_NAMES.map(name => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    value: name,
    stylesheets: [
      `/themes/bootswatch/${name}/bootstrap.min.css`
    ]
  }))
];

const VALID_THEMES = new Set(
  THEMES.map(theme => theme.value)
);

const LIST_SIZES = [10, 20, 30, 50];

const GALLERY_SIZES = [50, 100, 150, 200];

const CONTENT_WIDTHS = [
  'Narrower',
  'Standard',
  'Wider'
] as const;

const SETTINGS_KEYS = [
  'theme',
  'listItemsPerPage',
  'galleryItemsPerPage',
  'maxContentWidth'
] as const;

const DEFAULT_SETTINGS: Readonly<BrowseSettings> =
  Object.freeze({
    theme: 'default',
    listItemsPerPage: 20,
    galleryItemsPerPage: 100,
    maxContentWidth: 'Standard'
  });

export function getDefaultBrowseSettings(): BrowseSettings {
  return { ...DEFAULT_SETTINGS };
}

export function getBrowseSettingOptions(): BrowseSettingOptions {
  return {
    themes: THEMES.map(theme => ({
      ...theme,
      stylesheets: [...theme.stylesheets]
    })),
    listItemsPerPage: [...LIST_SIZES],
    galleryItemsPerPage: [...GALLERY_SIZES],
    maxContentWidth: [...CONTENT_WIDTHS]
  };
}

function isPlainRecord(
  value: unknown
): value is Record<string, unknown> {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return prototype === Object.prototype ||
    prototype === null;
}

function ownValue(
  record: Record<string, unknown>,
  key: string
): unknown {
  const descriptor =
    Object.getOwnPropertyDescriptor(record, key);

  return descriptor && 'value' in descriptor
    ? descriptor.value
    : undefined;
}

function isTheme(value: unknown): value is string {
  return typeof value === 'string' &&
    VALID_THEMES.has(value);
}

function isListSize(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    LIST_SIZES.includes(value);
}

function isGallerySize(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    GALLERY_SIZES.includes(value);
}

function isContentWidth(
  value: unknown
): value is BrowseSettings['maxContentWidth'] {
  return value === 'Narrower' ||
    value === 'Standard' ||
    value === 'Wider';
}

/**
 * Strict validation for new settings.
 * Reject incomplete, unsupported or unexpected values.
 * Return a fresh object containing only approved fields.
 */
export function validateBrowseSettings(
  value: unknown
): BrowseSettings | null {
  if (!isPlainRecord(value)) {
    return null;
  }

  const keys = Reflect.ownKeys(value);

  if (
    keys.length !== SETTINGS_KEYS.length ||
    !SETTINGS_KEYS.every(key =>
      Object.prototype.hasOwnProperty.call(value, key)
    )
  ) {
    return null;
  }

  const theme = ownValue(value, 'theme');
  const list = ownValue(value, 'listItemsPerPage');
  const gallery = ownValue(value, 'galleryItemsPerPage');
  const width = ownValue(value, 'maxContentWidth');

  if (
    !isTheme(theme) ||
    !isListSize(list) ||
    !isGallerySize(gallery) ||
    !isContentWidth(width)
  ) {
    return null;
  }

  return {
    theme,
    listItemsPerPage: list,
    galleryItemsPerPage: gallery,
    maxContentWidth: width
  };
}

/**
 * Recover previously stored settings.
 * Preserve valid preferences and replace invalid
 * or missing values with safe defaults.
 */
export function normalizeStoredBrowseSettings(
  value: unknown
): BrowseSettings {
  const defaults = getDefaultBrowseSettings();

  if (!isPlainRecord(value)) {
    return defaults;
  }

  const theme = ownValue(value, 'theme');
  const list = ownValue(value, 'listItemsPerPage');
  const gallery = ownValue(value, 'galleryItemsPerPage');
  const width = ownValue(value, 'maxContentWidth');

  return {
    theme: isTheme(theme)
      ? theme
      : defaults.theme,

    listItemsPerPage: isListSize(list)
      ? list
      : defaults.listItemsPerPage,

    galleryItemsPerPage: isGallerySize(gallery)
      ? gallery
      : defaults.galleryItemsPerPage,

    maxContentWidth: isContentWidth(width)
      ? width
      : defaults.maxContentWidth
  };
}
