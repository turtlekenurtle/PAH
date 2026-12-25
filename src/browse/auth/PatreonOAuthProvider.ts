import { randomBytes } from 'node:crypto';
import { constants, openSync, closeSync, fstatSync, readFileSync } from 'node:fs';

const AUTHORIZE_URL = 'https://www.patreon.com/oauth2/authorize';
const TOKEN_URL = 'https://www.patreon.com/api/oauth2/token';
const IDENTITY_URL = 'https://www.patreon.com/api/oauth2/v2/identity';
export const PATREON_OAUTH_REDIRECT_URI = 'http://127.0.0.1:3000/auth/patreon/callback';
export const PATREON_OAUTH_SCOPES = ['identity', 'identity.memberships'] as const;
const STATE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_BYTES = 64 * 1024;

export interface PatreonOAuthClientCredentials {
  clientId: string;
  clientSecret: string;
}

export type PatreonOAuthState =
  | 'not_configured' | 'not_connected' | 'authorization_pending' | 'connected'
  | 'denied' | 'expired' | 'insufficient_permissions' | 'unavailable';
export type PatreonOAuthDiagnosticCode =
  | 'none' | 'invalid_client_configuration' | 'state_invalid' | 'state_expired'
  | 'authorization_denied' | 'authorization_code_missing' | 'token_exchange_rejected'
  | 'redirect_uri_mismatch' | 'access_token_missing' | 'access_token_invalid'
  | 'token_type_missing' | 'token_type_invalid' | 'refresh_token_invalid'
  | 'expires_in_invalid' | 'scope_invalid' | 'scopes_insufficient'
  | 'identity_request_rejected' | 'response_structure_invalid' | 'membership_data_absent'
  | 'membership_parse_failed' | 'network_failure' | 'dns_failure' | 'request_timeout' | 'token_expired';
export type PatreonOAuthDiagnosticStage =
  | 'configuration' | 'state' | 'authorization' | 'token_exchange'
  | 'token_validation' | 'identity' | 'membership' | 'complete';

export type OAuthResponseFieldType = 'absent' | 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';
export type OAuthResponseFieldOutcome = 'not_checked' | 'accepted' | 'optional_absent' | 'assumed_requested' | 'missing' | 'invalid';
export interface OAuthTokenResponseShape {
  access_token: { present: boolean; type: OAuthResponseFieldType; outcome: OAuthResponseFieldOutcome };
  refresh_token: { present: boolean; type: OAuthResponseFieldType; outcome: OAuthResponseFieldOutcome };
  token_type: { present: boolean; type: OAuthResponseFieldType; outcome: OAuthResponseFieldOutcome };
  expires_in: { present: boolean; type: OAuthResponseFieldType; outcome: OAuthResponseFieldOutcome };
  scope: { present: boolean; type: OAuthResponseFieldType; outcome: OAuthResponseFieldOutcome };
}

export interface PatreonOAuthStatus {
  state: PatreonOAuthState;
  checkedAt: string | null;
  expiresAt: string | null;
  membershipVerified: boolean;
  membershipCount: number | null;
  activeMembershipCount: number | null;
  contentAccess: 'unsupported';
  diagnosticCode: PatreonOAuthDiagnosticCode;
  diagnosticStage: PatreonOAuthDiagnosticStage;
  httpStatus: number | null;
  tokenResponseShape: OAuthTokenResponseShape | null;
}

interface PatreonOAuthOptions {
  credentials?: PatreonOAuthClientCredentials;
  now?: () => number;
  fetcher?: typeof fetch;
}

interface OAuthTokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  token_type?: unknown;
}
interface JsonResult { ok: boolean; value?: unknown; }
interface PatreonIdentityResponse {
  data?: {
    id?: string;
    type?: string;
    relationships?: { memberships?: { data?: unknown } };
  };
  included?: unknown;
}

class TransportFailure extends Error {
  constructor(readonly diagnosticCode: 'dns_failure' | 'network_failure' | 'request_timeout') {
    super('OAuth transport failed');
  }
}

/** Read private client credentials without following symlinks or logging values. */
export function readPatreonOAuthClientCredentials(file: string | undefined): PatreonOAuthClientCredentials | undefined {
  if (!file) return undefined;
  let fd: number | undefined;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0 || stat.size < 2 || stat.size > 8192) return undefined;
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) return undefined;
    const parsed = JSON.parse(readFileSync(fd, 'utf8')) as Record<string, unknown>;
    if (
      typeof parsed.clientId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(parsed.clientId) ||
      typeof parsed.clientSecret !== 'string' || parsed.clientSecret.length < 1 || parsed.clientSecret.length > 4096 ||
      // eslint-disable-next-line no-control-regex -- reject credential-file control bytes
      /[\r\n\u0000]/.test(parsed.clientSecret)
    ) return undefined;
    return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
  }
  catch {
    return undefined;
  }
  finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** OAuth code flow; access and refresh tokens are used only inside the callback request. */
export class PatreonOAuthProvider {
  #credentials?: PatreonOAuthClientCredentials;
  #now: () => number;
  #fetch: typeof fetch;
  #pending = new Map<string, number>();
  #expiresAt: number | null = null;
  #status: PatreonOAuthStatus;

  constructor(options: PatreonOAuthOptions = {}) {
    this.#credentials = options.credentials;
    this.#now = options.now ?? Date.now;
    this.#fetch = options.fetcher ?? fetch;
    this.#status = this.#baseStatus(this.#credentials ? 'not_connected' : 'not_configured');
  }

  getStatus(): PatreonOAuthStatus {
    if (this.#expiresAt !== null && this.#expiresAt <= this.#now()) {
      this.#expiresAt = null;
      this.#status = this.#result('expired', 'token_expired', 'token_validation');
    }
    return { ...this.#status };
  }

  isConfigured() { return this.#credentials !== undefined; }

  beginAuthorization(): string | null {
    if (!this.#credentials) {
      this.#status = this.#result('not_configured', 'invalid_client_configuration', 'configuration');
      return null;
    }
    this.#expiresAt = null;
    while (this.#pending.size >= 16) this.#pending.delete(this.#pending.keys().next().value!);
    const state = randomBytes(32).toString('base64url');
    this.#pending.set(state, this.#now() + STATE_TTL_MS);
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.#credentials.clientId);
    url.searchParams.set('redirect_uri', PATREON_OAUTH_REDIRECT_URI);
    url.searchParams.set('scope', PATREON_OAUTH_SCOPES.join(' '));
    url.searchParams.set('state', state);
    this.#status = this.#result('authorization_pending', 'none', 'authorization');
    return url.toString();
  }

  async handleCallback(query: { state?: unknown; code?: unknown; error?: unknown }): Promise<PatreonOAuthState> {
    const state = typeof query.state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(query.state) ? query.state : '';
    const expiry = this.#pending.get(state);
    if (!state || expiry === undefined) {
      if (this.#status.state === 'authorization_pending') this.#status = this.#result('unavailable', 'state_invalid', 'state');
      return 'unavailable';
    }
    this.#pending.delete(state);
    if (expiry <= this.#now()) {
      this.#status = this.#result('unavailable', 'state_expired', 'state');
      return this.#status.state;
    }
    if (typeof query.error === 'string') {
      this.#status = this.#result('denied', 'authorization_denied', 'authorization');
      return this.#status.state;
    }
    // eslint-disable-next-line no-control-regex -- reject control bytes in callback parameters
    if (typeof query.code !== 'string' || query.code.length < 1 || query.code.length > 2048 || /[\r\n\u0000]/.test(query.code)) {
      this.#status = this.#result('unavailable', 'authorization_code_missing', 'authorization');
      return this.#status.state;
    }
    if (!this.#credentials) {
      this.#status = this.#result('unavailable', 'invalid_client_configuration', 'configuration');
      return this.#status.state;
    }

    let stage: PatreonOAuthDiagnosticStage = 'token_exchange';
    try {
      const body = new URLSearchParams({
        code: query.code,
        grant_type: 'authorization_code',
        client_id: this.#credentials.clientId,
        client_secret: this.#credentials.clientSecret,
        redirect_uri: PATREON_OAUTH_REDIRECT_URI
      });
      const tokenResponse = await this.#request(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Patreon Archive Hub (PAH)' },
        body,
        redirect: 'error'
      });
      if (!tokenResponse.ok) {
        const result = await this.#readJson(tokenResponse);
        const error = this.#oauthError(result.value);
        const code = error === 'invalid_client' ? 'invalid_client_configuration'
          : this.#redirectMismatch(result.value) ? 'redirect_uri_mismatch'
          : 'token_exchange_rejected';
        this.#status = this.#result('unavailable', code, 'token_exchange', tokenResponse.status);
        return this.#status.state;
      }
      const tokenJson = await this.#readJson(tokenResponse);
      if (!tokenJson.ok || !this.#isRecord(tokenJson.value)) {
        this.#status = this.#result('unavailable', 'response_structure_invalid', 'token_validation', tokenResponse.status);
        return this.#status.state;
      }
      const tokens = tokenJson.value as OAuthTokenResponse;
      const validation = this.#validateTokenResponse(tokens);
      this.#status.tokenResponseShape = validation.shape;
      if (validation.errorCode) {
        const insufficient = validation.errorCode === 'scopes_insufficient';
        this.#status = this.#result(insufficient ? 'insufficient_permissions' : 'unavailable', validation.errorCode, 'token_validation', tokenResponse.status);
        this.#status.tokenResponseShape = validation.shape;
        return this.#status.state;
      }
      const scopeResult = validation.scopes;
      if (!scopeResult) {
        this.#status = this.#result('unavailable', 'response_structure_invalid', 'token_validation', tokenResponse.status);
        this.#status.tokenResponseShape = validation.shape;
        return this.#status.state;
      }
      if (!PATREON_OAUTH_SCOPES.every(scope => scopeResult.has(scope))) {
        this.#status = this.#result('insufficient_permissions', 'scopes_insufficient', 'token_validation', tokenResponse.status);
        this.#status.tokenResponseShape = validation.shape;
        return this.#status.state;
      }
      this.#expiresAt = validation.expiresAt;

      stage = 'identity';
      const identityResponse = await this.#request(this.#identityUrl(), {
        headers: { Authorization: `Bearer ${tokens.access_token as string}`, 'User-Agent': 'Patreon Archive Hub (PAH)' },
        redirect: 'error'
      });
      if (!identityResponse.ok) {
        const state = identityResponse.status === 401 ? 'expired'
          : identityResponse.status === 403 ? 'insufficient_permissions' : 'unavailable';
        this.#status = this.#result(state, 'identity_request_rejected', 'identity', identityResponse.status);
        this.#status.tokenResponseShape = validation.shape;
        this.#expiresAt = null;
        return state;
      }
      const identityJson = await this.#readJson(identityResponse);
      if (!identityJson.ok || !this.#isRecord(identityJson.value)) {
        this.#status = this.#result('unavailable', 'response_structure_invalid', 'identity', identityResponse.status);
        this.#status.tokenResponseShape = validation.shape;
        this.#expiresAt = null;
        return this.#status.state;
      }
      const identity = identityJson.value as PatreonIdentityResponse;
      if (!this.#isRecord(identity.data) || typeof identity.data.id !== 'string' || identity.data.type !== 'user') {
        this.#status = this.#result('unavailable', 'response_structure_invalid', 'identity', identityResponse.status);
        this.#status.tokenResponseShape = validation.shape;
        this.#expiresAt = null;
        return this.#status.state;
      }
      this.#status = this.#parseMemberships(identity, identityResponse.status);
      this.#status.tokenResponseShape = validation.shape;
      this.#status.expiresAt = this.#expiresAt === null ? null : new Date(this.#expiresAt).toISOString();
      return 'connected';
    }
    catch (error: unknown) {
      const code = error instanceof TransportFailure ? error.diagnosticCode : 'network_failure';
      this.#expiresAt = null;
      this.#status = this.#result('unavailable', code, stage);
      return this.#status.state;
    }
  }

  #identityUrl() {
    const url = new URL(IDENTITY_URL);
    url.searchParams.set('include', 'memberships');
    url.searchParams.set('fields[member]', 'patron_status');
    return url;
  }

  async #request(url: string | URL, init: RequestInit): Promise<Response> {
    try {
      return await this.#fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    }
    catch (error: unknown) {
      throw new TransportFailure(this.#transportCode(error));
    }
  }

  async #readJson(response: Response): Promise<JsonResult> {
    let text: string;
    try {
      text = await response.text();
    }
    catch (error: unknown) {
      throw new TransportFailure(this.#transportCode(error));
    }
    if (text.length > MAX_RESPONSE_BYTES) return { ok: false };
    try { return { ok: true, value: JSON.parse(text) as unknown }; }
    catch { return { ok: false }; }
  }

  #transportCode(error: unknown): 'dns_failure' | 'network_failure' | 'request_timeout' {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) return 'request_timeout';
    const cause = error instanceof Error && 'cause' in error ? error.cause : undefined;
    const errorCode = this.#isRecord(cause) && typeof cause.code === 'string' ? cause.code : '';
    return ['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'ESERVFAIL'].includes(errorCode) ? 'dns_failure' : 'network_failure';
  }

  #parseMemberships(identity: PatreonIdentityResponse, httpStatus: number): PatreonOAuthStatus {
    const relations = identity.data?.relationships?.memberships?.data;
    if (relations === undefined) {
      return this.#result('connected', 'membership_data_absent', 'membership', httpStatus, false);
    }
    if (!Array.isArray(relations)) {
      return this.#result('connected', 'membership_parse_failed', 'membership', httpStatus, false);
    }
    if (relations.length === 0) {
      return this.#result('connected', 'none', 'complete', httpStatus, true, 0, 0);
    }
    if (!Array.isArray(identity.included)) {
      return this.#result('connected', 'membership_parse_failed', 'membership', httpStatus, false);
    }
    const included = identity.included.filter((item): item is Record<string, unknown> => this.#isRecord(item));
    let active = 0;
    for (const relation of relations) {
      if (!this.#isRecord(relation) || relation.type !== 'member' || typeof relation.id !== 'string') {
        return this.#result('connected', 'membership_parse_failed', 'membership', httpStatus, false);
      }
      const member = included.find(item => item.type === 'member' && item.id === relation.id);
      if (!member || !this.#isRecord(member.attributes) || (member.attributes.patron_status !== null && typeof member.attributes.patron_status !== 'string')) {
        return this.#result('connected', 'membership_parse_failed', 'membership', httpStatus, false);
      }
      if (member.attributes.patron_status === 'active_patron') active++;
    }
    return this.#result('connected', 'none', 'complete', httpStatus, true, relations.length, active);
  }

  #validateTokenResponse(tokens: OAuthTokenResponse): {
    shape: OAuthTokenResponseShape;
    errorCode: PatreonOAuthDiagnosticCode | null;
    expiresAt: number | null;
    scopes: Set<string> | null;
  } {
    const shape = Object.fromEntries(['access_token', 'refresh_token', 'token_type', 'expires_in', 'scope'].map(field => {
      const value = (tokens as Record<string, unknown>)[field];
      const present = Object.prototype.hasOwnProperty.call(tokens, field);
      const type = this.#fieldType(present, value);
      return [field, { present, type, outcome: 'not_checked' satisfies OAuthResponseFieldOutcome }];
    })) as unknown as OAuthTokenResponseShape;
    const fail = (field: keyof OAuthTokenResponseShape, code: PatreonOAuthDiagnosticCode) => {
      shape[field].outcome = 'invalid';
      return { shape, errorCode: code, expiresAt: null, scopes: null };
    };
    const access = tokens.access_token;
    if (typeof access !== 'string' || access.length === 0 || access.length > 16384 || !/^[A-Za-z0-9\-._~+/]+=*$/.test(access)) {
      return fail('access_token', Object.prototype.hasOwnProperty.call(tokens, 'access_token') ? 'access_token_invalid' : 'access_token_missing');
    }
    shape.access_token.outcome = 'accepted';
    if (typeof tokens.token_type !== 'string') return fail('token_type', Object.prototype.hasOwnProperty.call(tokens, 'token_type') ? 'token_type_invalid' : 'token_type_missing');
    if (tokens.token_type.toLowerCase() !== 'bearer') return fail('token_type', 'token_type_invalid');
    shape.token_type.outcome = 'accepted';
    if (Object.prototype.hasOwnProperty.call(tokens, 'refresh_token')) {
      // eslint-disable-next-line no-control-regex -- reject unsafe refresh-token header/control bytes; value is never used or retained
      if (typeof tokens.refresh_token !== 'string' || tokens.refresh_token.length === 0 || tokens.refresh_token.length > 16384 || /[\u0000-\u0020\u007f]/.test(tokens.refresh_token)) {
        return fail('refresh_token', 'refresh_token_invalid');
      }
      shape.refresh_token.outcome = 'accepted';
    } else shape.refresh_token.outcome = 'optional_absent';
    let expiresAt: number | null = null;
    if (Object.prototype.hasOwnProperty.call(tokens, 'expires_in')) {
      const candidate = typeof tokens.expires_in === 'number' ? this.#now() + tokens.expires_in * 1000 : NaN;
      if (typeof tokens.expires_in !== 'number' || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0 || !Number.isFinite(candidate) || !Number.isFinite(new Date(candidate).getTime())) {
        return fail('expires_in', 'expires_in_invalid');
      }
      expiresAt = candidate;
      shape.expires_in.outcome = 'accepted';
    } else shape.expires_in.outcome = 'optional_absent';
    let scopes: Set<string>;
    if (!Object.prototype.hasOwnProperty.call(tokens, 'scope')) {
      scopes = new Set(PATREON_OAUTH_SCOPES);
      shape.scope.outcome = 'assumed_requested';
    } else {
      if (typeof tokens.scope !== 'string' || !/^[\x21\x23-\x5B\x5D-\x7E]+(?: [\x21\x23-\x5B\x5D-\x7E]+)*$/.test(tokens.scope)) return fail('scope', 'scope_invalid');
      scopes = new Set(tokens.scope.split(' '));
      shape.scope.outcome = 'accepted';
    }
    if (!PATREON_OAUTH_SCOPES.every(scope => scopes.has(scope))) {
      shape.scope.outcome = 'invalid';
      return { shape, errorCode: 'scopes_insufficient', expiresAt, scopes };
    }
    return { shape, errorCode: null, expiresAt, scopes };
  }

  #fieldType(present: boolean, value: unknown): OAuthResponseFieldType {
    if (!present) return 'absent';
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    if (typeof value === 'object') return 'object';
    if (typeof value === 'string') return 'string';
    if (typeof value === 'number') return 'number';
    if (typeof value === 'boolean') return 'boolean';
    return 'absent';
  }

  #oauthError(value: unknown): string | null {
    return this.#isRecord(value) && typeof value.error === 'string' ? value.error.toLowerCase() : null;
  }

  #redirectMismatch(value: unknown) {
    if (!this.#isRecord(value)) return false;
    if (typeof value.error === 'string' && /redirect_uri_mismatch/i.test(value.error)) return true;
    if (typeof value.error_description !== 'string') return false;
    const normalized = value.error_description.toLowerCase().replace(/[^a-z]/g, '');
    return normalized.includes('redirecturimismatch') || normalized.includes('redirecturidoesnotmatch');
  }

  #isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  #baseStatus(state: PatreonOAuthState): PatreonOAuthStatus {
    return {
      state, checkedAt: null, expiresAt: null, membershipVerified: false,
      membershipCount: null, activeMembershipCount: null, contentAccess: 'unsupported',
      diagnosticCode: state === 'not_configured' ? 'invalid_client_configuration' : 'none',
      diagnosticStage: 'configuration', httpStatus: null, tokenResponseShape: null
    };
  }

  #result(
    state: PatreonOAuthState,
    diagnosticCode: PatreonOAuthDiagnosticCode,
    diagnosticStage: PatreonOAuthDiagnosticStage,
    httpStatus: number | null = null,
    membershipVerified = false,
    membershipCount: number | null = null,
    activeMembershipCount: number | null = null
  ): PatreonOAuthStatus {
    return {
      state, checkedAt: new Date(this.#now()).toISOString(), expiresAt: null,
      membershipVerified, membershipCount, activeMembershipCount, contentAccess: 'unsupported',
      diagnosticCode, diagnosticStage,
      httpStatus: httpStatus !== null && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? httpStatus : null,
      tokenResponseShape: null
    };
  }
}
