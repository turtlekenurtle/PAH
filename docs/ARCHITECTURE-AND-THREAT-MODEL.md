# Architecture and threat model

## Intended use

PAH 3.9.1 is intended for private, single-operator personal archival. The
operator submits a creator, collection, product, or post URL. The retained
native upstream downloader requests content using a protected credential,
enumerates supported targets, parses post data, and saves media plus metadata
to a local archive. The web application searches and browses that archive and
provides persistent download-job status. It is not a multi-user service, a
public hosting product, or an authorization bypass.

Only content the operator is entitled to access and retrieve may be archived.
An account's ability to view content does not automatically authorize
automated collection. Operators must follow applicable platform terms and
creator permissions.

## Components and data flow

1. **Operator interface.** The operator uses a local browser or an approved
   private HTTPS reverse-proxy route. The container publishes only a
   host-loopback port. If a proxy is used, it must authenticate requests before
   forwarding them; Host/Origin checks are not authentication.
2. **Job manager.** The UI submits an approved URL to the persistent job
   manager. Jobs are stored in application state and execute through the
   existing native downloader.
3. **Credentialed retrieval.** The downloader reads the protected cookie
   credential file through the existing provider interface. Request code
   applies redirect and origin policy. It enumerates pages and parses returned
   metadata and post content. Remote HTML and media are untrusted inputs.
4. **Media processing.** The downloader selects supported media tasks. Built-in
   FFmpeg paths select explicit input formats and enforce narrow protocol and
   extension policies. DASH/MPD is not a supported PAH input. The configured
   external-downloader path is separate and must be reviewed and restricted by
   the operator; it is not covered by the built-in FFmpeg input-policy tests.
5. **Archive and state.** Original media, derived metadata, and SQLite state
   are persisted in separate writable mounts. The state mount overlays
   `/archive/.patreon-dl`. The database is not a credential store. PAH does not
   automatically delete archived content.
6. **Archive browsing.** The local web UI reads archived metadata/media and
   applies application Host and Origin checks using the configured server
   port. Keep it private even with those checks; they are browser request
   protections, not user authentication.
7. **Optional OAuth.** The separate Patreon OAuth provider verifies an account
   identity and membership status. It does not retrieve posts or media and is
   not the downloader authentication provider. Its callback is hardcoded to
   `http://127.0.0.1:3000/auth/patreon/callback`, and startup rejects OAuth
   configuration when the application server uses a different port. The
   callback's port and the effective server port must match; do not disable
   Host/Origin checks or rewrite the callback through a proxy to work around
   this limitation.

## Current release evidence boundary

The operator reports that the 3.9.1 production upgrade and authenticated
external browser access succeeded. The accepted image and release-source
identifiers are recorded in [RELEASE-OPERATIONS.md](../RELEASE-OPERATIONS.md),
but the image was built from a dirty checkout before its corresponding source
changes were committed. There is no verified source-to-image attestation.
Reboot persistence, scheduled backup execution under 3.9.1, off-host recovery,
authorized content retrieval, gallery functionality, and independent
unauthenticated-access rejection remain unverified. The production image scan
reported three critical and 41 high unique OS findings; these are unresolved
OS packages, not fixed vulnerabilities.

## Trust boundaries

| Boundary | Trusted for | Not trusted for |
| --- | --- | --- |
| Operator workstation | Explicit actions and local access | Safe handling unless operator controls it |
| Patreon and other remote responses | Transported content only | HTML structure, media bytes, redirects, completeness, or authorization beyond provider response |
| PAH process | Enforcing application policy | Immunity from parser, dependency, or native-code defects |
| FFmpeg and other native code | Processing only accepted local/remote media paths | Safe processing of arbitrary inputs or immunity from OS CVEs |
| Container | Resource and filesystem namespace restrictions | A separate kernel boundary; containers share the host kernel |
| Host OS, Docker Engine, firewall | Enforced host-level controls | Protection if misconfigured, unmaintained, or compromised |
| Archive/backup filesystems | Durable capacity boundary when correctly mounted and enforced | Automatic recovery from full disks or corrupted hardware |

Production is a Docker container directly on a Linux host, sharing its kernel
with other services. The development/security-lab VM is not a production
boundary. Host network containment, mount configuration, storage limits,
reboot ordering, and Docker daemon security must be accepted on the actual
production host.

## Security objectives and controls

The principal objectives are to keep credentials private; limit the impact of
malformed remote content and native media tools; prevent container access to
host, LAN, metadata, or unauthorized IPv6 destinations; contain resource and
storage consumption; preserve archive integrity; and make failure/recovery
observable.

The accepted image runs with a non-root numeric identity, read-only root
filesystem, dropped capabilities, `no-new-privileges`, seccomp, CPU/memory/PID
limits, bounded no-exec temporary storage, and no Docker socket or host
network. Application code is root-owned and non-writable. The cookie and
optional OAuth client files are mounted read-only with strict ownership/mode
checks. The Compose host bind is loopback-only; a separate bridge and host
firewall policy are required for production egress containment. The archive
mount must live on capacity-controlled storage. Bind mounts alone do not
provide quotas.

Parser input is bounded and sanitized. Job state is persistent and recovered
after restart. FFmpeg's tested input restrictions are compensating controls;
they do not patch the underlying Debian libraries or prove every vulnerable
library code path unreachable.

## Credentials and authentication

The native downloader requires an operator-provisioned protected credential
file. It must remain outside Git, image layers, Compose command arguments,
logs, and the archive, and must be mounted read-only. Do not extract session
secrets from an existing browser profile or pass plaintext cookie values as
arguments or configuration text. If an operator cannot provision the required
credential through an authorized supported process, credentialed retrieval is
not ready to use.

For the ordinary `PAH_COOKIE_FILE` source, the file must be owned by the
container runtime UID and grant no permissions to group or other users; mode
`0400` is the documented deployment setting. A native systemd credential is a
separate source with a distinct, systemd-managed read-only mount contract. Do
not apply systemd credential ownership/modes to an ordinary bind-mounted file.
Synthetic compatibility acceptance passed for the ordinary private-file
configuration; this does not establish real credential authentication or
production credential provisioning.

OAuth is optional identity/membership verification only. A successful OAuth
identity response does not establish post/media access or replace the
downloader credential. OAuth client material is separate protected input; no
OAuth tokens are stored in the archive database.

## Security limitations

The accepted image scan reported zero language-package vulnerabilities and
still reported three unique critical and 41 unique high OS CVEs. The operator
approved conditional deployment with residual OS risk. Those findings are not
fixed or suppressed. The npm production audit was clean; its fail-closed
critical/high policy remains separate from OS image findings.

The exact FFmpeg 7.1.6 acceptance passed five tests with no skips. It covered
valid synthetic TS and fMP4 HLS and rejection of malformed input, MPD and
disguised MPD data. This is bounded evidence for those application paths, not
a blanket proof that `libxml2` or all OS code is unreachable.

No container control eliminates shared-kernel risk. No current evidence makes
the deployment suitable for unrestricted public exposure. Operators remain
responsible for host updates, firewall correctness, storage capacity,
credential rotation, backups, monitoring, and incident handling.
