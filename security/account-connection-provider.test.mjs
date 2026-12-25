import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ProtectedCredentialAccountProvider
} from '../dist/browse/auth/AccountConnectionProvider.js';

test('missing protected credential reports not connected', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => undefined,
    verifyCredential: async () => ({ authorized: true })
  });
  assert.equal((await provider.connect()).state, 'not_connected');
});

test('verified synthetic credential reports status without returning credential bytes', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async credential => {
      assert.equal(credential, 'synthetic-account-secret');
      return { authorized: true, expiresAt: '2030-01-01T00:00:00.000Z' };
    },
    now: () => Date.parse('2029-01-01T00:00:00.000Z')
  });
  const status = await provider.connect();
  assert.equal(status.state, 'connected');
  assert.doesNotMatch(JSON.stringify(status), /synthetic-account-secret/);
  assert.equal(provider.getStatus().expiresAt, '2030-01-01T00:00:00.000Z');
});

test('rejected credential reports expired', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-expired-secret',
    verifyCredential: async () => ({ authorized: false }),
    now: () => Date.parse('2029-01-01T00:00:00.000Z')
  });
  assert.equal((await provider.connect()).state, 'expired');
});

test('locally expired verification result remains expired', async () => {
  let now = Date.parse('2030-01-01T00:00:00.000Z');
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async () => ({
      authorized: true,
      expiresAt: '2030-01-01T00:00:01.000Z'
    }),
    now: () => now
  });
  assert.equal((await provider.connect()).state, 'connected');
  now += 2000;
  assert.equal(provider.getStatus().state, 'expired');
});

test('malformed expiry fails closed', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async () => ({
      authorized: true,
      expiresAt: 'not-a-date'
    })
  });
  assert.equal((await provider.connect()).state, 'unavailable');
});

test('verification transport failure returns safe unavailable status', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async () => {
      throw new Error('synthetic transport detail');
    }
  });
  const status = await provider.connect();
  assert.equal(status.state, 'unavailable');
  assert.doesNotMatch(JSON.stringify(status), /synthetic-account-secret|transport detail/);
});

test('credential use is refused until status is connected', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async () => ({ authorized: false })
  });
  await assert.rejects(
    provider.withAuthorizedCredential(async () => 'unexpected'),
    /not verified/
  );
  assert.equal((await provider.connect()).state, 'expired');
});

test('authorized credential is callback scoped', async () => {
  const provider = new ProtectedCredentialAccountProvider({
    readCredential: () => 'synthetic-account-secret',
    verifyCredential: async () => ({ authorized: true })
  });
  await provider.connect();
  const result = await provider.withAuthorizedCredential(async credential => {
    assert.equal(credential, 'synthetic-account-secret');
    return 'synthetic operation complete';
  });
  assert.equal(result, 'synthetic operation complete');
});
