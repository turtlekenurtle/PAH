export const MAX_PAGE_SIZE = 200;

export const MAX_PAGINATION_OFFSET = 10_000_000;

export interface PaginationParams {
  limit: number;
  offset: number;
}

export class PaginationPolicyError extends Error {
  constructor() {
    super('Invalid pagination parameters');
    this.name = 'PaginationPolicyError';
  }
}

function reject(): never {
  throw new PaginationPolicyError();
}

function parsePositiveInteger(
  value: string
): number {
  if (
    value.length === 0 ||
    value.length > 16 ||
    !/^[1-9][0-9]*$/.test(value)
  ) {
    return reject();
  }

  const number = Number(value);

  if (
    !Number.isSafeInteger(number) ||
    number < 1
  ) {
    return reject();
  }

  return number;
}

function getSingleParameter(
  params: URLSearchParams,
  name: string
): string | undefined {
  const values = params.getAll(name);

  if (values.length > 1) {
    return reject();
  }

  return values.length === 1
    ? values[0]
    : undefined;
}

/**
 * Validate pagination before database access.
 *
 * Missing parameters use safe defaults.
 * Explicit invalid parameters fail closed.
 *
 * Compatible with Node.js and browser runtimes.
 */
export function validatePagination(
  params: URLSearchParams,
  defaultItemsPerPage: number
): PaginationParams {
  if (
    !Number.isSafeInteger(defaultItemsPerPage) ||
    defaultItemsPerPage < 1 ||
    defaultItemsPerPage > MAX_PAGE_SIZE
  ) {
    return reject();
  }

  const rawPage = getSingleParameter(params, 'p');

  const rawLimit = getSingleParameter(params, 'n');

  const page = rawPage === undefined
    ? 1
    : parsePositiveInteger(rawPage);

  const limit = rawLimit === undefined
    ? defaultItemsPerPage
    : parsePositiveInteger(rawLimit);

  if (limit > MAX_PAGE_SIZE) {
    return reject();
  }

  const offset = (page - 1) * limit;

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > MAX_PAGINATION_OFFSET
  ) {
    return reject();
  }

  return {
    limit,
    offset
  };
}
