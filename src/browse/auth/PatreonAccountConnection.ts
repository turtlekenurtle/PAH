import Downloader from '../../downloaders/Downloader.js';
import { FetcherError } from '../../utils/Fetcher.js';
import { readConfiguredCookie } from '../../utils/PrivateCookie.js';
import URLHelper from '../../utils/URLHelper.js';
import {
  ProtectedCredentialAccountProvider
} from './AccountConnectionProvider.js';

/**
 * Verify only the currently configured protected credential. This does not
 * launch a browser, collect browser cookies, or persist credential material.
 */
export function createPatreonAccountConnection() {
  return new ProtectedCredentialAccountProvider({
    readCredential: readConfiguredCookie,
    verifyCredential: async (credential, signal) => {
      const requestSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000);
      const downloader = await Downloader.getInstance(
        'https://www.patreon.com/posts/1',
        { cookie: credential }
      );

      try {
        const { json } = await downloader.getFetcher().get({
          url: URLHelper.constructCurrentUserAPIURL(),
          type: 'json',
          maxRetries: 0,
          signal: requestSignal
        });

        const id = json?.data?.id;
        if (json?.data?.type !== 'user' || typeof id !== 'string' || !id.trim()) {
          throw new Error('Patreon identity response was incomplete');
        }
        return { authorized: true, expiresAt: null };
      }
      catch (error) {
        if (
          error instanceof FetcherError &&
          /^401 -/.test(error.message)
        ) {
          return {
            authorized: false,
            failureState: 'expired',
            expiresAt: null
          };
        }
        if (error instanceof FetcherError && /^403 -/.test(error.message)) {
          return { authorized: false, failureState: 'insufficient_permissions', expiresAt: null };
        }
        throw new Error('Account verification request failed');
      }
    }
  });
}
