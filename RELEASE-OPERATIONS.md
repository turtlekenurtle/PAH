# PAH 3.9.1 release and operations guide

This is the current generic operating guide. It does not contain a production
Compose file, firewall rules, credentials, host identifiers, or a promise that
another host has the same accepted controls. The deployment evidence below is
operator-reported; independently repeat validation on the host where PAH will
run.

## Current release record

The operator reports PAH 3.9.1 deployed and healthy after a corrected
transactional upgrade. An earlier attempt failed and automatically rolled
back; the corrected retry succeeded. The operator reports authenticated Safari
access through Cloudflare Access over HTTPS. Cloudflare Tunnel forwards to a
loopback HTTP origin, and Tunnel-side Access JWT validation is mandatory. This
does not establish independent unauthenticated-access rejection.

The operator-reported production image is
`sha256:77cfb654c2afa9dd264d3e7a93ef8beb8fa3574e29b2d0efdc3582da0cb001d4`.
The 3.9.1 application source change is commit
`1c71668f4ab6d34579b86adb758eb77f7b85dbac`. The image was built from a dirty
checkout before that source change was committed. There is no verified
source-to-image attestation; these identifiers are separate and do not prove
that the cited commit produced the image. The development repository history
contains private information and is not a public release source. Do not mirror
or push that history.

The accepted 3.9.0 baseline recorded 1,033/1,033 regression tests, 10/10
integration suites, zero production npm audit findings, and zero Trivy
language-package findings. The 3.9.1 operator report says a Trivy comparison
found zero new, removed, or escalated findings. The image still has three
unique critical and 41 unique high OS vulnerabilities. They are unresolved,
not fixed. The operator approved conditional private deployment with residual
OS risk; that decision is not a general security certification.

During public-export preparation on 2026-12-25, a fresh audit of the exact
candidate dependency lockfile reported zero production findings. The full
development/build graph reported three high and four moderate package nodes,
all in development-only tooling: `@types/sanitize-html` and its nested
`htmlparser2`/`domutils` 3.x chain, plus `glob`, `minimatch`, `typedoc`, and
`typedoc-plugin-markdown`. The production `htmlparser2` 12 / `domutils` 4.x
chain is separate from that old type-package chain. These findings were not
suppressed or remediated in this documentation-only preparation. Re-run both
audits against the exact source you plan to distribute; do not call the full
dependency graph vulnerability-free.

The 3.9.1 upgrade, current service startup, authenticated external browser
access, active-state monitoring, and both automation timers are reported
accepted. Deferred items include authorized retrieval, gallery behavior,
reboot persistence, scheduled backup execution under 3.9.1, off-host recovery,
and independent unauthenticated-access rejection. The monitor accepts an
inactive-but-enabled service as a valid stopped state and cannot tell whether
its downtime is intentional. Monitoring writes to the local journal, not an
external alert service.

## Scope and authorization

PAH is a single-operator personal archive, not a multi-user or public hosting
service. Archive only material that the operator is authorized to retrieve and
retain. Viewing access alone does not necessarily authorize automated
collection. Follow platform terms, creator permissions, and applicable law.
Never bypass access controls, download restrictions, CAPTCHA, or provider
request controls. OAuth is optional identity and membership verification; it
does not retrieve posts/media and does not replace the native downloader's
protected credential.

## Prerequisites and deployment boundary

Use a supported Linux host, Docker Engine and Compose, Node.js 24.24.0 for the
current source build, a dedicated noninteractive service identity, and
administrator-controlled storage/network policy. Production containers share
the host kernel. A dedicated VM or separate host may be selected by an
operator, but container controls alone do not create a kernel boundary.

Before use, provision separate persistent archive and state storage. Apply a
real filesystem capacity limit outside Compose; a bind mount is not a quota.
Use a dedicated Docker bridge and host firewall policy that blocks access to
the host, private/LAN/link-local and metadata destinations, unauthorized IPv6
paths, and unapproved ingress while allowing only the DNS and public HTTPS
traffic required by the chosen operation. Validate positive and negative
network paths with controlled canaries. These controls are host-specific and
must not be copied from another installation without review.

The accepted production runtime is reported to use a dedicated numeric
non-root identity, read-only root, all capabilities dropped,
`no-new-privileges`, seccomp, bounded CPU/memory/PIDs/tmpfs, separate
archive/state mounts, a read-only credential mount, loopback-only publication,
and a process umask of 0077. Treat this as reported acceptance evidence, not a
portable Compose recipe. The generic example under `examples/` is illustrative
and requires local security review and acceptance.

## Build and identify a local candidate

Use a reviewed source snapshot. Do not build from the private development
history. Verify Node, npm, Docker, and the source commit. Build a local
candidate, then record its immutable image ID before testing:

```sh
node --version
npm --version
git rev-parse HEAD
npm ci
npm run build
npm run lint
node --test security/*.test.mjs
docker build --tag pah:3.9.1-local .
docker image inspect pah:3.9.1-local --format '{{.Id}}'
```

Run the documented integration tests with their required local services. Scan
the exact resulting image with verified scanner binaries and current advisory
data. Retain scanner identity, database revision, image ID, raw report, and
severity summary. Do not call a scan clean when findings remain. Do not use the
production image identifier as an image tag or source attestation.

## Configuration and credentials

Choose a dedicated service UID/GID and create archive and state directories
owned by that identity, mode 0700. The state mount overlays
`/archive/.patreon-dl`. Mount the archive and state separately. Put credentials
outside Git, the image, the archive, and environment values. The ordinary
`PAH_COOKIE_FILE` must be a regular, non-symlink, single-link file, at most
16,384 bytes, owned by the runtime UID, and have no group/other permission
bits; mode 0400 is the accepted ordinary-file pattern. Mount it read-only.
Protect its parent directory and use an authorized provisioning and rotation
process. Do not extract session data from browser profiles or pass secrets in
arguments or logs.

Optional OAuth client configuration is separate and only verifies identity or
membership. The OAuth callback is fixed to
`http://127.0.0.1:3000/auth/patreon/callback`; the application rejects OAuth
configuration if its server port differs from 3000. The deployed 3.9.1
production listener uses a different port, so do not enable OAuth there or
change browser security to work around the callback restriction.

For external HTTPS, set `PAH_EXTERNAL_ORIGIN` to one exact origin, such as
`https://pah.example.net`, without a path, query, fragment, wildcard, or
trailing slash. Unset behavior remains loopback-only. The proxy must preserve
the external Host. PAH does not trust forwarded host headers. Host/Origin
validation is not authentication. If using Cloudflare Tunnel, configure a
Cloudflare Access allow policy and require Tunnel-side Access JWT validation
before forwarding to the loopback origin; if this cannot be enforced, do not
expose the route. Validate the browser's complete login redirect sequence.
`BrowserSecurityHeaders` supports edge TLS termination; configure external
HTTPS/HSTS policy at the edge and do not expose the origin directly.

## Runtime validation

Before starting the service, verify:

1. Archive and state mounts resolve to the expected filesystems with required
   security options and capacity limits.
2. Service identity is non-root; application files are root-owned and
   non-writable; credential ownership/mode and read-only mount are correct.
3. Docker runtime has read-only root, dropped capabilities,
   `no-new-privileges`, seccomp, bounded resources, no privileged mode, no
   Docker socket, and no host networking.
4. Network policy is loaded and active before container startup. Test blocked
   host/private/link-local/metadata/IPv6 paths and permitted DNS/HTTPS using
   controlled endpoints.
5. Image ID matches the reviewed candidate, Compose configuration renders as
   intended, port publication is loopback-only, and only the expected container
   exists.
6. Container health and local HTTP readiness pass. Test allowed and rejected
   Host/Origin cases, including the configured external origin if used.
7. SQLite `integrity_check` returns `ok`. Verify logs have no secret-bearing
   material and that state/archive ownership is correct.

A startup guard can validate pre-start state but does not continuously enforce
configuration. Use an independent monitor for runtime drift. The deployment
monitor is journal-only and its inactive service state does not distinguish
planned maintenance from unexpected downtime.

## Backup and recovery

The included `security/deployment/archive-backup.mjs` helper supports backup,
verification, and staged restore. Stop PAH before a consistent backup. Use the
same accepted image and helper version compatible with the source snapshot,
with network disabled, no credential mount, read-only root, dropped
capabilities, non-root identity, bounded resources, and archive/state mounted
read-only for backup. Write into a protected, separate backup filesystem.
Verify manifest hashes and SQLite integrity before promotion. Never overwrite
an existing snapshot, automatically replace the live archive, or delete the
last known-good copy to make room. Keep a minimum free-space reserve and account
for incoming snapshot space.

Restore only into new staging directories. Verify the manifest and SQLite,
keep archive/state split, start an isolated test instance against restored
synthetic or authorized data, and inspect media hashes and application health
before an operator-approved cutover. Never restore over a running/live archive.
Use a shared maintenance lock for lifecycle, backup, restore, upgrade, and
storage-maintenance operations when automation provides one.

Production backup automation and monitoring were installed and accepted on the
3.9.0 image. Both timers remain enabled and active after the 3.9.1 upgrade, but
scheduled backup execution under 3.9.1 has not been accepted. A synthetic
operational baseline backup and staged restore passed for an initialized
SQLite database using permanent split mounts; it contained no downloaded
production media. Active-download consistency, restored application startup
under the permanent split layout, retention/capacity acceptance on 3.9.1, and
off-host recovery remain pending. Do not report full 3.9.1 backup/recovery
acceptance.

## Upgrade and rollback

Treat each update as a transaction under the maintenance lock:

1. Review a new source snapshot, dependencies, release notes, licensing,
   vulnerability findings, and operator-facing changes.
2. Build once in an isolated validation environment. Run build, lint, tests,
   integrations, container acceptance, network/storage acceptance, and scan the
   exact image ID. Preserve the old accepted image and configuration.
3. Verify a consistent pre-upgrade backup and restore it into new staging
   locations. Confirm the previous release supports that schema.
4. Transfer/import the tested image without rebuilding on the host. Record its
   immutable ID and transfer hash.
5. Stop PAH through its service manager. Update image reference, exact external
   origin, startup-guard expected configuration/image hashes, and monitor
   expected image/config references together. Preserve the accepted backup
   runner if its compatibility tests pass.
6. Run pre-start guard while PAH is stopped, start through the existing service
   manager, and verify image ID, health, HTTP, browser security, mounts,
   permissions, logs, and active monitoring.
7. Keep the previous image, Compose/configuration, guard/monitor rollback
   copies, and backups until acceptance is reviewed. Record all hashes and
   results. Do not claim reboot persistence without a controlled reboot test.

On failure, stop PAH through the service manager, restore the retained prior
configuration and image references, reconcile guard and monitor expectations,
verify the prior image ID, and start using the existing service manager. Check
health, HTTP, SQLite integrity, monitoring, and timers before releasing the
maintenance lock. Never overwrite live storage with a backup as an automatic
rollback step. Keep Cloudflare Access enabled while an external route exists.

The 3.9.1 production upgrade reportedly had an initial failure, successful
automatic rollback, and a corrected successful retry. Rollback artifacts were
preserved. This release's source-to-image provenance remains unverified.

## Monitoring and incident response

Review service and container health, restarts, bounded logs, archive and backup
capacity/inodes, mount identity/options, backup freshness, firewall counters,
network policy, configuration hashes, credential metadata (not contents),
SQLite integrity, and external Access configuration. The accepted monitor logs
actionable results to the local journal; it does not deliver external alerts
or continuously enforce the startup guard. Keep a separate alerting process if
required.

For suspected credential exposure: stop the affected service safely, revoke or
rotate the credential through the provider's supported process, preserve
sanitized logs, inspect access and mounts, and do not copy tokens or session
material into tickets. For suspected archive corruption: stop writes, preserve
the original, verify a separate backup, and restore only to a new staging
location. For host/network compromise, use the host's incident process and
assume container containment may be bypassed.

## Known limitations and publication status

- The native upstream downloader remains primary; OAuth does not retrieve
  member media.
- Authorized retrieval and gallery functionality remain deferred for the 3.9.1
  production deployment, despite prior 3.9.0 acceptance evidence.
- Embedded audio/video have not received live acceptance; Deno-dependent YouTube
  fallback and Chromium are absent from the image.
- Reboot persistence, scheduled 3.9.1 backup, off-host recovery, actual
  downloader-job exhaustion behavior, and unauthenticated external-access
  rejection testing remain pending.
- Three critical and 41 high unique OS vulnerabilities remain in the accepted
  image. No production language-package findings were reported. Residual OS
  risk was conditionally approved by the operator for private single-operator
  deployment; this is not a vulnerability-free claim.
- GitHub private vulnerability reporting is not yet confirmed as enabled.
  See `SECURITY.md`; the repository owner must enable and verify private
  reporting after repository creation before directing sensitive reports there.
- The combined PAH distribution is marked GPL-3.0-only to match the
  LightGallery GPLv3 distribution route. The original upstream MIT license is
  preserved separately. See `NOTICE`, `THIRD-PARTY-LICENSES.md`, and the
  gallery licensing assessment. No commercial license was purchased.
- This project is self-managed and self-supported. There is no guaranteed
  response, security monitoring, or maintenance schedule.
