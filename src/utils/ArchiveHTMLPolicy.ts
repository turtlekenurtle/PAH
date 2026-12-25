import sanitizeHtml from 'sanitize-html';

import {
  isLocalMediaURL,
  isLocalContentURL,
  isExternalHyperlink
} from './ArchiveURLPolicy.js';

/**
 * Archived HTML is untrusted content.
 *
 * This policy permits passive document formatting
 * and explicitly approved archive resources.
 *
 * It does not permit active embedded applications.
 */

const ALLOWED_TAGS = [
  'address',
  'article',
  'aside',
  'section',
  'header',
  'footer',
  'div',
  'span',
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'code',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'small',
  'mark',
  'sub',
  'sup',
  'abbr',
  'cite',
  'kbd',
  'samp',
  'var',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'figure',
  'figcaption',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'a',
  'img'
];

function safeDimension(
  value: string | undefined
): string | undefined {
  if (
    typeof value !== 'string' ||
    !/^[1-9][0-9]{0,3}$/.test(value)
  ) {
    return undefined;
  }

  const number = Number(value);

  return number <= 4096
    ? String(number)
    : undefined;
}

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,

  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    img: [
      'src',
      'alt',
      'title',
      'width',
      'height',
      'loading'
    ],
    abbr: ['title']
  },

  allowedSchemes: ['http', 'https'],

  allowedSchemesByTag: {
    img: []
  },

  allowedSchemesAppliedToAttributes: [
    'href',
    'src'
  ],

  allowProtocolRelative: false,

  allowVulnerableTags: false,

  disallowedTagsMode: 'discard',

  parseStyleAttributes: false,

  nonTextTags: [
    'script',
    'style',
    'textarea',
    'option',
    'noscript',
    'iframe',
    'object',
    'embed',
    'svg',
    'math',
    'template'
  ],

  transformTags: {
    a: (_tagName, attributes): sanitizeHtml.Tag => {
      const href = attributes.href;

      if (typeof href !== 'string') {
        return {
          tagName: 'span',
          attribs: {}
        };
      }

      const localMedia = isLocalMediaURL(href);
      const localContent = isLocalContentURL(href);
      const external = isExternalHyperlink(href);

      if (localMedia || localContent) {
        return {
          tagName: 'a',
          attribs: { href }
        };
      }

      if (external) {
        return {
          tagName: 'a',
          attribs: {
            href,
            target: '_blank',
            rel: 'noopener noreferrer'
          }
        };
      }

      return {
        tagName: 'span',
        attribs: {}
      };
    },

    img: (_tagName, attributes): sanitizeHtml.Tag => {
      if (!isLocalMediaURL(attributes.src)) {
        return {
          tagName: 'span',
          attribs: {},
          text: '[Image not stored locally]'
        };
      }

      const safe: Record<string, string> = {
        src: attributes.src,
        alt: attributes.alt || '',
        loading: 'lazy'
      };

      if (attributes.title) {
        safe.title = attributes.title;
      }

      const width = safeDimension(attributes.width);
      const height = safeDimension(attributes.height);

      if (width) {
        safe.width = width;
      }

      if (height) {
        safe.height = height;
      }

      return {
        tagName: 'img',
        attribs: safe
      };
    }
  }
};

/**
 * Sanitize archived HTML before delivering it
 * to the local archive frontend.
 */
export function sanitizeArchiveHTML(
  html: unknown
): string {
  if (
    typeof html !== 'string' ||
    html.length === 0
  ) {
    return '';
  }

  return sanitizeHtml(html, OPTIONS);
}
