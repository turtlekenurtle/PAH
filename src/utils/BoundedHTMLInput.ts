import { Parser } from 'htmlparser2';

export const MAX_HTML_INPUT_BYTES = 256 * 1024;
export const MAX_HTML_ELEMENT_COUNT = 1024;
export const MAX_HTML_NESTING_DEPTH = 128;

export class HTMLInputLimitError extends Error {
  constructor() {
    super('HTML input exceeds local processing limits');
    this.name = 'HTMLInputLimitError';
  }
}

/**
 * Reject oversized or structurally hostile HTML before a DOM implementation
 * performs selector traversal. The SAX parser stops at the first exceeded
 * structural limit and does not retain a DOM tree.
 */
export function assertBoundedHTMLInput(value: unknown): asserts value is string {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > MAX_HTML_INPUT_BYTES) {
    throw new HTMLInputLimitError();
  }

  let elementCount = 0;
  const openElements: string[] = [];
  const parser = new Parser({
    onopentag(name) {
      elementCount++;
      if (elementCount > MAX_HTML_ELEMENT_COUNT) throw new HTMLInputLimitError();
      openElements.push(name);
      if (openElements.length > MAX_HTML_NESTING_DEPTH) throw new HTMLInputLimitError();
    },
    onclosetag(name) {
      const index = openElements.lastIndexOf(name);
      if (index >= 0) openElements.length = index;
    }
  }, { decodeEntities: false, recognizeSelfClosing: true });
  parser.end(value);
}
