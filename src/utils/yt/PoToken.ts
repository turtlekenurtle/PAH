import { type Dispatcher } from 'undici';
export interface POTokenMinterWrapper {
  pot: (identifier: string) => Promise<string>;
  dispose: () => void;
}
export interface CreatePoTokenMinterOptions { proxyAgent?: Dispatcher; }
export class PoTokenMinter {
  static createInstance(_options: CreatePoTokenMinterOptions): POTokenMinterWrapper {
    return {
      pot: () => Promise.reject(new Error('Security policy: remote PO interpreter disabled')),
      dispose: () => undefined
    };
  }
}
