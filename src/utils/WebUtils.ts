import {
  validatePagination,
  PaginationPolicyError,
  MAX_PAGE_SIZE,
  MAX_PAGINATION_OFFSET
} from './PaginationPolicy.js';

export default class WebUtils {

  static getPaginationParams(
    url: string,
    defaultItemsPerPage: number
  ) {
    const urlObj = new URL(url);

    return validatePagination(
      urlObj.searchParams,
      defaultItemsPerPage
    );
  }

  static getBrowserPage(
    params: URLSearchParams,
    itemsPerPage: number
  ): number {
    const query = new URLSearchParams(params);

    // Browser page size comes from validated settings.
    query.delete('n');

    try {
      const { limit, offset } = validatePagination(
        query,
        itemsPerPage
      );

      return Math.floor(offset / limit) + 1;
    }
    catch (error) {
      if (error instanceof PaginationPolicyError) {
        return 1;
      }

      throw error;
    }
  }

  static getMaximumBrowserPage(
    itemsPerPage: number
  ): number {
    if (
      !Number.isSafeInteger(itemsPerPage) ||
      itemsPerPage < 1 ||
      itemsPerPage > MAX_PAGE_SIZE
    ) {
      return 1;
    }

    return Math.floor(
      MAX_PAGINATION_OFFSET / itemsPerPage
    ) + 1;
  }
}
