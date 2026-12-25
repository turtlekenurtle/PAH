# Historical experimental systemd deployment (not the PAH 3.9.0 deployment)

> **Archived design note.** This file describes an earlier experimental
> systemd deployment and is not a supported installation procedure for PAH
> 3.9.0. The accepted release is a hardened Docker container. Use the current
> [release and operations guide](../../RELEASE-OPERATIONS.md) and
> [architecture/threat model](../../docs/ARCHITECTURE-AND-THREAT-MODEL.md).
> Do not install or enable the old unit based on this historical note.

Do not install on the production host. Use a disposable VM with no shared folders, no host credentials, no unrelated overlay-network agent, and a hypervisor firewall denying access to the host and private networks. The unit is a template, not a validated installer. Build and audit first using ../validate-online.sh. Install reviewed application files under /opt/pah, root-owned and not writable by the service; provision a dedicated non-login service account and /var/lib/pah (0700). Use a reviewed targets.txt with authorized creator URLs. For an ordinary private credential file, require ownership by the service identity and no group/other permission bits; mode 0400 is the documented setting. The earlier mode 0600 example is incompatible with the current private-file reader. Use synthetic credentials until runtime validation passes. Adjust /usr/bin/node to the trusted system Node path. Do not use a user-writable runtime. No timer or automatic startup is supplied.

The service denies private, loopback, link-local, CGNAT and other listed IPv4 ranges and all IPv6 using systemd cgroup IP filtering. It requires working cgroup BPF enforcement and a public DNS resolver configured in the test VM (local stub DNS may fail). It does not restrict public destinations or prevent exfiltration to public hosts. AF_UNIX remains available; the VM boundary is essential. Browser sandbox and Deno compatibility remain untested. Output is suppressed at journal level to avoid accidental credential logging; archive logs may still exist. State directory is writable, so enforce a VM disk quota separately. The unit does not encrypt credentials. Do not treat syntax verification as proof of enforcement.

Before real credentials: test effective network denies from the actual service cgroup, including child processes, DNS rebinding, IPv6 and host access; verify public HTTPS succeeds; inspect filesystem access and logs; validate build and dependency audit; test downloads with authorized content. If BPF is unavailable or any deny fails, stop. Never weaken isolation just to make a download succeed.

Update v0.7: the current unit uses encrypted credentials (the earlier plaintext description above is historical). See V06-REVIEW.md and V07-REVIEW.md for credential and probe limitations. Use a dedicated disposable VM disk with a fixed maximum capacity for initial tests; no application quota is enforced.

## v0.8 credential compatibility update

The credential reader now distinguishes private credential files
from systemd-managed credential mounts.

The separate native systemd credential source uses a root-owned 0550
credentials directory and root-owned 0440 credential file on a protected
read-only tmpfs. These are systemd-managed credentials, not ordinary private
files passed through `PAH_COOKIE_FILE`; keep their reader paths and permission
contracts distinct.

Do not chmod or chown systemd-managed credentials to satisfy
the ordinary private-file policy.

Synthetic service integration must pass before real credentials
are provisioned. Host-key encryption is not equivalent to
full-disk encryption or TPM-backed protection.

The deployment remains experimental and is not released.

## Milestone 11B.9: Protected Deployment

- Protected Node.js v24.24.0 runtime installed.
- Official release signature and archive hash verified.
- Root-owned application deployment validated.
- Native SQLite and deployed CLI operational.
- Actual encrypted systemd credential mount validated
  using synthetic credentials.
- Restricted gateway DNS and public TLS validated.
- Patreon returned HTTP 200 without authentication.
- Seven restricted connection attempts unsuccessful.
- Controlled-listener tests previously verified
  network filtering and child-process inheritance.
- Global DNS and host firewall unchanged.
- Permanent systemd service installed and inactive.
- No real credentials provisioned.
- Authenticated pilot remains pending.
- Release remains unpublished.

The gateway IP exception is not port-specific.
The host firewall is required to restrict gateway
access to DNS. Public destination exfiltration is
not comprehensively prevented by this profile.

Database schema migration remains deferred.
