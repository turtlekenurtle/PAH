import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, chmodSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  PatreonOAuthProvider,
  PATREON_OAUTH_REDIRECT_URI,
  PATREON_OAUTH_SCOPES,
  readPatreonOAuthClientCredentials
} from '../dist/browse/auth/PatreonOAuthProvider.js';
import PatreonOAuthAPIRequestHandler from '../dist/browse/server/handler/PatreonOAuthAPIRequestHandler.js';
import { createBrowserSecurityMiddleware } from '../dist/browse/server/BrowserSecurityMiddleware.js';

const credentials = { clientId: 'synthetic-client-id', clientSecret: 'synthetic-client-secret' };
const memberships = {
  data: {
    id: 'synthetic-user', type: 'user',
    relationships: { memberships: { data: [{ id: 'member-active', type: 'member' }, { id: 'member-ended', type: 'member' }] } }
  },
  included: [
    { id: 'member-active', type: 'member', attributes: { patron_status: 'active_patron', currently_entitled_amount_cents: 500 } },
    { id: 'member-ended', type: 'member', attributes: { patron_status: null, currently_entitled_amount_cents: 0 } }
  ]
};

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const createReadyProvider = (fetcher, now = () => 1_800_000_000_000) => {
  const provider = new PatreonOAuthProvider({ credentials, fetcher, now });
  const authorization = new URL(provider.beginAuthorization());
  return { provider, authorization, state: authorization.searchParams.get('state') };
};

test('OAuth authorization uses minimum v2 scopes, exact callback, and strong state', () => {
  const { authorization, state } = createReadyProvider(async () => json({}));
  assert.equal(authorization.origin, 'https://www.patreon.com');
  assert.equal(authorization.pathname, '/oauth2/authorize');
  assert.equal(authorization.searchParams.get('redirect_uri'), PATREON_OAUTH_REDIRECT_URI);
  assert.deepEqual(authorization.searchParams.get('scope').split(' '), PATREON_OAUTH_SCOPES);
  assert.match(state, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(new Set([state]).size, 1);
});

test('authorization callback exchanges server-side and verifies identity and memberships without exposing tokens', async () => {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    calls.push({ url: String(input), init });
    if (String(input).includes('/oauth2/token')) return json({ access_token: 'synthetic-access-token-secret', refresh_token: 'synthetic-refresh-token-secret', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' });
    return json(memberships);
  };
  const { provider, state } = createReadyProvider(fetcher);
  assert.equal(await provider.handleCallback({ state, code: 'synthetic-single-use-code' }), 'connected');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.method, 'POST');
  assert.match(calls[0].init.headers['Content-Type'], /x-www-form-urlencoded/);
  assert.equal(new URLSearchParams(calls[0].init.body).get('client_secret'), credentials.clientSecret);
  assert.equal(new URL(calls[1].url).pathname, '/api/oauth2/v2/identity');
  assert.equal(new URL(calls[1].url).searchParams.get('include'), 'memberships');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer synthetic-access-token-secret');
  const status = provider.getStatus();
  assert.equal(status.membershipCount, 2);
  assert.equal(status.activeMembershipCount, 1);
  assert.equal(status.contentAccess, 'unsupported');
  assert.equal(status.membershipVerified, true);
  assert.doesNotMatch(JSON.stringify(status), /synthetic-(?:access|refresh)-token-secret|client-secret|single-use-code/);
  assert.equal(await provider.handleCallback({ state, code: 'synthetic-single-use-code' }), 'unavailable');
});

test('callback handler redirects to safe completion page and user can continue same-origin', async () => {
  const { provider, state } = createReadyProvider(async input => {
    if (String(input).includes('/oauth2/token')) return json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' });
    return json({ data: { id: 'synthetic-user', type: 'user', relationships: { memberships: { data: [] } } }, included: [] });
  });
  const handler = new PatreonOAuthAPIRequestHandler(provider);
  const headers = {};
  let redirect;
  let page;
  const response = {
    setHeader(name, value) { headers[name] = value; return this; },
    redirect(status, location) { assert.equal(status, 303); redirect = location; return this; },
    status(status) { assert.equal(status, 200); return this; },
    send(body) { page = body; return this; }
  };
  await handler.callback({ query: { state, code: 'synthetic-code-must-not-echo' } }, response);
  assert.equal(redirect, '/auth/patreon/complete');
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(headers['Referrer-Policy'], 'no-referrer');
  handler.complete({}, response);
  assert.match(page, /href="\/downloads"/);
  assert.doesNotMatch(page, /synthetic-code|access_token|client_secret/);
});

test('completion navigation is narrow and retains local Host and exact Origin checks', () => {
  const middleware = createBrowserSecurityMiddleware();
  const request = (requestPath, origin, fetchSite, host = '127.0.0.1:3000') => ({
    method: 'GET', path: requestPath, rawHeaders: ['host', host],
    headers: { host, origin, 'sec-fetch-site': fetchSite },
    socket: { localPort: 3000 }
  });
  const run = req => {
    let next = false;
    let status;
    const response = { setHeader() {}, status(value) { status = value; return this; }, json() {} };
    middleware(req, response, () => { next = true; });
    return { next, status };
  };
  assert.equal(run(request('/auth/patreon/callback', undefined, 'cross-site')).next, true);
  assert.equal(run(request('/auth/patreon/callback', 'https://www.patreon.com', 'cross-site')).next, true);
  assert.equal(run(request('/auth/patreon/complete', undefined, 'cross-site')).next, true);
  assert.equal(run(request('/auth/patreon/complete', 'https://attacker.example', 'cross-site')).status, 403);
  assert.equal(run(request('/downloads', undefined, 'cross-site')).status, 403);
  assert.equal(run(request('/auth/patreon/callback', undefined, 'cross-site', 'attacker.example')).status, 400);
});

test('state mismatch, replay, denial, and expiry fail closed', async () => {
  let now = 1_800_000_000_000;
  const { provider, state } = createReadyProvider(async () => { throw new Error('must not exchange'); }, () => now);
  assert.equal(await provider.handleCallback({ state: 'A'.repeat(43), code: 'synthetic-code' }), 'unavailable');
  assert.equal(await provider.handleCallback({ state, error: 'access_denied' }), 'denied');
  assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'unavailable');
  const second = provider.beginAuthorization();
  const state2 = new URL(second).searchParams.get('state');
  now += 5 * 60 * 1000;
  assert.equal(await provider.handleCallback({ state: state2, code: 'synthetic-code' }), 'unavailable');
  assert.equal(provider.getStatus().diagnosticCode, 'state_expired');
});

test('missing scopes and Patreon permission failures are distinguished', async () => {
  let call = 0;
  const { provider, state } = createReadyProvider(async () => {
    call++;
    return call === 1 ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity' }) : json({}, 403);
  });
  assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'insufficient_permissions');
  assert.equal(call, 1);
  assert.equal(provider.getStatus().diagnosticCode, 'scopes_insufficient');
  const insufficient = createReadyProvider(async () => json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity' }));
  assert.equal(await insufficient.provider.handleCallback({ state: insufficient.state, code: 'synthetic-code' }), 'insufficient_permissions');
  assert.equal(insufficient.provider.getStatus().diagnosticCode, 'scopes_insufficient');
  const omitted = createReadyProvider(async input => String(input).includes('/oauth2/token')
    ? json({ access_token: 'synthetic-token', token_type: 'Bearer' })
    : json({ data: { id: 'synthetic-user', type: 'user', relationships: { memberships: { data: [] } } } }));
  assert.equal(await omitted.provider.handleCallback({ state: omitted.state, code: 'synthetic-code' }), 'connected');
  assert.equal(omitted.provider.getStatus().expiresAt, null);
  assert.equal(omitted.provider.getStatus().tokenResponseShape.scope.outcome, 'assumed_requested');
  assert.equal(omitted.provider.getStatus().tokenResponseShape.expires_in.outcome, 'optional_absent');
});

test('scope response accepts the OAuth space-delimited form and rejects nonstandard shapes', async () => {
  for (const scope of ['identity identity.memberships']) {
    let call = 0;
    const { provider, state } = createReadyProvider(async () => {
      call++;
      return call === 1 ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope }) : json(memberships);
    });
    assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'connected');
    assert.equal(provider.getStatus().membershipVerified, true);
  }
  for (const [scope, code] of [[['identity', 'identity.memberships'], 'scope_invalid'], ['identity,identity.memberships', 'scopes_insufficient'], ['', 'scope_invalid']]) {
    const { provider, state } = createReadyProvider(async () => json({ access_token: 'synthetic-token', token_type: 'Bearer', scope }));
    const stateResult = await provider.handleCallback({ state, code: 'synthetic-code' });
    assert.equal(stateResult, code === 'scopes_insufficient' ? 'insufficient_permissions' : 'unavailable');
    assert.equal(provider.getStatus().diagnosticCode, code);
  }
});

test('token validation reports fixed field diagnostics and an allowlisted secret-free shape', async () => {
  const cases = [
    [{ token_type: 'Bearer' }, 'access_token_missing', 'access_token'],
    [{ access_token: 'bad token', token_type: 'Bearer' }, 'access_token_invalid', 'access_token'],
    [{ access_token: 'synthetic-token' }, 'token_type_missing', 'token_type'],
    [{ access_token: 'synthetic-token', token_type: 'MAC' }, 'token_type_invalid', 'token_type'],
    [{ access_token: 'synthetic-token', token_type: 'Bearer', refresh_token: 4 }, 'refresh_token_invalid', 'refresh_token'],
    [{ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: '3600' }, 'expires_in_invalid', 'expires_in'],
    [{ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 0 }, 'expires_in_invalid', 'expires_in'],
    [{ access_token: 'synthetic-token', token_type: 'Bearer', scope: ['identity'] }, 'scope_invalid', 'scope']
  ];
  for (const [tokenResponse, expectedCode, field] of cases) {
    const { provider, state } = createReadyProvider(async () => json({
      ...tokenResponse,
      hidden_arbitrary_response_key: 'synthetic-secret-must-not-leak',
      access_token: tokenResponse.access_token ?? undefined
    }));
    await provider.handleCallback({ state, code: 'synthetic-code' });
    const status = provider.getStatus();
    assert.equal(status.diagnosticCode, expectedCode);
    assert.equal(status.diagnosticStage, 'token_validation');
    assert.equal(status.httpStatus, 200);
    assert.equal(status.tokenResponseShape[field].outcome, 'invalid');
    assert.deepEqual(Object.keys(status.tokenResponseShape).sort(), ['access_token', 'expires_in', 'refresh_token', 'scope', 'token_type']);
    assert.doesNotMatch(JSON.stringify(status), /synthetic-token|synthetic-secret|hidden_arbitrary|synthetic-code/);
  }
});

test('valid identity without membership relationship reports identity success and unknown membership', async () => {
  let call = 0;
  const { provider, state } = createReadyProvider(async () => {
    call++;
    return call === 1
      ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' })
      : json({ data: { id: 'synthetic-user', type: 'user' } });
  });
  assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'connected');
  assert.equal(provider.getStatus().membershipVerified, false);
  assert.equal(provider.getStatus().diagnosticCode, 'membership_data_absent');
  assert.equal(provider.getStatus().membershipCount, null);
});

test('token exchange failures distinguish client, redirect, rejection, malformed response, and missing code', async () => {
  for (const [body, expected] of [
    [{ error: 'invalid_client' }, 'invalid_client_configuration'],
    [{ error: 'invalid_grant', error_description: 'redirect_uri does not match registered redirect uri' }, 'redirect_uri_mismatch'],
    [{ error: 'invalid_grant', error_description: 'authorization code expired' }, 'token_exchange_rejected']
  ]) {
    const { provider, state } = createReadyProvider(async () => json(body, 400));
    assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'unavailable');
    assert.equal(provider.getStatus().diagnosticCode, expected);
    assert.equal(provider.getStatus().httpStatus, 400);
  }
  const malformed = createReadyProvider(async () => new Response('{not-json', { status: 200 }));
  assert.equal(await malformed.provider.handleCallback({ state: malformed.state, code: 'synthetic-code' }), 'unavailable');
  assert.equal(malformed.provider.getStatus().diagnosticCode, 'response_structure_invalid');
  const noCode = createReadyProvider(async () => { throw new Error('must not call network'); });
  assert.equal(await noCode.provider.handleCallback({ state: noCode.state }), 'unavailable');
  assert.equal(noCode.provider.getStatus().diagnosticCode, 'authorization_code_missing');
});

test('network, DNS, and timeout failures expose fixed diagnostics only', async () => {
  const failures = [
    [new TypeError('private network details'), 'network_failure'],
    [Object.assign(new Error('private DNS details'), { cause: { code: 'ENOTFOUND', hostname: 'secret.example' } }), 'dns_failure'],
    [new DOMException('private timeout details', 'TimeoutError'), 'request_timeout']
  ];
  for (const [failure, code] of failures) {
    const { provider, state } = createReadyProvider(async () => { throw failure; });
    assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'unavailable');
    const status = provider.getStatus();
    assert.equal(status.diagnosticCode, code);
    assert.equal(status.diagnosticStage, 'token_exchange');
    assert.equal(status.httpStatus, null);
    assert.doesNotMatch(JSON.stringify(status), /private|secret\.example/);
  }
  const bodyFailure = createReadyProvider(async () => ({ ok: true, status: 200, text: async () => { throw Object.assign(new Error('private body network detail'), { cause: { code: 'EAI_AGAIN', hostname: 'private.example' } }); } }));
  await bodyFailure.provider.handleCallback({ state: bodyFailure.state, code: 'synthetic-code' });
  assert.equal(bodyFailure.provider.getStatus().diagnosticCode, 'dns_failure');
  assert.doesNotMatch(JSON.stringify(bodyFailure.provider.getStatus()), /private/);
});

test('identity response errors and malformed structure carry only safe fixed diagnostics', async () => {
  for (const httpStatus of [401, 403, 500]) {
    let call = 0;
    const { provider, state } = createReadyProvider(async () => {
      call++;
      return call === 1 ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' }) : json({ secret_body: 'never-report-this' }, httpStatus);
    });
    await provider.handleCallback({ state, code: 'synthetic-code' });
    assert.equal(provider.getStatus().diagnosticCode, 'identity_request_rejected');
    assert.equal(provider.getStatus().diagnosticStage, 'identity');
    assert.equal(provider.getStatus().httpStatus, httpStatus);
    assert.doesNotMatch(JSON.stringify(provider.getStatus()), /secret_body|never-report-this/);
  }
  let call = 0;
  const malformed = createReadyProvider(async () => {
    call++;
    return call === 1 ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' }) : json({ data: { id: 123, type: 'user' } });
  });
  await malformed.provider.handleCallback({ state: malformed.state, code: 'synthetic-code' });
  assert.equal(malformed.provider.getStatus().diagnosticCode, 'response_structure_invalid');
});

test('malformed membership relationship reports parse failure without exposing payload values', async () => {
  let call = 0;
  const { provider, state } = createReadyProvider(async () => {
    call++;
    return call === 1
      ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' })
      : json({ data: { id: 'synthetic-user', type: 'user', relationships: { memberships: { data: [{ id: 'hidden-membership', type: 'wrong' }] } } }, included: [] });
  });
  await provider.handleCallback({ state, code: 'synthetic-code' });
  const status = provider.getStatus();
  assert.equal(status.state, 'connected');
  assert.equal(status.membershipVerified, false);
  assert.equal(status.diagnosticCode, 'membership_parse_failed');
  assert.doesNotMatch(JSON.stringify(status), /hidden-membership/);
});

test('identity API 401 and 403 become expiration and permission status', async () => {
  for (const [httpStatus, expected] of [[401, 'expired'], [403, 'insufficient_permissions']]) {
    let call = 0;
    const { provider, state } = createReadyProvider(async () => {
      call++;
      return call === 1 ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 3600, scope: 'identity identity.memberships' }) : json({}, httpStatus);
    });
    assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), expected);
  }
});

test('OAuth status expires without retaining a token and unconfigured client fails closed', async () => {
  let now = 1_800_000_000_000;
  let call = 0;
  const { provider, state } = createReadyProvider(async () => {
    call++;
    return call === 1 ? json({ access_token: 'synthetic-token', token_type: 'Bearer', expires_in: 60, scope: 'identity identity.memberships' }) : json(memberships);
  }, () => now);
  await provider.handleCallback({ state, code: 'synthetic-code' });
  now += 61_000;
  assert.equal(provider.getStatus().state, 'expired');
  const unconfigured = new PatreonOAuthProvider();
  assert.equal(unconfigured.getStatus().state, 'not_configured');
  assert.equal(unconfigured.beginAuthorization(), null);
});

test('expiry uses relative seconds for ordinary and long lifetimes without inventing a missing expiry', async () => {
  const now = 1_800_000_000_000;
  for (const [expiresIn, expected] of [[3600, new Date(now + 3_600_000).toISOString()], [315_360_000, new Date(now + 315_360_000_000).toISOString()], [undefined, null]]) {
    let call = 0;
    const { provider, state } = createReadyProvider(async () => {
      call++;
      const token = { access_token: 'synthetic-token', token_type: 'Bearer', scope: 'identity identity.memberships' };
      if (expiresIn !== undefined) token.expires_in = expiresIn;
      return call === 1 ? json(token) : json({ data: { id: 'synthetic-user', type: 'user', relationships: { memberships: { data: [] } } } });
    }, () => now);
    assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'connected');
    assert.equal(provider.getStatus().expiresAt, expected);
  }
});

test('invalid and unrepresentable expiry values fail validation; restart begins disconnected', async () => {
  for (const expiresIn of [0, -1, '3600', 1e308, 9e12]) {
    const { provider, state } = createReadyProvider(async () => json({
      access_token: 'synthetic-token', token_type: 'Bearer', expires_in: expiresIn, scope: 'identity identity.memberships'
    }));
    assert.equal(await provider.handleCallback({ state, code: 'synthetic-code' }), 'unavailable');
    assert.equal(provider.getStatus().diagnosticCode, 'expires_in_invalid');
  }
  const restartedProvider = new PatreonOAuthProvider({ credentials, fetcher: async () => { throw new Error('must not fetch on restart'); } });
  assert.equal(restartedProvider.getStatus().state, 'not_connected');
  assert.equal(restartedProvider.getStatus().expiresAt, null);
});

test('client credentials must be a private owner-owned regular file', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pah-oauth-config-'));
  const file = path.join(root, 'client.json');
  try {
    writeFileSync(file, JSON.stringify(credentials), { mode: 0o600 });
    chmodSync(file, 0o600);
    assert.deepEqual(readPatreonOAuthClientCredentials(file), credentials);
    chmodSync(file, 0o644);
    assert.equal(readPatreonOAuthClientCredentials(file), undefined);
    chmodSync(file, 0o600);
    const symlink = path.join(root, 'client-link.json');
    symlinkSync(file, symlink);
    assert.equal(readPatreonOAuthClientCredentials(symlink), undefined);
  }
  finally { rmSync(root, { recursive: true, force: true }); }
});
