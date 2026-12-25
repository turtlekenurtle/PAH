# Consolidated Milestones 12–16 release preparation

## Public source distribution update (2026-12-25, current)

The reviewed public source candidate is a GPL-3.0-only combined derivative,
retains the complete upstream MIT license text, and keeps attribution to
Patrick Kan and the upstream `patreon-dl` project. The license inventory and
NOTICE describe declared third-party terms and required notice retention.
The previously unverified GitHub brand SVG was removed and replaced with a plain-text
upstream link. This source-only publication preparation did not change the
accepted production image, and no source-to-image provenance is claimed.

The operator-reported deployed 3.9.1 image is
`sha256:77cfb654c2afa9dd264d3e7a93ef8beb8fa3574e29b2d0efdc3582da0cb001d4`.
It was built from a dirty checkout before source changes were committed and is
not represented as corresponding to the current public source export.

Exact candidate secret scans and independent review remain required before
public repository creation. Private vulnerability reporting is not yet
enabled or verified; the owner must enable it after creating the repository.
The production image's 3 critical and 41 high unique OS findings remain
unfixed. Authorized retrieval/gallery functionality, reboot persistence,
scheduled 3.9.1 backup execution, off-host recovery, and independent
unauthenticated-access rejection remain unverified.

## Backup and monitoring automation acceptance update (2026-12-25)

The operator reports that backup and monitoring automation installation and
stopped-state acceptance passed. The accepted image produced a verified
automated backup while preserving the original baseline. Backup and monitor
service runs returned success; both timers were enabled with daily local-time
backup and five-minute monitoring schedules, and multiple scheduled monitor
executions passed. PAH remained inactive and disabled; no real credential was
used and the production application was not started.

The backup automation enforces capacity-aware retention (up to seven daily,
four weekly, and three monthly snapshots), a 30 GiB free-space reserve plus
incoming-snapshot space, and preservation of the initial baseline. Restore is
staged and does not automatically replace live data. Monitoring acceptance is
for the expected stopped state and uses the local journal; it does not provide
external alert delivery. Active-download consistency, active-state monitoring,
off-host recovery, reboot persistence, and final production functional
acceptance remain pending. See [RELEASE-OPERATIONS.md](./RELEASE-OPERATIONS.md)
for generic operational detail.

## PAH 3.9.1 production deployment (operator reported)

The operator reports that the corrected transactional upgrade completed all ten
stages and PAH 3.9.1 is deployed and healthy. The first upgrade attempt failed;
automatic rollback succeeded, and a subsequent corrected upgrade completed.
Automatic startup is configured: `pah.service` is enabled for
`multi-user.target`, while its `Restart=no` policy is unchanged. Systemd unit
validation and persistent archive/lab mount dependencies passed. The operator
reports the original production container identity was preserved, application
health and external Host HTTP response passed, and no application restart
occurred during this acceptance. Both automation timers remain enabled and
active.

The executed upgrade script SHA-256 was
`99cf61c116d6371fb0055253eca9113e6de2e2c9cca858043881e51f50f73ada`. The
operator authenticated through Cloudflare Access and opened PAH in Safari over
external HTTPS. The Tunnel origin is loopback HTTP; Cloudflare Access and
Tunnel-side JWT validation remain mandatory. This confirms an authenticated
browser session, not independent unauthenticated-access rejection testing.

Production Compose, startup guard, and monitor were reconciled to the 3.9.1
image; the backup runner remains unchanged for compatibility with existing
snapshots. A later monitor update passed self-tests and a fresh active-state
monitor run; its current hash is retained only in the protected private release
record. The monitor also accepts an inactive but enabled PAH service as a valid
stopped state and does not distinguish intentional maintenance from unexpected
downtime. The exact production configuration hashes are private. The operator
reports the same Trivy advisory
comparison baseline and zero new, removed, or escalated findings. This does not
mean OS vulnerabilities were fixed or removed.

The candidate image was built from a dirty source checkout before the source
changes were committed. No clean-tree build or cryptographic source-to-image
attestation is claimed. The source-to-image provenance limitation remains.

Deferred: authorized retrieval, gallery functionality, reboot persistence,
scheduled backup execution under 3.9.1, off-host recovery, and independent
unauthenticated-access rejection testing. Configuring automatic startup and
passing service checks do not establish reboot persistence. Existing release/security controls
and rollback artifacts were preserved. Earlier 3.9.0 status text below is
historical and is not the current deployment status.

## Final release stabilization update (2026-12-24)

The accepted release is application version 3.9.0, source bundle SHA-256
`c64a5563eed7a216040dc1ab9c84023ada8ddd36bd7b2877d1e557a66786bf7b`, and
image `sha256:f2a937e6d0b6febd74136b67c0101ce8dc27344e8d98f51ae3e6957a67cb6f7e`.
The accepted CVE evidence SHA-256 is
`48b94fd69cb604b50bee76b026bb60c1b91e53b40f2f15213bda0ece59079cac`.

The accepted application validation recorded 1,033/1,033 regression tests and
10/10 integration suites passed. Production npm audit reported zero findings.
The final image scan reported zero language-package findings, with the OS
findings below retained as residual risk.

Consolidated administrator container acceptance passed for both non-root
identities, read-only root, capabilities/no-new-privileges, seccomp, resource
limits, protected synthetic credentials, SQLite integrity, restart recovery,
backup/restore and media hashes, and synthetic network containment with DNS and
public HTTPS positive controls. Pinned FFmpeg 7.1.6 acceptance passed **5/5**:
valid TS and fMP4 HLS passed; malformed input, top-level/nested MPD, local-file
protocol, and disguised MPD `.m4s` input were rejected as expected. No test was
skipped in the pinned run. This validates the tested input policy; it does not
fix libxml2 or prove all library code unreachable.

The final image scan completed with verified Trivy 0.77.0 and the 2026-12-24
database: zero language-package findings; three unique critical and 41 unique
high OS CVEs across 92 binary findings and 18 Debian source packages. All rows
are mapped, no fixed package version is listed, and one Perl row is marked
`fix_deferred`. The final disposition groups all 44 CVEs; it retains libxml2
as applicable but mitigated for tested media routes, Mbed TLS as non-applicable
to the verified crypto-only binary, and several package/function paths as
insufficient evidence where runtime linkage or configuration is not proved.
The operator approved conditional production deployment with residual OS risk.
That approval is not a claim that findings are fixed or a change to the npm
gate.

Production runs directly as a container on a Linux host and shares the host
kernel; the security lab VM is not the production boundary. Operator-confirmed
preparation includes a dedicated noninteractive identity, a fully allocated
ext4 archive filesystem mounted `nodev,nosuid,noexec`, root-owned
backing storage/configuration/release artifacts/backups, a dedicated bridge
with inter-container communication disabled, and a dedicated nftables policy
with atomic loader and persistent systemd service. Startup depends on storage
and firewall availability. The temporary restricted read-only SFTP transfer
key was revoked and removed. **Operator-reported:** verified release transfer
is complete, and the exact accepted image was imported into production Docker as
`pah:3.9.0-accepted`. Its image ID matches the accepted ID above. Synthetic
permanent service lifecycle acceptance subsequently passed; the service was
left inactive and disabled. Real credentialed application functionality and
final production acceptance remain pending.

Operator-reported synthetic runtime acceptance at matching host/container port
3010 passed Host/Origin status checks, SQLite integrity, DNS/HTTPS controls,
and least-privilege runtime checks. The synthetic container was removed without
mounting the production archive or changing existing running container
identities. Subsequent operator-reported production network canary acceptance
confirmed blocked host/private-network connections with deny-counter increases,
while DNS and public HTTPS controls succeeded. It did not exhaustively exercise
IPv6 packet denial, ingress enforcement, or every cross-container path. The
checked-in Compose file remains 3000:3000, and OAuth still requires its loopback
callback on port 3000. Storage exhaustion/recovery, production backup/restore,
service configuration, credential procedures, reboot ordering, and final
application acceptance remain pending. A separate operator-reported disposable
full-filesystem test passed capacity enforcement, SQLite transaction failure
and recovery, HTTP responsiveness, and post-recovery restart integrity. It
does not establish actual downloader-job failure reporting or partial-media
cleanup. Production deployment is in progress, not complete.

The operator reports permanent production Compose syntax and effective
configuration checks passed, including immutable image reference, separated
archive/state mounts, restricted credential mount, loopback-only matching port,
resource controls, and healthcheck. The operator subsequently reports that
the fail-closed pre-start guard was installed and its infrastructure-only
acceptance passed, including missing-credential rejection. It is not continuous
monitoring. The corrected guard acceptance later covered additional negative
credential cases. Separate synthetic
testing later confirmed the ordinary private credential-file ownership and
mode accepted by the application. No real credential was provisioned or authenticated. The startup guard
subsequently passed synthetic credential-policy correction acceptance. The
guard checks metadata and host isolation; the application independently
validates credential contents. This remains pre-start validation, not continuous enforcement. The permanent
systemd service subsequently passed synthetic lifecycle acceptance, including
startup, clean shutdown, restart persistence, browser policy, and runtime
restrictions. It was left inactive and disabled. No real credential was
provisioned or authenticated; final production functional acceptance remains
pending.

## Final dependency remediation status

The final accepted Trixie image is
`sha256:f2a937e6d0b6febd74136b67c0101ce8dc27344e8d98f51ae3e6957a67cb6f7e`.
The current source removes Cheerio and uses
parse5 8.1.1 plus htmlparser2 12.0.0. Its production dependency graph
contains no Cheerio, cheerio-select, css-select, or domutils 3.x. The fresh
production npm audit reports zero high and zero critical findings. The full
audit retains three high development-only findings through
`@types/sanitize-html` → htmlparser2 8.0.2 → domutils 3.2.2, plus four moderate
development findings; development dependencies are omitted from the runtime
image.

The accepted final image has zero Trivy language-package findings and zero
production npm audit findings. Earlier audit and candidate counts below are
historical, not the current release result. The final 44-CVE OS disposition
and exact evidence hashes are recorded above and in `RELEASE-OPERATIONS.md`.
Raw findings remain retained. The accepted image has passed administrator
container acceptance and final OS scanning; production-specific filesystem,
network, reboot, recovery, and application checks remain outstanding.

At checkpoint `d6122af` on `development/v0.8.0-auth`, release preparation
changes were preserved. The member-acceptance archive was not opened or
changed. At that validation point, no live Patreon requests or credentials
were used and no production operation had occurred. Earlier sandbox-local
attempts were blocked by child-process and local-listener restrictions; the
final validation ran outside that sandbox and passed. Independent Docker validation reported
image build in 112.7 seconds (7.7 seconds cached) and synthetic container
acceptance at matching host/internal port 3000, under two distinct non-root
numeric identities, with read-only root, seccomp, dropped capabilities, no-new-privileges,
CPU/memory/PID limits, protected synthetic credential mounts, SQLite integrity,
health/restart recovery, backup/restore/media hashes, and network controls.
The later pinned FFmpeg 7.1.6 acceptance and final scan are recorded above.
Docker daemon access remains administrator-only.

## Completed engineering changes

* Kept the native upstream downloader as the primary implementation.
* Added a completeness failure when a multi-page creator enumeration stops
  before the API-reported total. `PostDownloader` now emits an error outcome
  instead of allowing a partial creator listing to reach normal success.
* Added a synthetic three-page creator feed test with five posts, plus a
  truncated-feed test that asserts the incomplete status. Existing coverage
  remains for cursor filters, original media selection, multiple gallery items,
  attachments, video/audio parsing, inaccessible visibility, preview behavior,
  status-cache invalidation, job retry/restart/cancellation, and mixed-media
  archive integrity.
* Added container-only bind-address selection. The application still defaults
  to `127.0.0.1`; the only alternative accepted is `0.0.0.0`, intended for a
  private container namespace behind host-loopback publication. Invalid
  addresses fail closed. Added SIGTERM graceful shutdown handling.
* Added a multi-stage production Dockerfile and Compose configuration. Node is
  digest-pinned, npm installs from the lockfile, FFmpeg is pinned to the
  Trixie package version, and runtime is non-root with a read-only root,
  no capabilities, no-new-privileges, bounded tmpfs/CPU/memory/PIDs, and no
  published port outside validation-host loopback. A non-default production
  loopback port is planned but not functionally accepted. Media and `.patreon-dl` SQLite application
  state use separate persistent mounts. Protected cookie/OAuth files are read
  only mounts, never image inputs or environment values.
* Corrected the restricted staged-context permission regression. Final `/app`
  contents are root-owned and normalized with `a+rX,go-w`; files and
  directories have no group/other write bits and remain readable/traversable
  by arbitrary non-root numeric users. Existing executable bits remain set.
  Credential and writable archive/state mount permissions are not changed.
* The container intentionally includes no Chrome and sets
  `PUPPETEER_SKIP_DOWNLOAD=true`. The upstream fresh-browser fallback is not
  available in that image. Deno is also omitted, so embedded YouTube flows
  requiring Deno are unavailable. Normal native Patreon API retrieval remains
  the target workflow.
* Added a streaming-hash backup/verify/restore helper. It rejects unsafe
  symlink/hard-link paths and existing destinations, uses SQLite's online
  backup API, records version/schema/size/SHA-256 metadata, verifies integrity,
  and restores only to a new staging directory. It skips known log/cache/temp,
  `.env`, and credential filenames. A synthetic backup/restore/tamper test
  passed.
* Added external container acceptance and consolidated validation scripts.
  Administrator acceptance passed. The validation port is 3000 because
  Host/Origin validation uses the actual application port and OAuth callback
  is fixed to 3000. An alternate production port remains pending functional acceptance.
  The operator stages a whitelisted bundle under root-owned `/var/tmp` after
  checking its digest and reviewing inputs; only the synthetic Docker phase
  runs privileged. It waits for HTTP and Docker health at start/restart and
  checks backup/verify/staged restore, media hashes, restored SQLite integrity,
  and bridge network containment. New checks build from a deliberately
  restricted 0600/0700 context, inspect application ownership/readability and
  native SQLite under two separate non-root numeric identities with separate synthetic
  mounts, and detect startup exits/restart loops promptly. Bounded logs are
  redacted before output. These checks passed in final administrator acceptance.
* Corrected the snapshot CA bootstrap. The initial package transaction uses
  HTTP transport while APT continues to verify Debian Release signatures and
  package hashes; stages then use HTTPS with APT update errors fatal. The
  runtime build checks the exact FFmpeg version in the dated snapshot before
  installing it. Independent image build success confirms the pinned snapshot
  package and multi-stage image build completed in the operator environment.
* Corrected the release audit gate to fail on critical or high production
  advisories and invalid/unavailable audit output. Application tests/audits
  and the staged administrator Docker acceptance are separate phases; both
  must pass. The audit gate has no advisory waiver option.

## Creator-wide retrieval finding

The native `PostsFetcher` already follows API cursor pagination and account
filters. `PostDownloader` handles each post's collection metadata, refresh,
status-cache validation, and media tasks. Duplicate posts already archived
are skipped by the native status cache, while changed posts invalidate that
cache and can be reprocessed. Jobs interrupted by process restart recover as
failed/interrupted records and require an explicit retry; they are not
automatically replayed. Inaccessible items remain classified separately.

One real release-relevant defect was confirmed: when the provider's terminal
page ended before the API-reported total, the downloader only logged a warning
and could emit ordinary completion. That path now returns an incomplete
enumeration error, which the job executor treats as failure/partial according
to persisted media. There is no live creator-wide acceptance in this cycle.
Use only a creator-authorized test collection and platform-permitted retrieval
methods for operator acceptance. Verify page/post counts against the creator's
visible library, mixed media bytes, duplicate hashes, changed/new posts,
inaccessible posts, cancellation, restart/retry, and database integrity.

## Thumbnail evaluation

No application thumbnail pipeline was added. A local synthetic FFmpeg WebP
benchmark used a 1360×1800 test pattern (292,314 byte PNG), one thread, quality
80, compression level 5:

| Maximum dimension | Output dimensions | Output bytes | Encode time | Peak RSS |
| ---: | ---: | ---: | ---: | ---: |
| 320 | 242×320 | 4,176 | 0.07 s | 63,312 KiB |
| 640 | 484×640 | 11,044 | 0.09 s | 64,416 KiB |
| 960 | 726×960 | 20,720 | 0.11 s | 66,776 KiB |

The synthetic test pattern compresses unusually well; these ratios do not
predict real PAH gallery savings. This measured an FFmpeg invocation only, not
an integrated decoder policy. The current application has not demonstrated a
bounded decoded-pixel limit, EXIF orientation/transparency behavior, atomic
thumbnail cache invalidation, or safe malformed-image fallback. Passing
container startup does not validate such a pipeline. Therefore original bytes
and current provider thumbnail behavior are preserved; local thumbnail
generation is deferred as an optional enhancement.

## Historical Milestone 11 dependency security (before Trixie migration)

Fresh npm audits dated 2026-12-23:

| Scope | Total | High | Moderate | Critical |
| --- | ---: | ---: | ---: | ---: |
| Full tree | 11 | 6 | 5 | 0 |
| Production only | 6 | 5 | 1 | 0 |

Production resolutions: Cheerio 1.2.0, cheerio-select 2.1.0, css-select 5.2.2,
css-what 6.2.2, domutils 3.2.2, htmlparser2 10.1.0. npm only offers major
Cheerio downgrade or htmlparser2 12 upgrade paths; none was forced. The
bounded SAX preflight (256 KiB, 1,024 elements, depth 128) is a mitigation for
untrusted post/archive HTML, not remediation. PAH uses fixed selectors; the
DOM traversal advisories are reachable through bounded HTML post parsing and
rendering. The `getFeed()` advisory is not used by PAH. Full-tree-only typedoc/
minimatch/glob issues are development tooling. No critical findings were
reported.

The npm audit totals are package-graph findings, not unique GHSA counts. The
production report is 5 high package findings, 1 moderate and 0 critical. Of the
listed individual advisories, GHSA-42h4-gpjh-8xhf and GHSA-67qx-9g9r-35qr are
high; GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762,
GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp,
GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942 and
GHSA-9j36-46c5-8qff are moderate. The former four descriptions in older
release text were incorrectly labeled high. No dependency fix was forced. A
container limits blast radius but does not remediate these advisories. The
release gate remains fail-closed; deployment remains blocked pending compatible
tested remediation. A separate operator security decision cannot be represented
as a passing audit: the release script has no waiver and remains fail-closed.
Any organizational exception must be separately recorded and does not change
the result of this validation gate.

## Historical security and readiness snapshot (superseded by current update above)

The latest local code build and lint passed. The focused port/origin, release
source-policy, and archive-backup tests passed. The operator must rerun the full
suite outside this Codex sandbox because the sandbox blocks local listeners,
`mkfifo`, and child-process execution used by existing security tests.

| Area | Assessment |
| --- | --- |
| Credential lifecycle | Existing file interfaces are retained. Container cookie mount is read-only, regular-file/no-follow and owner/mode validated. No credentials are copied into images or environment values. Credentials and OAuth tokens remain outside backups. |
| Filesystem | Writable persistence is limited to separate archive-media and application-state mounts; credentials are read-only mounts. Existing archive path checks remain. Downloads and FFmpeg work use temporary paths and promote completed artifacts; manual cleanup must happen only while stopped. |
| Network | Operator-reported production host/private-network canaries were reachable from the host and blocked from the restricted container; corresponding deny counters increased, and DNS/public HTTPS positive controls passed. This is functional evidence for the tested paths, not exhaustive network isolation: IPv6 packet denial, ingress enforcement, and all cross-container paths were not independently exercised. |
| Resources | Independent acceptance verified 2 CPU, 2 GiB memory, 256 PIDs and 128 MiB no-exec tmpfs in the synthetic container. |
| Storage | Synthetic XFS hard-quota enforcement passed with controlled writes, accounting, control, and recovery. Disposable ext4 exhaustion passed SQLite `SQLITE_FULL` preservation/recovery, HTTP responsiveness, and restart/integrity. The source-level ENOSPC regression passed for failure reporting, prior-state preservation, simulated temp cleanup, and retry; actual downloader exhaustion remains pending. Cleanup was independently verified. An operational backup/verification and staged restore using the permanent split archive/state mounts read-only passed for the initialized database only; no downloaded production media was present. Restored split-layout SQLite integrity and unchanged source hashes passed. Active-download consistency, restored application startup on the permanent split layout, scheduling, retention/capacity enforcement, and off-host recovery remain pending. Separate protected backup storage was verified. |
| External processes | FFmpeg remains required. No browser runtime is included; no sandbox is disabled. Deno-dependent embeds are unsupported in the proposed image. |
| Archive safety | Existing URL, redirect, archive path and HTML controls remain. Synthetic archive integrity and import tests remain in regression. |
| Backup/recovery | An operational backup/manifest verification/staged restore using the permanent split mounts read-only passed for the initialized database baseline. Restored split-layout SQLite integrity and unchanged source-file hashes passed. The archive had no downloaded production media; active-download consistency and restored application startup on the permanent split layout remain untested. Scheduling, retention/capacity enforcement, and off-host recovery remain pending, so full production backup/recovery acceptance is not complete. |
| IPv4/IPv6 | Operator-reported production host/private-network canaries were blocked with deny-counter evidence, and DNS/HTTPS controls passed. Actual IPv6 packet denial, ingress enforcement, and all cross-container paths remain unverified. |
| OS image scan | Completed for the accepted image with verified Trivy 0.77.0. It reported zero language-package findings and 3 critical / 41 high unique OS CVEs. The residual disposition and scan procedure are in `RELEASE-OPERATIONS.md`; findings remain present. |

## Historical remaining issues (at the prior validation point)

* **Release blocker:** 5 high-severity production dependency package findings
  remain; the existing audit gate blocks release and does not allow automatic
  waivers.
* **Release blocker:** run the updated staged administrator container
  acceptance for synthetic backup/restore and network canaries. The earlier
  independent acceptance did not include these newly added checks.
* **Release blocker:** scan the exact release image with the signed Trivy
  binary and current advisory data; record and review the report.
* **Release blocker:** production archive filesystem quota provisioning and
  application-level quota-exhaustion recovery have not been accepted. The
  separate synthetic quota enforcement test passed; its ENOSPC result was
  corroborated by exact-limit usage, free-space, unrestricted-control and
  recovery evidence.
* **Recommended improvement:** verify video/audio acceptance with creator-
  authorized material; live media evidence so far is images and ZIP only.
* **Optional enhancement:** add Chromium/Deno to an isolated, separately
  reviewed runtime only if supported content requires those fallbacks.

At the earlier checkpoint recorded by this historical section, no production
deployment had been performed. The current operator-reported image transfer,
import, and pending functional acceptance are stated at the top of this file.
See [RELEASE-OPERATIONS.md](./RELEASE-OPERATIONS.md) for current operator
commands, backup/restore, quota setup, and private access guidance.
