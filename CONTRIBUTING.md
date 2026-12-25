# Contributing

PAH is self-managed and self-supported. Contributions are reviewed at the
maintainer's discretion; no response or merge timeline is promised.

## Development setup

Use Node.js 24.24.0 for the current hardened release toolchain. From a clean
checkout:

```sh
npm ci
npm run build
npm run lint
node --test security/*.test.mjs
```

The browser and container integration tests have additional environment
requirements. Run only the tests whose documented prerequisites are satisfied,
and distinguish synthetic tests from administrator or production acceptance.
Never use real credentials or personal archive content in tests.

## Change expectations

- Keep the package lockfile in sync with dependency changes and explain the
  production dependency impact.
- Preserve fail-closed security checks. Do not weaken policy to make a test
  pass; add a fixture that represents the documented behavior instead.
- Use synthetic fixtures and local test services. Do not automate platform
  access or retrieve content without authorization.
- Keep secrets, browser profiles, databases, archives, reports, and deployment
  identifiers out of Git. Ignore rules are a convenience, not a security
  boundary; inspect the exact files before staging.
- Add or update focused tests and document what the tests prove and do not
  prove.
- Preserve upstream license and copyright notices and update
  [THIRD-PARTY-LICENSES.md](./THIRD-PARTY-LICENSES.md) when dependencies change.

## Security reports

Do not disclose sensitive vulnerability details in public issues. Follow
[SECURITY.md](./SECURITY.md); the private reporting channel is not currently
published or confirmed as enabled.
