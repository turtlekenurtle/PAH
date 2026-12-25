export type AccountConnectionState =
  | 'not_connected'
  | 'verifying'
  | 'connected'
  | 'expired'
  | 'insufficient_permissions'
  | 'unavailable';

export interface AccountConnectionStatus {
  state: AccountConnectionState;
  checkedAt: string | null;
  expiresAt: string | null;
}

export interface CredentialVerificationResult {
  authorized: boolean;
  failureState?: 'expired' | 'insufficient_permissions';
  expiresAt?: string | null;
}

/**
 * Exposes account status and callback-scoped access to a protected
 * credential. Credential material is never included in status values.
 */
export interface AccountConnectionProvider {
  getStatus(): AccountConnectionStatus;
  connect(signal?: AbortSignal): Promise<AccountConnectionStatus>;
  withAuthorizedCredential<T>(
    operation: (credential: string) => Promise<T>
  ): Promise<T>;
}

export interface ProtectedCredentialProviderOptions {
  readCredential: () => string | undefined | Promise<string | undefined>;
  verifyCredential: (
    credential: string,
    signal?: AbortSignal
  ) => Promise<CredentialVerificationResult>;
  now?: () => number;
}

export class ProtectedCredentialAccountProvider
implements AccountConnectionProvider {
  #options: ProtectedCredentialProviderOptions;
  #status: AccountConnectionStatus = {
    state: 'not_connected',
    checkedAt: null,
    expiresAt: null
  };
  #pending: Promise<AccountConnectionStatus> | null = null;

  constructor(options: ProtectedCredentialProviderOptions) {
    this.#options = options;
  }

  getStatus(): AccountConnectionStatus {
    if (
      this.#status.state === 'connected' &&
      this.#status.expiresAt &&
      Date.parse(this.#status.expiresAt) <= this.#now()
    ) {
      this.#status = {
        ...this.#status,
        state: 'expired'
      };
    }
    return { ...this.#status };
  }

  async connect(signal?: AbortSignal): Promise<AccountConnectionStatus> {
    if (this.#pending) {
      return this.#pending;
    }

    this.#status = {
      state: 'verifying',
      checkedAt: null,
      expiresAt: null
    };
    this.#pending = this.#verify(signal);
    try {
      return await this.#pending;
    }
    finally {
      this.#pending = null;
    }
  }

  async withAuthorizedCredential<T>(
    operation: (credential: string) => Promise<T>
  ): Promise<T> {
    const status = this.getStatus();
    if (status.state !== 'connected') {
      throw new Error('Account connection is not verified');
    }

    const credential = await this.#options.readCredential();
    if (!credential) {
      this.#status = {
        ...status,
        state: 'expired'
      };
      throw new Error('Protected account credential is unavailable');
    }

    return operation(credential);
  }

  async #verify(signal?: AbortSignal): Promise<AccountConnectionStatus> {
    const checkedAt = new Date(this.#now()).toISOString();
    try {
      if (signal?.aborted) {
        return this.#setStatus('unavailable', checkedAt, null);
      }

      const credential = await this.#options.readCredential();
      if (!credential) {
        return this.#setStatus('not_connected', checkedAt, null);
      }

      const result = await this.#options.verifyCredential(
        credential,
        signal
      );

      let expiresAt: string | null = null;
      if (result.expiresAt) {
        const expiry = Date.parse(result.expiresAt);
        if (!Number.isFinite(expiry)) {
          return this.#setStatus('unavailable', checkedAt, null);
        }
        expiresAt = new Date(expiry).toISOString();
        if (expiry <= this.#now()) {
          return this.#setStatus('expired', checkedAt, expiresAt);
        }
      }

      return this.#setStatus(
        result.authorized ? 'connected' : result.failureState ?? 'expired',
        checkedAt,
        expiresAt
      );
    }
    catch {
      return this.#setStatus('unavailable', checkedAt, null);
    }
  }

  #setStatus(
    state: AccountConnectionState,
    checkedAt: string,
    expiresAt: string | null
  ): AccountConnectionStatus {
    this.#status = { state, checkedAt, expiresAt };
    return { ...this.#status };
  }

  #now() {
    return this.#options.now?.() ?? Date.now();
  }
}
