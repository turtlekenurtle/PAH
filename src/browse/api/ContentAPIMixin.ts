import { parseFragment, serialize } from 'parse5';
import { type APIConstructor } from ".";
import { type Product, type Post } from "../../entities";
import { type GetContentContext, type ContentListSortBy, type ContentType, type GetContentListParams, type GetCollectionListParams, type CollectionListSortBy, type GetPostTagListParams } from "../types/Content.js";
import RawDataExtractor from '../web/utils/RawDataExtractor.js';
import { URLHelper } from '../../utils/index.js';
import { assertBoundedHTMLInput, HTMLInputLimitError } from '../../utils/BoundedHTMLInput.js';
import {
  isSafeArchiveIdentifier,
  isLocalMediaURL,
  isLocalContentURL
} from '../../utils/ArchiveURLPolicy.js';

const DEFAULT_CONTENT_LIST_SIZE = 10;
const DEFAULT_CONTENT_LIST_SORT_BY: ContentListSortBy = 'a-z';

const DEFAULT_COLLECTION_LIST_SIZE = 10;
const DEFAULT_COLLECTION_LIST_SORT_BY: CollectionListSortBy = 'a-z';

type HTMLAttribute = { name: string; value: string };
type HTMLNode = {
  nodeName: string;
  tagName?: string;
  attrs?: HTMLAttribute[];
  childNodes?: HTMLNode[];
  parentNode?: any;
  content?: HTMLParent;
};
type HTMLParent = HTMLNode & { childNodes: HTMLNode[] };
type HTMLElement = HTMLNode & { tagName: string; attrs: HTMLAttribute[]; childNodes: HTMLNode[]; parentNode: HTMLParent | null };

function isElement(node: HTMLNode): node is HTMLElement {
  return typeof node.tagName === 'string' && Array.isArray(node.attrs) && Array.isArray(node.childNodes);
}

function *walkElements(root: any): Generator<HTMLElement> {
  const pending: any[] = [...root.childNodes].reverse();
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (isElement(node)) {
      yield node;
    }
    if (node.childNodes) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) {
        pending.push(node.childNodes[index]);
      }
    }
    if ('content' in node && node.content) {
      for (let index = node.content.childNodes.length - 1; index >= 0; index--) {
        pending.push(node.content.childNodes[index]);
      }
    }
  }
}

function getAttribute(element: HTMLElement, name: string) {
  return element.attrs.find(attribute => attribute.name === name)?.value;
}

function setAttribute(element: HTMLElement, name: string, value: string) {
  const attribute = element.attrs.find(item => item.name === name);
  if (attribute) {
    attribute.value = value;
  }
  else {
    element.attrs.push({name, value});
  }
}

function removeAttribute(element: HTMLElement, name: string) {
  element.attrs = element.attrs.filter(attribute => attribute.name !== name);
}

function hasAncestor(element: HTMLElement, tagName: string) {
  let parent = element.parentNode;
  while (parent && 'tagName' in parent) {
    if (parent.tagName === tagName) {
      return true;
    }
    parent = parent.parentNode;
  }
  return false;
}

function wrapImage(element: HTMLElement, src: string) {
  const parent = element.parentNode;
  if (!parent) {
    return false;
  }
  const index = parent.childNodes.indexOf(element);
  if (index < 0) {
    return false;
  }

  const wrapperFragment = parseFragment(
    '<span class="post-card__inline-media-wrapper"><a class="lightgallery-item"></a></span>'
  );
  const wrapperNode = wrapperFragment.childNodes[0];
  if (!wrapperNode || !isElement(wrapperNode)) {
    return false;
  }
  const wrapper = wrapperNode;
  const anchorNode = wrapper.childNodes.find(node => isElement(node) && node.tagName === 'a');
  if (!anchorNode || !isElement(anchorNode)) {
    return false;
  }
  const anchor = anchorNode;
  setAttribute(anchor, 'href', src);

  wrapperFragment.childNodes.splice(0, 1);
  wrapper.parentNode = parent;
  anchor.childNodes.push(element);
  element.parentNode = anchor;
  parent.childNodes.splice(index, 1, wrapper);
  return true;
}

export function ContentAPIMixin<TBase extends APIConstructor>(Base: TBase) {
  return class ContentAPI extends Base {
    getContentList<T extends ContentType>(params: GetContentListParams<T>) {
      const { sortBy = DEFAULT_CONTENT_LIST_SORT_BY, limit = DEFAULT_CONTENT_LIST_SIZE, offset = 0 } = params;
      const list = this.db.getContentList({
        ...params,
        sortBy,
        limit,
        offset,
      });
      for (const item of list.items) {
        switch (item.type) {
          case 'post':
            this.#processPostContentElements(item);
            break;
          case 'product': {
            const description = RawDataExtractor.getProductRichTextDescription(item);
            item.description = description ? this.sanitizeHTML(description) : null;
            break;
          }
        }
      }
      return list;
    }

    getPost(id: string) {
      const post = this.db.getContent(id, 'post');
      if (post) {
        this.#processPostContentElements(post);
      }
      return post;
    }

    getProduct(id: string) {
      const product = this.db.getContent(id, 'product');

      if (product) {
        const description =
          RawDataExtractor.getProductRichTextDescription(product);

        product.description = description
          ? this.sanitizeHTML(description)
          : null;
      }

      return product;
    }

    getPreviousNextContent<T extends ContentType>(content: Post | Product, context: GetContentContext<T>) {
      return this.db.getPreviousNextContent(content, context);
    }

    getCollection(id: string) {
      return this.db.getCollection(id);
    }

    getCollectionList(params: GetCollectionListParams) {
      const {
        search = '',
        sortBy = DEFAULT_COLLECTION_LIST_SORT_BY,
        limit = DEFAULT_COLLECTION_LIST_SIZE,
        offset = 0
      } = params;
      return this.db.getCollectionList({
        campaign: params.campaign,
        search,
        sortBy,
        limit,
        offset
      });
    }

    getPostTagList(params: GetPostTagListParams) {
      return this.db.getPostTagList({
        campaign: params.campaign,
      });
    }

    /**
     * Resolve archive references, sanitize untrusted
     * HTML, then reconstruct trusted gallery markup.
     */
    #processPostContentElements(post: Post) {
      const html = post.content || '';

      if (!html) {
        post.content = '';
        return;
      }

      try {
        assertBoundedHTMLInput(html);
      }
      catch (error) {
        if (error instanceof HTMLInputLimitError) {
          post.content = '<p>Post content omitted because it exceeded local processing limits.</p>';
          return;
        }
        throw error;
      }

      const downloadedImages = new Set(
        post.images
          .filter(image =>
            isSafeArchiveIdentifier(image.id) &&
            typeof image.downloaded?.path === 'string' &&
            image.downloaded.path.trim().length > 0
          )
          .map(image => image.id)
      );

      // Parse archived HTML as a fragment.
      const fragment = parseFragment(html);

      // Resolve known downloaded image references.
      for (const image of walkElements(fragment)) {
        if (image.tagName !== 'img') {
          continue;
        }
        const id = getAttribute(image, 'data-media-id');

        if (
          isSafeArchiveIdentifier(id) &&
          downloadedImages.has(id)
        ) {
          const src = `/media/${id}`;

          if (isLocalMediaURL(src)) {
            setAttribute(image, 'src', src);
          }
        }
      }

      this.#processInlineAttachments(fragment, post);
      this.#processInlineLinks(fragment);

      // Remove all untrusted gallery instructions,
      // classes and active content before reconstruction.
      const sanitized = this.sanitizeHTML(serialize(fragment));
      const safe = parseFragment(sanitized);

      const inlinedIds = new Set<string>();

      for (const image of [...walkElements(safe)]) {
        if (image.tagName !== 'img') {
          continue;
        }
        const src = getAttribute(image, 'src');

        if (!isLocalMediaURL(src)) {
          continue;
        }

        const id = src.slice('/media/'.length);

        if (!downloadedImages.has(id)) {
          continue;
        }

        // Do not create nested anchors or override
        // an existing explicit hyperlink.
        if (hasAncestor(image, 'a')) {
          continue;
        }

        if (wrapImage(image, src)) {
          inlinedIds.add(id);
        }
      }

      post.content = serialize(safe);

      // Remove only successfully reconstructed images
      // from the separate media grid.
      if (inlinedIds.size > 0) {
        post.images = post.images.filter(
          image => !inlinedIds.has(image.id)
        );
      }
    }

    /**
     * Rewrite verified downloaded attachments to
     * approved local media endpoints.
     */
    #processInlineAttachments(
      fragment: any,
      post: Post
    ) {
      for (const link of walkElements(fragment)) {
        if (link.tagName !== 'a') {
          continue;
        }
        const href = getAttribute(link, 'href') || '';

        let url: URL;

        try {
          url = new URL(href);
        }
        catch {
          continue;
        }

        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.port ||
          url.searchParams.getAll('h').length !== 1 ||
          url.searchParams.getAll('m').length !== 1
        ) {
          continue;
        }

        const result = URLHelper.isAttachmentLink(href);

        if (!result.validated) {
          continue;
        }

        const { ownerId, mediaId } = result;

        if (
          !isSafeArchiveIdentifier(ownerId) ||
          !isSafeArchiveIdentifier(mediaId) ||
          !isSafeArchiveIdentifier(post.id)
        ) {
          return;
        }

        let downloadedPath: string | null | undefined;
        let localURL: string;

        if (post.id === ownerId) {
          downloadedPath = post.attachments.find(
            attachment => attachment.id === mediaId
          )?.downloaded?.path;

          localURL = `/media/${mediaId}`;
        }
        else {
          downloadedPath = post.linkedAttachments?.find(
            attachment =>
              attachment.postId === ownerId &&
              attachment.mediaId === mediaId &&
              attachment.downloadable?.id === mediaId
          )?.downloadable?.downloaded?.path;

          localURL =
            `/media/${mediaId}?lapid=${post.id}`;
        }

        if (
          typeof downloadedPath === 'string' &&
          downloadedPath.trim().length > 0 &&
          isLocalMediaURL(localURL)
        ) {
          setAttribute(link, 'href', localURL);
          removeAttribute(link, 'target');
        }
      }
    }

    /**
     * Rewrite Patreon post links only when the
     * referenced post exists in the local archive.
     */
    #processInlineLinks(fragment: any) {
      for (const link of walkElements(fragment)) {
        if (link.tagName !== 'a') {
          continue;
        }
        const href = getAttribute(link, 'href') || '';

        if (!URLHelper.isPatreonURL(href)) {
          continue;
        }

        let analysis;

        try {
          const url = new URL(href);

          if (
            url.username ||
            url.password ||
            url.port
          ) {
            continue;
          }

          analysis = URLHelper.analyzeURL(href);
        }
        catch {
          this.log(
            'warn',
            'Unable to analyze archived inline link'
          );
          continue;
        }

        if (
          analysis?.type !== 'post' ||
          !isSafeArchiveIdentifier(analysis.postId)
        ) {
          continue;
        }

        const localURL = `/posts/${analysis.postId}`;

        if (
          isLocalContentURL(localURL) &&
          this.db.checkContentExists(
            analysis.postId,
            'post'
          )
        ) {
          setAttribute(link, 'href', localURL);
          removeAttribute(link, 'target');
        }
      }
    }
  }
}
