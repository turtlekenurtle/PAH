# PAH security hardening history

This page summarizes the 3.9.0 hardening work; individual milestone sections
are historical and retain the results recorded at that time. Current 3.9.1
production state, release identifiers, and remaining acceptance limits are in
[RELEASE-OPERATIONS.md](../RELEASE-OPERATIONS.md) and
[MILESTONE-12-16-RELEASE-READINESS.md](../MILESTONE-12-16-RELEASE-READINESS.md).
The 3.9.1 deployment is operator-reported healthy and accessible through an
authenticated HTTPS route. This does not establish reboot persistence, real
credentialed retrieval, or off-host recovery. Existing critical/high OS
findings remain present. This page does not replace the detailed procedures in
[RELEASE-OPERATIONS.md](../RELEASE-OPERATIONS.md). Historical milestone files
may contain old status statements; current evidence is summarized here and in
the [release readiness record](../MILESTONE-12-16-RELEASE-READINESS.md).

| Original risk or limitation | Change in the candidate | Rationale | Evidence and remaining limit |
| --- | --- | --- | --- |
| Plaintext cookie arguments/config values could leak through process inspection, shell history, or logs. | The PAH credential provider accepts protected files and rejects plaintext cookie values in CLI/config inputs. | Keep long-lived downloader credentials out of arguments, frontend APIs, logs, and persistent job storage. | Synthetic source/security tests and administrator mount checks passed. Operators still provision and rotate credentials securely. |
| Authenticated requests could cross an unexpected redirect/origin. | Redirect and request-origin decisions are constrained and fail closed. | Do not forward credentialed requests outside allowed Patreon destinations. | Source-policy and integration coverage; no permission to bypass provider access restrictions. |
| Untrusted post HTML could consume excess resources or create unsafe links/markup. | Bounded HTML checks, parse5 fragment parsing, explicit traversal, URL validation, and sanitization. | Bound parser input and preserve archive rendering/search behavior without a general selector engine. | Parser, hostile-input, archive API, and HTTP tests use synthetic content. Limits do not make all native or JS parsing defects impossible. |
| Jobs could fail at empty-archive startup, be misreported, or lose state across restart. | Existing SQLite initialization/migration flow and persisted job outcomes/progress were corrected. | Make startup and completion reflect archive evidence rather than credential presence or terminal event alone. | Regression and integration suites passed; administrator acceptance verified SQLite integrity and restart recovery. |
| FFmpeg could probe broader inputs or nested protocols than PAH intends. | Built-in tasks use explicit demuxers, narrow protocol restrictions, strict segment extension checks, and reject DASH/MPD. | Reduce formats and nested requests reachable through PAH's built-in processing routes. | Pinned FFmpeg 7.1.6 acceptance: five pass, zero fail, zero skip. The external-downloader path remains separate. This is mitigation, not an OS-library fix. |
| Mutable/unpinned packaging and build tooling in runtime increased drift and attack surface. | Multi-stage Docker build, immutable Node Trixie base digest, dated signed Debian snapshot, pinned FFmpeg, production dependency install, and npm/npx removed at runtime. | Reproduce the accepted package set and minimize runtime tooling. | Administrator build/acceptance passed for the accepted image. Later releases must refresh/verify snapshots and repeat acceptance and scan. |
| Runtime process could write application code or use broad container privileges. | Root-owned readable application tree; non-root runtime; read-only root; dropped capabilities; no-new-privileges; seccomp; CPU/memory/PID/tmp limits; no host network/socket. | Restrict filesystem writes and process authority. | Admin tests passed under two non-root identities. These controls are not a VM boundary and do not remove host-kernel risk. |
| Persistent jobs and archives require a recoverable state boundary. | Separate archive/state mounts and backup/verify/staged-restore helper with manifest hashes and SQLite integrity checks. | Make backups consistent and avoid overwriting a live archive during restore. | Synthetic container backup/restore and media hashes passed. Production backup, restore, disk-full, and reboot checks remain pending. |
| OS vulnerability scan contained critical/high findings. | Trixie migration and FFmpeg/package snapshot updates reduced findings; application exposure was assessed and FFmpeg policy tested. No advisory was suppressed. | Apply compatible vendor package updates and record actual residual exposure. | Final scan: zero language-package findings; three critical and 41 high unique OS CVEs remain. Conditional operator risk approval is recorded. Findings are not fixed. |

## Validation evidence hierarchy

* **Implemented:** source and configuration contain the described control.
* **Regression-tested:** synthetic unit/integration tests exercise the
  specified case.
* **Administrator-validated:** privileged container/package checks passed in
  the release validation environment.
* **Operator-reported:** a production preparation/configuration fact was
  reported by the operator but is not a functional test result.
* **Production accepted:** an actual production-path functional test passed.

Do not promote evidence from one category to another. The accepted image was
imported into production, but production application startup and end-to-end
acceptance remain pending.
