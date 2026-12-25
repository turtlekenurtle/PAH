import {
  escapeArchiveHTML,
  isLocalContentURL
} from './ArchiveURLPolicy.js';

/**
 * Construct trusted HTML captions for LightGallery.
 *
 * Archived titles and URLs must never be
 * interpolated directly into gallery HTML.
 *
 * Invalid navigation URLs degrade to plain
 * text captions.
 */
export function createGalleryCaption(
  title: unknown,
  sourceURL?: unknown
): string | undefined {
  if (
    typeof title !== 'string' ||
    title.trim().length === 0
  ) {
    return undefined;
  }

  const safeTitle = escapeArchiveHTML(title);

  if (!isLocalContentURL(sourceURL)) {
    return `<h4>${safeTitle}</h4>`;
  }

  const safeURL = escapeArchiveHTML(sourceURL);

  return (
    '<h4>' +
    '<a class="media-gallery__source-link" ' +
    `href="${safeURL}">` +
    safeTitle +
    '</a></h4>'
  );
}
