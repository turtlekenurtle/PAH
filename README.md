# Patreon Archive Hub (PAH) 3.9.1

PAH (Patreon Archive Hub) is an independent, security-hardened derivative of
[`patreon-dl`](https://github.com/patrickkfkan/patreon-dl) 3.9.0 for archiving
Patreon posts and media that the operator is authorized to access. It retains
its native downloader as the primary retrieval engine. The accepted hardened
container release is designed for private access; it is not a public or
multi-user service. PAH is not affiliated with Patreon or endorsed by Patreon
or the upstream project authors.

This repository contains the native downloader, CLI/library interfaces, and
local archive web application. The hardened Docker release and its operator
requirements are documented separately below. For upstream GUI software, see
[`patreon-dl-gui`](https://github.com/patrickkfkan/patreon-dl-gui).

## Documentation map

Start with the [documentation index](./docs/README.md). It links the
architecture and threat model, hardening history, supported deployment and
recovery instructions, validation evidence, licensing notices, and support
policy.

| Need | Canonical document |
| --- | --- |
| Install and operate the hardened 3.9.1 container | [Release and operations guide](./RELEASE-OPERATIONS.md) |
| Understand components, trust boundaries, and data flow | [Architecture and threat model](./docs/ARCHITECTURE-AND-THREAT-MODEL.md) |
| Review security changes and their evidence | [Security hardening history](./docs/SECURITY-HARDENING-HISTORY.md) |
| Review release evidence and remaining production acceptance | [Release readiness record](./MILESTONE-12-16-RELEASE-READINESS.md) |
| Review disclosure guidance | [Security policy](./SECURITY.md) |
| Contribute safely | [Contributing guide](./CONTRIBUTING.md) |
| Use the TypeScript library | [Library documentation](./docs/Library.md) |
| Understand support expectations | [SUPPORT.md](./SUPPORT.md) |
| Review project licensing and third-party notices | [LICENSE](./LICENSE), [upstream MIT notice](./LICENSE-MIT-UPSTREAM), [NOTICE](./NOTICE), [dependency inventory](./THIRD-PARTY-LICENSES.md), [licensing notes](./docs/GALLERY-LICENSING-ASSESSMENT.md) |

`PROJECT-STATUS.md` and older milestone files are engineering history, not
current operator instructions. The release and operations guide is the
current operational source of truth.

## Hardened release at a glance

The operator reports the PAH 3.9.1 production image as
`sha256:77cfb654c2afa9dd264d3e7a93ef8beb8fa3574e29b2d0efdc3582da0cb001d4`.
That image uses Debian 13 Trixie, Node.js 24.24.0, and pinned FFmpeg 7.1.6.
The image was built from a dirty checkout before source changes were committed;
it is not established as corresponding to this public source candidate. Review
the release guide for artifact verification, runtime configuration, security
boundaries, and required operator acceptance before use.

The image identifier is an operator-reported production reference, not a
signed source-to-image provenance statement or an artifact download. Obtain
artifacts only through a release channel whose publisher and integrity you can
verify. The current Git history has not been sanitized for publication; do not
mirror or push this development history as a public release.

**Current evidence is not a declaration that the image is vulnerability-free
or production-ready by itself.** Administrator container acceptance passed;
the image scan reported zero language-package findings and still reports
three critical and 41 high unique OS CVEs. Conditional deployment approval
does not mark those packages fixed. Operator-reported production network
canary testing passed with deny-counter evidence and DNS/HTTPS positive
controls. The test did not exhaustively exercise IPv6 packet denial, ingress
enforcement, or every cross-container path. A disposable full-filesystem test
passed SQLite failure/recovery, HTTP responsiveness, and restart integrity.
The focused source-level ENOSPC job regression passed, checking failed/partial
reporting, preservation, simulated temporary-file cleanup, and retry. Real full-filesystem downloader-job behavior and partial-media cleanup remain
pending. The operator now reports PAH 3.9.1 deployed and healthy after a
corrected transactional upgrade; the first attempt automatically rolled back.
Authenticated Safari access through mandatory Cloudflare Access succeeded over
external HTTPS. The tunnel origin is loopback HTTP, and tunnel-side Access JWT
validation is required. This does not establish independent unauthenticated-
access rejection. The operator reports enabled systemd automatic startup with `Restart=no`
unchanged, successful unit/mount-dependency validation, fresh active-state
monitoring, and both automation timers enabled and active. Reboot persistence
remains untested. The monitor treats inactive-but-enabled PAH as a valid stopped
state and does not distinguish intentional maintenance from unexpected
downtime. The operator reports zero new, removed, or escalated Trivy
findings; existing OS findings remain unresolved. Authorized retrieval, gallery
functionality, reboot persistence, scheduled backup execution under 3.9.1,
off-host recovery, and independent unauthenticated-access rejection testing
remain deferred. The candidate was built from a dirty checkout before source
changes were committed, so source-to-image provenance remains unverified.

Operator-reported permanent production Compose syntax and effective-configuration
checks passed. It references the accepted image without a build or automatic
pull and retains the documented non-root, read-only, resource, mount, network,
and healthcheck controls. An operator-reported fail-closed pre-start guard
passed infrastructure-only acceptance, including rejection of a missing
required credential. Synthetic testing later confirmed the ordinary private
credential-file ownership and mode accepted by the application. No real
credential was provisioned or authenticated. The startup guard now passes
synthetic credential-policy acceptance: it checks metadata and host isolation,
while the application independently checks credential contents. This is a
pre-start check, not continuous enforcement. Synthetic permanent systemd
lifecycle acceptance passed for startup, clean shutdown, restart, persistent
state, browser policy, credential compatibility, and runtime restrictions.
The service was subsequently enabled and operator-reported running and healthy.
Reboot persistence and real credential authentication remain unverified;
production functional acceptance is partial, not complete.

### Features
- Access to content the configured downloader credential is authorized to retrieve. It does not grant access to content outside that account's entitlement.
- Download posts by user, in a collection or single post.
- Download products (aka shop purchases)
- Items included in downloads:
    - videos - but see [limitations](#limitations) on Patreon-hosted videos
    - images
    - audio
    - attachments
    - embedded videos
      - YouTube downloader built-in with configurable max resolution
      - Supports [external downloader](#embedded-videos--links---external-downloader)
- Save campaign and content info 
- Extensively configurable
- Browse downloaded content through integrated web server

You can run `patreon-dl` from the command-line or [use it as a library](./docs/Library.md) for your project. Source CLI/library use requires Node.js 20.19 or newer; the current hardened image pins Node.js 24.24.0.

### Limitations

The hardening claims in this README apply to the accepted container when
started with a reviewed configuration. They do not automatically apply to an
ad hoc source-tree CLI or separately installed web server. Keep access
restricted. If using a reverse proxy, set one exact HTTPS origin and require
the proxy or tunnel to authenticate requests before they reach PAH. Host and
Origin checks are not authentication.

Downloader authentication and Patreon OAuth have different purposes. The
native downloader uses its protected credential-file interface. OAuth can
verify identity and memberships, but it does not provide the supported
patron-side post/media retrieval path. Do not treat OAuth success as download
authorization or retrieval success.

The container image does not include Chromium or Deno. Embedded YouTube
retrieval requiring Deno is unsupported in this runtime. Patreon DRM-protected
media may not play after download. The accepted FFmpeg path supports the
documented HLS and downloaded stream formats; DASH/MPD is rejected.
Live acceptance demonstrated image and ZIP retrieval. Embedded audio and video
retrieval have not received live acceptance, and the creator's original image
upload resolution has not been independently established.

**Embedded videos / links**

- Embedded links are not followed; only info about the embed is saved. Exception:
  - YouTube video link - in which case the video is downloaded; or
  - An external downloader is configured for the link provider.

For information on external downloaders, see the [Embedded videos / links - external downloader](#embedded-videos--links---external-downloader) section. Example config is provided for fetching YouTube (replacing the built-in downloader) and Vimeo videos.

**Patreon-hosted videos with DRM protection**

Some videos served by Patreon are now protected with DRM. Because these videos require a real-time decryption key available only during authorized streaming, they cannot be played back normally after being downloaded.

By default, `patreon-dl` will skip DRM-protected content to avoid broken downloads. If you still wish to download these files, you can force the download using:

- CLI: Use the `protected.media` option (see [example.conf](./example.conf)).
- Library: Use the `include.protectedMedia` option (see [documentation](./docs/Library.md)).

### FFmpeg dependency

[FFmpeg](https://ffmpeg.org) is required when downloading:
- videos that are provided only in streaming format; and
- embedded YouTube videos.

Not all video downloads require FFmpeg, but you should have it installed on your system anyway.

### Embedded YouTube videos / links

`patreon-dl` supports downloading embedded YouTube videos or from embedded YouTube video links.

#### Deno dependency

The built-in YouTube downloader runs code retrieved from YouTube or Google servers. If [Deno](https://deno.com/) is installed on your system, it is used to execute this code in a sandbox with no explicit permission grants. If Deno is unavailable or cannot start, script evaluation is blocked. PAH does not fall back to unsandboxed execution. Install Deno before downloading embedded YouTube videos.

When needed, the downloader will attempt to invoke the `deno` command. If Deno is installed but the executable isn’t available in your system’s PATH, specify its location using the `--deno` CLI option or `path.to.deno` config file option:

```
// CLI
$ patreon-dl --deno path/to/deno ...

// Config file
[downloader]
path.to.deno = "path/to/deno"
...
```

#### Premium access / "Login required" error

If you have a YouTube Premium subscription, you can connect `patreon-dl` to your account and download videos at qualities available only to Premium accounts (e.g. '1080p Premium'). You will also need to connect to an account (not necessarily Premium) if you get a "Login required" error message during download.

For CLI users, you would configure `patreon-dl` as follows:

```
$ patreon-dl --configure-youtube
```

### Embedded videos / links - external downloader

You can specify external programs to download embedded videos or from embedded links. For YouTube videos, this will replace the built-in downloader.

See the [example config](./example-embed.conf) on how to configure an external downloader to fetch YouTube, Vimeo and SproutVideo content through [yt-dlp](https://github.com/yt-dlp/yt-dlp). Helper scripts bundled with `patreon-dl` are used in the case of Vimeo and SproutVideo ([patreon-dl-vimeo.js](./bin/patreon-dl-vimeo.js) and [patreon-dl-sprout.js](./bin/patreon-dl-sprout.js) respectively).

## Source CLI installation

The following global npm instructions are for the upstream-compatible source
CLI, not the hardened container release. Running the CLI or web server directly
does not provide the container's read-only root, network namespace, resource
limits, or host firewall policy. Use the [release operations guide](./RELEASE-OPERATIONS.md)
for private deployment.

1. First, install [Node.js](https://nodejs.org). 
2. Then, install [FFmpeg](https://ffmpeg.org) (if you are going to download videos).
3. Then, in a terminal, run the following command:

   ```
   $ npm i -g patreon-dl
   ```

   The `-g` option is for installing `patreon-dl` globally and have the CLI executable added to the PATH. Depending on your usage, you might not need this.

## CLI usage

```
$ patreon-dl [OPTION]... URL
```

### OPTION

| Option    | Alias | Description |
|-----------|-------|-------------|
| `--help`  | `-h`  | Display usage guide |
| <code><nobr>--config-file &lt;path&gt;</nobr></code> | `-C` | Load [configuration file](#configuration-file) at `<path>` for setting full options |
| `--cookie <string>` | `-c` | Disabled by PAH. Plaintext cookie values in CLI arguments and config files are rejected; use the protected credential source described in [security/deployment/README.md](./security/deployment/README.md). |
| `--ffmpeg <path>` | `-f` | Path to FFmpeg executable |
| `--deno <path>` | `-d` | Path to Deno executable |
| `--out-dir <path>` |`-o` | Directory to save content |
| `--log-level <level>` | `-l` | Log level of the console logger: `info`, `debug`, `warn` or `error`; set to `none` to disable the logger. |
| `--no-prompt` | `-y` | Do not prompt for confirmation to proceed |
| `--dry-run`   |      | Run without writing files to disk (except logs, if any). Intended for testing / debugging. |
| <code><nobr>--list-tiers &lt;creator&gt;</nobr></code> | | <p>List tiers for the given creator(s). Separate multiple creators with a comma.</p>The purpose of this is to let you find out what tier IDs to set for `posts.in.tier` filtering option under `include` section of [configuration file](#configuration-file). |
| <code><nobr>--list-tiers-uid &lt;user ID&gt;</nobr></code> | | Same as `--list-tiers`, but takes user ID instead of vanity. |
| <code><nobr>--list-posts &lt;creator&gt;</nobr></code> | | <p>List posts by the given creator(s). Separate multiple creators with a comma.</p> |
| <code><nobr>--list-posts-uid &lt;user ID&gt;</nobr></code> | | Same as `--list-posts`, but takes user ID instead of vanity. |
| `--configure-youtube` | | <p>Configure YouTube connection.</p>`patreon-dl` supports downloading embedded YouTube videos. If you have a YouTube Premium account, you can connect `patreon-dl` to it for downloading Premium-quality streams. You will also need to connect to an account if you get a "Login required" error message during download.|

### URL

#### Supported URL formats

```
// Download products from a creator's shop
https://www.patreon.com/<creator>/shop
https://www.patreon.com/c/<creator>/shop
https://www.patreon.com/cw/<creator>/shop

// Download a single product
https://www.patreon.com/<creator>/shop/<slug>-<product_id>

// Download posts by creator
https://www.patreon.com/<creator>/posts
https://www.patreon.com/c/<creator>/posts
https://www.patreon.com/cw/<creator>/posts
https://www.patreon.com/user/posts?u=<user_id>

// Dowload a single post
https://www.patreon.com/posts/<post_id>
https://www.patreon.com/posts/<slug>-<post_id>
https://www.patreon.com/c/<creator>/posts/<slug>-<post_id>
https://www.patreon.com/<creator>/posts/<slug>-<post_id>

// Download posts in a collection
https://www.patreon.com/collection/<collection_id>

```

#### Custom URLs

Some creators host their Patreon pages on custom domains. You can provide this custom URL to `patreon-dl`, which will download posts from the associated creator.

#### Multiple URLs

You may specify multiple URLs by separating them with a comma. E.g.:

```
// First download posts by johndoe, followed by posts by janedoe.
$ patreon-dl "https://www.patreon.com/johndoe/posts,https://www.patreon.com/janedoe/posts"
```

#### Supplying URLs through file

You can also use a file to supply URLs to `patreon-dl`. For example, you can have a `urls.txt` that has the following content:

```
# Each URL is placed in its own line
# Comments (lines starting with '#') will be ignored

https://www.patreon.com/johndoe/posts
https://www.patreon.com/janedoe/posts

```

You can then pass `urls.txt` to `patreon-dl`:

```
$ patreon-dl urls.txt
```

In this file, you can also override `include` options provided in a [configuration file](#configuration-file) passed to `patreon-dl` (through the `-C` option). `include` options allow you specify what to include in downloads. This overriding mechanism allows you to specify different content to download for each target URL. For example, you might have the following `include` option in your configuration file:

```
...

[include]

# Include posts that belong only to tier ID '-1' (public tier)
posts.in.tier = -1

...
```

Then, in your `urls.txt`, you can override as follows:

```
# URL 1
https://www.patreon.com/johndoe/posts

# Override 'posts.in.tier = -1' in [include] section of configuration file.
# This will cause downloader to download posts from URL 1 belonging to tier with
# ID '123456' or '789100'.

include.posts.in.tier = 123456, 789100

# Other include options - they basically have the same name as those
# in the configuation file, but prepended with 'include.':
#
# include.locked.content
# include.posts.with.media.type
# include.posts.published.after
# include.posts.published.before
# include.campaign.info
# include.content.info
# include.preview.media
# include.content.media
# include.protected.media
# include.all.media.variants
# include.images.by.filename
# include.audio.by.filename
# include.attachments.by.filename
# include.comments

# URL 2 
https://www.patreon.com/janedoe/posts

# If you don't place any 'include.*' statements here, the downloader will use
# options from configuration file or default values if none provided.

# URL 3
...

```

### Directory structure

Content is saved with the following directory structure:
```
out-dir
    ├── campaign
        ├── campaign_info
        ├── posts
        │   ├── post 1
        │   │   ├── post_info
        │   │   ├── images
        │   │   ├── ...
        │   ├── post 2
        │       ├── post_info
        │       ├── images
        │       ├── ...
        ├──shop
            ├── product 1
                ├── product_info
                ├── content_media
                ├── ...
```


### Configuration file

Command-line options are limited. To access the full range of options, create a configuration file and pass it to `patreon-dl` with the (capital) `-C` option.

Refer to the [example config](./example.conf) to see what options are offered. Also see [How to obtain Cookie](https://github.com/patrickkfkan/patreon-dl/wiki/How-to-obtain-Cookie).

Note that you can override an option from a configuration file with one provided at the command-line, provided of course that a command-line equivalent is available. These upstream CLI instructions describe the source/tool interface; they do not replace the hardened container instructions. Do not pass credentials as command-line arguments. PAH rejects plaintext cookies in CLI arguments and configuration files.

## Browsing downloaded content

`patreon-dl` comes with a web server that allows you to browse downloaded content. To start the web server:

```
$ patreon-dl-server [OPTION]
```

### OPTION

| Option    | Alias | Description |
|-----------|-------|-------------|
| `--help`  | `-h`  | Display usage guide |
| `--data-dir <dir>` |`-i` | Directory containing downloaded content. Default: current working directory |
| `--port <number>` |`-p` | Web server port. Default: `3000`, or a random port if `3000` is already in use. |
| `--log-level <level>` | `-l` | Log level of the console logger: `info`, `debug`, `warn` or `error`; set to `none` to disable the logger. Default: `info` |
| `--log-file <file>` | `-f` | Save logs to `<file>`. |


### Example usage

Say you downloaded something with `patreon-dl`:

```
$ patreon-dl -o "C:\PatreonDownloads" <url>
```

This will download content to `C:\PatreonDownloads`. To view the downloaded content, start `patreon-dl` server as follows:

```
$ patreon-dl-server -i "C:\PatreonDownloads"

...info: Web server is running on <URL>
```

Note the URL shown in the output. Open this URL in a web browser to begin viewing the downloaded content.

> Keep the archive interface behind a private access boundary. PAH does not
> provide multi-user authentication, and browser Host/Origin checks are not
> authentication. A domain deployment is supported only when Cloudflare Access
> is mandatory at the edge and the Tunnel validates Access JWTs before proxying
> to PAH. Do not expose the origin or add an unreviewed proxy.

The local archive interface includes a **Download manager** page for queueing supported Patreon URLs, tracking job status, and importing a file explicitly downloaded by the user through Patreon’s normal member interface. Imports preserve file bytes and add creator/post metadata to archive search; the import limit is 128 MiB. PAH does not read browser session data. See [Milestone 7](./security/MILESTONE-7.md) for historical file-type and acceptance details. The account panel separately verifies the protected downloader credential and supports optional Patreon OAuth identity/membership verification. OAuth does not retrieve post/media content. Live OAuth identity and membership verification succeeded in Milestone 5.3; this does not establish authenticated media retrieval. Plaintext cookies supplied through CLI arguments or config files are rejected; use the protected credential-file interface described in the [release operations guide](./RELEASE-OPERATIONS.md).

## Changelog

3.9.1
- Fix "initial data not found" error for certain targets ([#134](https://github.com/patrickkfkan/patreon-dl/issues/134)).
- Fix order of images in post content ([patreon-dl-gui#60](https://github.com/patrickkfkan/patreon-dl-gui/issues/60)).
- Support `media.index` field in `media.filename.format`.
- Handle conditional separators properly in filename format patterns.
- Browse: use slugified links.
- Minor bug fixes.

See the [full changelog](./CHANGELOG.md) for older versions.

---
PAH is distributed under **GNU GPL version 3 only** (`GPL-3.0-only`), including
the combined derivative that contains the production LightGallery 2.8.3 UI.
The LightGallery vendor states that GPLv3-compatible projects may use it under
GPLv3 terms. The original upstream `patreon-dl` project is MIT-licensed; its
complete MIT license text and notice are preserved in
[LICENSE-MIT-UPSTREAM](./LICENSE-MIT-UPSTREAM). This project is an independent
derivative, not an upstream release or an endorsement by the original author.
See [NOTICE](./NOTICE) and the [dependency license inventory](./THIRD-PARTY-LICENSES.md)
for third-party terms and attribution. A distribution of an executable or
container must also comply with GPLv3 source and notice requirements; the
existing production image is not represented as built from this source commit.
