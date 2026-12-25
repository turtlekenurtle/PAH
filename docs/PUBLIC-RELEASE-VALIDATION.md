# PAH 3.9.1 public candidate validation

This record applies to the history-free public source export identified by its
`PUBLIC-EXPORT-MANIFEST.txt`. It does not establish that the deployed image
was built from this source. The production image and source commit have no
verified source-to-image attestation.

## Validation results

The candidate was installed from its lockfile and built in a disposable copy.
Core and web builds and lint passed. The complete unit/regression run reported
1,035 passed, 0 failed, and 1 FFmpeg-version-gated skip (the local FFmpeg was
6.1.1; the pinned image acceptance uses FFmpeg 7.1.6). All ten integration
suites passed using synthetic fixtures. The two browser suites ran with the
protected Chrome for Testing runtime and private pipe transport: browser
runtime 44/44 passed, archive browser 22/22 passed. These tests did not use a
persistent Patreon profile, real credentials, or authenticated external
requests.

The production-only npm audit reported zero findings. The full development
and build dependency audit reported 3 high and 4 moderate package nodes, all
in development/build tooling; no findings were suppressed. The historical
production image scan reported 3 unique critical and 41 unique high OS CVEs,
which remain unresolved. A finding is not fixed by limiting an application
input path.

The local source-policy tests passed 20/20. The pinned FFmpeg 7.1.6 test had
already passed 5/5 in administrator validation; this public candidate test
run did not rebuild or retest the production image. Build output includes
existing non-fatal Vite warnings about output placement, a referenced theme
asset, and bundle size.

Gitleaks 8.30.1 scanned the history-free allowlisted export and reported zero
findings. TruffleHog 3.100.1 reported one unverified URI detector match in a
synthetic hostile-URL regression fixture; manual review confirmed it is test
input, not a credential. It reported no verified credentials. No finding was
suppressed. The scanner scope did not include the private Git history, which
is intentionally excluded from the candidate.

## Independent reproduction boundary

The two browser integrations need a compatible protected graphical Chromium
runtime and its local display setup. That runtime is deliberately not part of
this source export. The FFmpeg version-specific case likewise requires the
documented pinned FFmpeg version. An independent operator should record those
prerequisites and results separately rather than treating a skip as a pass.

See [release operations](../RELEASE-OPERATIONS.md) for the general validation
workflow and [release readiness](../MILESTONE-12-16-RELEASE-READINESS.md) for
the scope and limits of production evidence.
