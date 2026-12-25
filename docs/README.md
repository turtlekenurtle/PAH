# PAH documentation index

This index describes the PAH 3.9.1 release and its recorded acceptance limits. Start with
the root [README](../README.md) for capabilities and limits. For a private
deployment, read the complete [release and operations guide](../RELEASE-OPERATIONS.md)
before installing or starting a container.

## Core documents

| Topic | Document | Scope |
| --- | --- | --- |
| Project overview and quick limits | [README](../README.md) | Product capabilities, CLI/library context, and accepted container summary |
| Components and trust boundaries | [Architecture and threat model](./ARCHITECTURE-AND-THREAT-MODEL.md) | Data flow, identities, storage, network, and security assumptions |
| Security change history | [Security hardening history](./SECURITY-HARDENING-HISTORY.md) | Issues, changes, rationale, and evidence, with historical milestones labeled |
| Installation, configuration, validation, operations, recovery | [Release and operations guide](../RELEASE-OPERATIONS.md) | Canonical procedure for an independently operated deployment |
| Release status and acceptance evidence | [Release readiness record](../MILESTONE-12-16-RELEASE-READINESS.md) | Current accepted evidence and pending production acceptance |
| Public candidate test record | [3.9.1 candidate validation](./PUBLIC-RELEASE-VALIDATION.md) | Exact source-export validation, skips, and evidence boundaries |
| Vulnerability reporting | [Security policy](../SECURITY.md) | Private-reporting-channel limitation and safe disclosure expectations |
| Contribution workflow | [Contributing](../CONTRIBUTING.md) | Development setup, validation, and safe synthetic testing |
| Third-party licensing | [Dependency inventory](../THIRD-PARTY-LICENSES.md), [gallery assessment](./GALLERY-LICENSING-ASSESSMENT.md) | GPLv3-only combined distribution, upstream MIT notice, and locked dependency license inventory |
| Library API | [Library documentation](./Library.md) | TypeScript/JavaScript library use |
| License and bundled notices | [LICENSE](../LICENSE), [NOTICE](../NOTICE) | Project terms and third-party attributions |
| Support expectations | [SUPPORT.md](../SUPPORT.md) | Self-managed and self-supported project policy |
| Change history | [CHANGELOG](../CHANGELOG.md) | Historical changes by release and milestone |
| Browser-assisted archive experiment | [Historical feasibility note](./browser-gallery-handoff.md) | Not a supported retrieval provider; native downloader remains primary |

## Validation material

The `security/` tree contains regression tests, integration tests, source
policy checks, and deployment validators. Tests use synthetic inputs unless a
test explicitly states otherwise. Read the test source and the matching
release-guide section to understand what each check proves. A passing unit or
synthetic container check alone does not establish production host containment
or end-to-end Patreon retrieval. Current operator-reported production network
canary results and their untested boundaries are summarized in the release
readiness record. The startup guard checks credential metadata and host
isolation; the application independently validates contents. The guard is a
pre-start check, not continuous enforcement. The operator reports the permanent
service enabled and running after lifecycle acceptance; reboot persistence,
authorized retrieval, and independent unauthenticated-access rejection remain
unverified.

The `PROJECT-STATUS.md` file and milestone notes are chronological engineering
records. Older entries can describe superseded states. Use the release guide
for current operating instructions and the release readiness record for the
current evidence boundary. Neither document grants permission to access
content or infrastructure.

The development Git history contains sensitive information from earlier
private notes. Current documentation has been sanitized, but current-file
sanitization does not remove information from prior commits. Do not publish or
mirror that history. A future publication should be built from an explicit
reviewed source allowlist without carrying old Git history, scanned for
credentials and infrastructure identifiers, checked for required license and
notice files, and independently reviewed before any remote is configured.
Do not claim source-to-image provenance unless an independently verified
attestation establishes it.

## Evidence labels

Current documents distinguish implementation, synthetic testing, administrator
validation, operator-reported production state, and production functional
acceptance. These are different evidence levels. The operator reports three
critical and 41 high unique OS findings in the accepted image; none is
described as fixed. Scheduled 3.9.1 backup execution, off-host recovery,
reboot persistence, and authorized end-to-end retrieval remain pending.
