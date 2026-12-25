# Changelog

## PAH 3.9.1 (operator-reported production deployment)

- Prepare an independent GPL-3.0-only source distribution that retains the
  LightGallery UI; preserve the upstream `patreon-dl` MIT text and attribution.
- Replace the unverified GitHub brand SVG in the sidebar with a plain-text
  link to the upstream project. This source distribution change has not been
  rebuilt into or deployed as the existing production image.

- Add optional exact HTTPS reverse-proxy origin support through
  `PAH_EXTERNAL_ORIGIN`; unset behavior remains loopback-only.
- Permit only a narrow cross-site top-level document GET for an explicitly
  configured external origin to support authenticated Access login returns.
  POST requests still require the exact matching Origin, and cross-site
  subresources remain rejected.
- Keep Cloudflare Access authentication outside PAH; deployment requires an
  Access policy and Tunnel-side JWT validation before requests reach PAH.
- Record operator-reported completion of the corrected ten-stage production
  upgrade. The first attempt failed and automatically rolled back; the
  corrected retry succeeded. The executed upgrade script SHA-256 is
  `99cf61c116d6371fb0055253eca9113e6de2e2c9cca858043881e51f50f73ada`.
- Record authenticated Safari access through mandatory Cloudflare Access over
  external HTTPS. The tunnel origin remains loopback HTTP. Host/Origin checks
  are not authentication; tunnel-side Access JWT validation remains required.
- Reconcile production Compose, startup guard, and monitor references to 3.9.1;
  the backup runner remains unchanged for existing-snapshot compatibility.
  Private configuration hashes remain outside this repository.
- Record operator-verified systemd automatic startup configuration and
  successful active-state monitoring. `Restart=no` remains unchanged; mount
  dependencies and systemd validation passed, and both automation timers remain
  enabled and active. Reboot persistence is still untested. The monitor accepts
  inactive-but-enabled service state as stopped and does not determine whether
  downtime is intentional.
- Record the operator-reported Trivy comparison: zero new, removed, or
  escalated findings. Existing OS findings remain; they are not described as
  fixed. No clean-tree build or cryptographic source-to-image attestation is
  claimed because the candidate was built before its source changes were
  committed from a dirty checkout.
- Defer authorized retrieval, gallery functionality, reboot persistence,
  scheduled backup execution under 3.9.1, off-host recovery, and independent
  unauthenticated-access rejection testing.

## PAH 3.9.0 private release candidate (2026-12-24)

- Record accepted source bundle SHA-256
  `c64a5563eed7a216040dc1ab9c84023ada8ddd36bd7b2877d1e557a66786bf7b`, image
  ID `sha256:f2a937e6d0b6febd74136b67c0101ce8dc27344e8d98f51ae3e6957a67cb6f7e`,
  and sanitized CVE evidence SHA-256
  `48b94fd69cb604b50bee76b026bb60c1b91e53b40f2f15213bda0ece59079cac`.
- Record passed consolidated administrator acceptance and pinned FFmpeg 7.1.6
  acceptance (5 passed, 0 failed, 0 skipped), zero language-package findings,
  zero production npm audit findings, and the remaining 3 critical / 41 high
  OS CVEs. Findings remain present and are not described as fixed.
- Record operator-approved conditional production deployment with residual OS
  risk. Production deployment and host-level network, storage exhaustion,
  backup/restore, reboot, and application acceptance remain in progress.
- Record production as a direct Docker deployment sharing the Linux host
  kernel; the isolated security lab remains a validation environment only.
- Record verified release transfer and import of the accepted image as
  `pah:3.9.0-accepted`. The temporary read-only SFTP authorization was revoked
  and its keypair removed; the dedicated service identity and archive
  permission boundaries were verified. The application has not been started,
  and production functional acceptance remains pending.
- Record operator-reported synthetic runtime acceptance on a matching configured port,
  including Host/Origin status behavior, SQLite integrity, DNS/HTTPS controls,
  and least-privilege runtime checks. The temporary container was removed and
  did not mount the production archive. Production egress-deny, storage
  exhaustion, backup/restore, reboot, and full application acceptance remain
  pending; OAuth still requires port 3000.
- Keep earlier milestone entries as historical validation records.
- Add a linked public documentation index, architecture and threat model,
  security hardening history, and self-support policy. Generalize operational
  UID/GID examples and remove specific lab/post details from historical docs.

## Unreleased - Milestone 11

- Added bounded preflight checks for Cheerio input: 256 KiB, 1,024 elements,
  and 128 nesting levels. Over-limit downloaded post content is replaced before
  inline media and text extraction; archive rendering uses the same fixed notice.
- Added a separately persisted effective job-wide transfer rate alongside the
  active-transfer average.
- Recorded current dependency audit findings, Cheerio mitigation limits, and
  release readiness blockers in `security/milestone-11.md`.

## Unreleased - v0.8.0-alpha

### Milestone 10: job metrics and incremental outcomes

- Separate task-completed file bytes, verified pre-existing content bytes, and
  observed network bytes from byte-based downloader progress. Archive bytes are
  no longer used as a network-rate numerator.
- Report `up_to_date` when accessible media is verified in the archive and no
  new content media was needed. Older jobs keep their historical fields; new
  metric fields remain unavailable on migrated records.
- Count completed gallery images, attachments, video, audio, thumbnails,
  campaign assets, and metadata separately. Retry and cancellation task events
  do not inflate completed or skipped file counts.
- Keep provider thumbnails unchanged. Synthetic FFmpeg measurements showed the
  size trade-off for 320/640/960-pixel WebP output, but the application does
  not have a portable, bounded image-decoding pipeline; local conversion was
  not enabled. Existing `include.mediaThumbnails=false` remains the supported
  way to omit provider thumbnails for future downloads.
- Preserve the upstream request concurrency and pacing settings; only synthetic
  local task-event benchmarking was performed.

See `security/milestone-10.md` for metrics definitions, benchmark results, and
thumbnail security assessment.

### Milestone 9.1: integration contract updates

- Update the HTTP regression to expect the current `preview_only` result for a
  fresh preview-only job, while preserving legacy persisted `preview` rows.
- Align browser acceptance with the download manager's current preview status
  label; mobile and desktop layout checks remain in place.

### Milestone 9: archive startup and retrieval reporting

- Initialize the archive database and existing migrations when starting the web
  server against an empty archive directory. Reject unsafe database paths and
  report startup failures with fixed diagnostic codes.
- Classify download completion from downloader target/task outcomes and media
  records verified in the archive. Report unknown progress as indeterminate,
  with discovered/completed/failed/skipped file counts, verified media bytes,
  elapsed time, and available transfer-rate samples. No whole-job percentage or
  ETA is shown because creator pagination has no known total-work boundary.
- Anchor relative persisted media paths to the archive root during completion
  verification. A synthetic fixture caught and corrected a regression where
  valid archived files could be classified as metadata-only.
- Keep provider-supplied thumbnail behavior unchanged. The 40 MiB thumbnail
  footprint indicates the selected provider thumbnails are substantial; local
  resizing requires an explicit image-processing runtime and synthetic fixture
  evaluation before it can safely replace upstream-compatible behavior.
- Record prior live acceptance separately: 32 unique PNG gallery files were
  retrieved at 1360 × 1800, each 8-bit RGB; one matched the browser-saved
  reference byte-for-byte. The creator's original upload resolution remains
  unverified. No live credentials or Patreon requests were used for Milestone 9.

Validation: `security/web-server-startup.test.mjs`, `security/download-job-manager.test.mjs`, and
`security/authorized-download.test.mjs` cover the focused startup and outcome
changes. See `security/milestone-9.md` for full validation and limitations.

### Browser gallery handoff feasibility

- Record owner-confirmed live browser viewing of 32 gallery images and one
  manually saved PNG, while leaving original upload quality unverified.
- Add a local browser-download handoff that preserves bytes, dimensions,
  gallery order, post metadata, and SHA-256 blob deduplication in the archive.
- Keep this handoff separate from the upstream downloader. Automated live
  retrieval and creator-wide indexing remain unimplemented pending Patreon
  authorization; see `docs/browser-gallery-handoff.md`.

### Milestone 7: browser-assisted member archival

- Add a loopback, same-origin iPad file-import workflow for files the user
  explicitly downloads through Patreon. Imports preserve bytes and store
  creator, post, and attachment metadata in the searchable archive.
- Validate metadata, filename, format signatures and a 128 MiB size limit;
  use generated private paths and SHA-256 duplicate detection.
- Keep browser authentication in Safari. Isolated Chromium download-event
  integration was evaluated but is not implemented.
- Add synthetic import tests for metadata indexing, byte preservation,
  duplicates, malformed files, and symlinked destinations.

Validation and live acceptance steps: see `security/MILESTONE-7.md`. The
synthetic tests do not demonstrate live member retrieval.

### Milestone 6: authorized member archival feasibility

- Treat an explicitly reported inaccessible target as a failed downloader job;
  a normal downloader end event no longer turns an access denial into a
  completed job.
- Add mocked regression coverage for inaccessible member content and expired
  protected credentials. Preview and original media continue to use separate
  archive locations, and cache visibility changes invalidate prior status.
- Document upstream compatibility, the live acceptance boundary, supported
  member-side alternatives, and the need for an actual authorized retrieval
  before claiming original media archival works.

Validation: see `security/milestone-6.md`. Tests use synthetic credentials and
mocked downloader events only; no live member media was retrieved.

### Milestone 5.3: live OAuth acceptance and content feasibility

- Record user-verified Patreon OAuth identity and membership acceptance from
  Safari on a physical iPad through Termius forwarding: four memberships,
  one active membership, and accepted token response fields. No token or
  credential values were retained in this record.
- Confirm that OAuth expiry is calculated as the relative `expires_in`
  lifetime in seconds, including long provider-issued lifetimes; missing
  expiry remains unknown, and unrepresentable or invalid values fail closed.
- Record the API boundary: membership scopes do not establish access to
  creator posts. Patreon documents `campaigns.posts` separately, and the
  available evidence does not establish patron-side access to subscribed
  campaigns. Authenticated media retrieval remains unverified.
- Add regression coverage for ordinary and long expiry values, absent and
  invalid expiry, numeric overflow, expiration, and restart behavior.

The live OAuth acceptance is separate from synthetic tests. It proves account
identity and membership verification only, not post/media content retrieval.

### Milestone 3: persistent download management

- Persist credential-free job history in the existing SQLite archive database.
- Recover queued jobs after restart and mark interrupted active jobs failed.
- Reject duplicate active targets, cap history, and support up to three
  explicit retries for failed or cancelled jobs.
- Report monotonic task progress, cancellation, archive storage usage, and
  preview-only versus credentialed-attempt completion explicitly. Credential
  use is not presented as proof of access to individual items.
- Distinguish unconfigured credentials, expired credentials, insufficient
  permissions, and verification service errors.
- Add retry and storage controls to the responsive download manager.
- Add focused persistence, HTTP, and browser acceptance regressions.
- Document an OAuth v2 design and its client, permission, and token-storage
  gates. Interactive authorization is not implemented.

Validation: core and web builds passed. Focused manager and API tests passed.
Loopback HTTP and browser acceptance could not run in this sandbox because
network interface inspection is denied; one consolidated external command is
provided in the milestone report. No live authenticated retrieval is claimed.

### Account connection and download manager foundation

- Added a protected account connection provider with explicit status,
  verification, expiry handling, and safe unavailable responses.
- Added a bounded in-memory download queue with target validation, progress,
  cancellation, completion, and generic failure reporting.
- Added loopback API endpoints and a React download management page.
- Reused the protected credential source, Downloader, Fetcher policies, and
  existing browser-origin middleware. No dependency changes.
- Plaintext Patreon cookies supplied through CLI or config remain rejected.

Validation: core and web builds passed. Provider, queue, and handler tests
passed with synthetic credentials and mocked verification responses. A
loopback HTTP integration run is blocked in this sandbox because binding to
127.0.0.1 returns `EPERM`; the API handlers are covered directly. No live
authenticated retrieval was attempted or verified.

### URL and Deno behavior corrections

- Recognize creator-prefixed Patreon post URLs in both `/c/<creator>/posts/...`
  and `/<creator>/posts/...` forms, including slugged and numeric post IDs.
- Correct the Deno warning and user documentation: YouTube script evaluation
  is blocked when Deno is unavailable; there is no unsandboxed fallback.
- Added URL normalization regression cases and warning text coverage.

Validation: core and web builds passed. The targeted URL and source policy
tests passed. An explicit runtime check confirmed evaluation is rejected when
Deno is unavailable. The full security suite is limited by the sandbox denying
the existing FIFO test's `mkfifo` subprocess (`EPERM`).

Git branch creation is blocked because `.git` is mounted read-only in the
development environment; changes are currently uncommitted on the existing
`development/v0.8.0-alpha` checkout.

### Milestone 10E.10 - Browser acceptance closure

Date: 2026-12-22

### Completed changes

- Native HTML5 playback for downloaded post videos.
- Redundant filter URL navigation prevented.
- Oversized search rejection verified through the frontend.
- Browser HTTP 400 response verified.
- Exact error response independently verified with bounded HTTP.
- Visible frontend error and normal search recovery verified.
- PDF downloads remain local and iframe-free.
- Archive sanitization and gallery security retained.
- Existing browser sandbox and security policies retained.

### Validation

| Validation suite | Result |
| --- | --- |
| Node regression | 930/930 passed |
| HTTP and synthetic archive integration | 156/156 passed |
| Populated browser acceptance | 22/22 passed |
| Sandboxed browser regression | 43/43 passed |

Total passing test entries across these suites: 1151.

### Known limitations and deferred work

- Legacy database foreign-key mismatches require a separate
  versioned migration and remain deferred.
- Native WebM playback is validated. Other codecs depend
  on browser support.
- Advanced FTS operators are intentionally not interpreted.
- Oversized search acceptance uses a frontend URL rather
  than typing all characters individually.
- JavaScript bundle optimization remains deferred.

### Release status

Synthetic browser acceptance is complete for the tested
archive and runtime.

Authenticated pilot remains pending.

This checkpoint is not a production release.


### Milestone 10E development checkpoint

#### Security

- Added archive HTML sanitization at the API presentation boundary.
- Added archive URL validation and local media link reconstruction.
- Replaced automatic external embeds with passive metadata and
  approved external links.
- Escaped gallery captions to prevent archived titles from being
  interpreted as executable HTML.
- Added bounded literal full-text search expressions.
- Rejected duplicate, malformed and excessive search parameters.
- Added controlled HTTP 400 responses for invalid searches.
- Removed optimistic post rendering in favor of sanitized API responses.

#### Functionality

- Corrected ambiguous SQLite search column references.
- Added deterministic alphabetical and chronological content ordering.
- Corrected internal BM25 relevance ordering.
- Improved previous and next post navigation.
- Added search request error presentation and recovery handling.
- Changed PDF presentation to direct local downloads.
- Removed optional Video.js configuration from local media galleries.

#### Validation

- Node regression: 930 of 930 passed.
- HTTP and synthetic archive integration: 156 of 156 passed.
- TypeScript and production builds passed.
- Earlier sandboxed browser regression: 43 of 43 passed.
- Earlier Python archive security regression: 10 of 10 passed.
- Populated browser acceptance remains incomplete.

#### Known limitations

- Downloaded video gallery playback requires correction.
- Invalid search browser acceptance requires correction.
- Legacy database schema 1.2.0 contains foreign-key mismatches.
  A versioned migration is deferred.
- Advanced raw FTS5 operators are not exposed through literal search.
- External embeds are not loaded automatically.
- PDFs are downloaded rather than displayed in embedded frames.

This is an unreleased development checkpoint, not a release.

3.9.0
- Fix "initial data not found" error for certain targets ([#134](https://github.com/patrickkfkan/patreon-dl/issues/134)).
- Fix order of images in post content ([patreon-dl-gui#60](https://github.com/patrickkfkan/patreon-dl-gui/issues/60)).
- Support `media.index` field in `media.filename.format`.
- Handle conditional separators properly in filename format patterns.
- Browse: use slugified links.
- Minor bug fixes.

3.8.1
- YT embeds: obtain images directly from YT instead of Patreon API data, since the latter could give 0-byte content ([@Fabelwesen](https://github.com/Fabelwesen) - [#120](https://github.com/patrickkfkan/patreon-dl/issues/120)).

3.8.0
- Add support for custom URLs (creators hosting Patreon pages on their own domains) ([@lucasoskorep](https://github.com/lucasoskorep) - [PR #129](https://github.com/patrickkfkan/patreon-dl/pull/129)).
- Fix YT download errors ([#132](https://github.com/patrickkfkan/patreon-dl/issues/132)).
- Browse: set title tag based on content ([#127](https://github.com/patrickkfkan/patreon-dl/issues/127)).
- CLI: add `--list-posts` / `--list-posts-uid` ([#126](https://github.com/patrickkfkan/patreon-dl/issues/126)).

3.7.1
- Check and skip download of Patreon-hosted videos that are protected by DRM; add `include.protectedMedia` / `protected.media` option.
- Fix campaign not found when targeting collections ([#124](https://github.com/patrickkfkan/patreon-dl/issues/124)).

v3.7.0
- Vimeo download script: fetch full player URL ([#118](https://github.com/patrickkfkan/patreon-dl/issues/118))
- Fix downloaded posts missing content / teaser ([@Fabelwesen](https://github.com/Fabelwesen) - [#119](https://github.com/patrickkfkan/patreon-dl/issues/119))
- Add "max content width" option to browse settings ([#122](https://github.com/patrickkfkan/patreon-dl/issues/122))
- Map inline post links to local server routes (contrib by [@Fabelwesen](https://github.com/Fabelwesen) - [#121](https://github.com/patrickkfkan/patreon-dl/issues/121))
- Support additional fields in `media.filename.format` ([patreon-dl-gui#51](https://github.com/patrickkfkan/patreon-dl-gui/issues/51))
- YT downloader: fix error in n/sig decipher function extraction

v3.6.1
- Fix Embedly download script error on retrying with alternative URL.

v3.6.0
- Browse: affix nav links (previous / next post) to viewport bottom if post content overflows ([patreon-dl-gui#41](https://github.com/patrickkfkan/patreon-dl-gui/issues/41))
- Fix error when Deno path contains spaces ([patreon-dl-gui#42](https://github.com/patrickkfkan/patreon-dl-gui/issues/42))
- Add SproutVideo download script ([patreon-dl-gui#43](https://github.com/patrickkfkan/patreon-dl-gui/issues/43))
- Fix YouTube download returning "auth required" error

v3.5.0
- Add support for downloading from "shop" URLs (e.g. `https://www.patreon.com/<creator>/shop`). This will download all products from a creator's shop.
  - Add `productsPublished` / `products.published.after` / `products.published.before` option to set publish date criteria of products included in download.
  - Since `stopOn` / `stop.on` option now also applies to products, the `postPreviouslyDownloaded` and `postPublishDateOutOfRange` values have been deprecated in favor of `previouslyDownloaded` and `publishDateOutOfRange`, respectively.
- Add Collections support. Collection info is now saved when downloading posts. This means you can browse posts by collection. ([#107](https://github.com/patrickkfkan/patreon-dl/issues/107))
- (Browse) Add search functionality ([#106](https://github.com/patrickkfkan/patreon-dl/issues/106))
- Add Tags support. Tag info is now saved when downloading posts. This means you can filter posts by tag.
- Add `include.mediaThumbnails` option

v3.4.0
- Fix "no posts found" on "cw" pages ([patreon-dl-gui#30](https://github.com/patrickkfkan/patreon-dl-gui/issues/30))
- Fix YouTube streams returning 403 error ([patreon-dl-gui#31](https://github.com/patrickkfkan/patreon-dl-gui/issues/31))
- Add `pathToDeno` / `--deno` / `path.to.deno` option (used by built-in YouTube downloader)
- Merged PRs:
  - Allow directory to be a symlink ([@piperswe](https://github.com/piperswe) - [#101](https://github.com/patrickkfkan/patreon-dl/pull/101))
  - Add Github actions ([@piperswe](https://github.com/piperswe) - [#102](https://github.com/patrickkfkan/patreon-dl/pull/102))
  - Add `maxVideoResolution` / `max.video.resolution` option to limit video downloads to a maximum resolution (see [example.conf](./example.conf)) ([@eisenbruch](https://github.com/eisenbruch) - [#105](https://github.com/patrickkfkan/patreon-dl/pull/105)) - extended to include site-hosted videos

v3.3.1
- Fix bugs affecting library usage:
  - `DB.getInstance()` returning same instance despite different DB path
  - `API.getInstance()` returning same instance despite different DB instance
  - DB not closed when downloader ends or web server stops

v3.3.0
- Fix:
  - YouTube stream fetching error ([patreon-dl-gui#28](https://github.com/patrickkfkan/patreon-dl-gui/issues/28))
  - Unsupported option error with FFmpeg v7.1.0 ([#97](https://github.com/patrickkfkan/patreon-dl/issues/97))
- Browse:
  - Add next / previous links to post page ([#93](https://github.com/patrickkfkan/patreon-dl/issues/93))
  - Fix media filter error when tier selected but not "Post"
- Process linked attachments in body of posts ([patreon-dl-gui#27](https://github.com/patrickkfkan/patreon-dl-gui/issues/27))
- Some DB optimizations (contrib by @[piperswe](https://github.com/piperswe) - PR #[95](https://github.com/patrickkfkan/patreon-dl/pull/95))

v3.2.1
- Fix log file path sometimes not sanitized properly on Windows
- API: add support for passing request options to `getCampaign()`
- CLI: add support for using request options from conf file when running with `--list-tiers` / `--list-tiers-uid`

v3.2.0
- Fix:
  - "Initial data not found" error in `patreon.com/cw` pages ([#85](https://github.com/patrickkfkan/patreon-dl/issues/85)) and custom-domain pages
  - FFmpeg v7.x compatibility issues ([#86](https://github.com/patrickkfkan/patreon-dl/issues/86))
  - Dry-run mode executing ops that should have been skipped
  - Wrong log file path returned in some cases
  - Various YouTube downloading issues
- Add:
  - Support passing options to `yt-dlp` in Vimeo download script
  - Support case-sensitivity flag in `config.include.mediaByFilename` options
- Browse:
  - Show inline images within post body
  - Show YouTube embed HTML content if video not downloaded ([#87](https://github.com/patrickkfkan/patreon-dl/issues/87))
  - Display "show more" toggle for long post bodies
- API:
  - `Downloader.getCampaign(params)`: enable lookup by `params.campaignId`

v3.1.0
- Defer database initialization until downloader starts
- UI: fix post column width possibly exceeding screen width
- Add `request.userAgent` option

v3.0.0
- Add support for browsing downloaded content through integrated web server. Note: this feature will not work for downloads made with previous versions of `patreon-dl`.

v2.4.3
- Fix YouTube embeds failing to download due to YT changes
- Add fallback download logic to Vimeo download script
- Fix error when downloading video ([#75](https://github.com/patrickkfkan/patreon-dl/issues/75))

v2.4.2
- Fix YouTube embeds failing to download due to YT changes
- Fix slow YouTube downloads ([#66](https://github.com/patrickkfkan/patreon-dl/issues/66))
- Other minor fixes

v2.4.1
- Fix Vimeo download script obtaining and downloading from player URL in embed HTML ([#65](https://github.com/patrickkfkan/patreon-dl/issues/65))
- Add `post-url` and `cookie` to available external downloader exec params
- API changes (non-breaking):
  - Expose `cookie` in `DownloaderConfig`


v2.4.0
- Support additional URL format: `https://www.patreon.com/cw/<creator>/posts`
- Add `stopOn` option ([#63](https://github.com/patrickkfkan/patreon-dl/issues/63))
- Add `proxy` option ([#62](https://github.com/patrickkfkan/patreon-dl/issues/62))
- Fix Vimeo download script
- Fix YouTube embeds failing to download due to YT changes
- API changes (non-breaking):
  - Expose `URLHelper`, `FetcherError`
  - Add `getDefaultDownloaderOptions()`
  - `ConsoleLogger` / `FileLogger`: add `getDefaultConfig()`
- Required Node version bumped to v20.18.1 or higher

v2.3.0
- Add `podcast` type to `include.postsWithMediaType` option
- Add `include.comments` option
- Fix videos not downloaded in podcast-type posts ([#56](https://github.com/patrickkfkan/patreon-dl/issues/56))

v2.2.0
- Widen scope of external downloaders to any type of embed (previously only works for video embeds) ([#51](https://github.com/patrickkfkan/patreon-dl/issues/51))
- YouTube downloading now covers embedded YT links
- Fix attachment filenames sometimes have wrong extension

v2.1.1
- Fix multiple abort signal listeners triggering warning ([#48](https://github.com/patrickkfkan/patreon-dl/issues/48))
- Fix YouTube embeds failing to download due to YT changes ([#50](https://github.com/patrickkfkan/patreon-dl/issues/50))
- Fix inline images of posts sometimes missing from downloads
- Fix status cache: target marked as downloaded without errors despite having errors at task creation stage

v2.1.0
- Fix attachment downloads following API changes ([#40](https://github.com/patrickkfkan/patreon-dl/issues/40))
- Add support for URL format: `https://www.patreon.com/c/<creator>/posts`
- Check and resolve conflicting destination paths ([#38](https://github.com/patrickkfkan/patreon-dl/issues/38))
- Parse inline content media ([#40](https://github.com/patrickkfkan/patreon-dl/issues/40))

v2.0.0
- Replace [node-fetch](https://github.com/node-fetch/node-fetch) with Fetch API; required Node.js version bumped to v18 or higher.
- Update dependencies and libraries
- New `include` options:
  - `include.postsPublished` ([#29](https://github.com/patrickkfkan/patreon-dl/issues/29))
  - `include.mediaByFilename` ([#33](https://github.com/patrickkfkan/patreon-dl/issues/33))
- Bug fixes:
  - 403 error when downloading YouTube embeds
  - Only first of multiple targets downloaded ([#26](https://github.com/patrickkfkan/patreon-dl/issues/26))

v1.7.0
- Download next batch of posts before expiry of 'next' URL (fixes [#22](https://github.com/patrickkfkan/patreon-dl/issues/22))
- Add `--dry-run` / `dryRun` option
- Support URL format `https://www.patreon.com/posts/<post_id>`

v1.6.2
- Fix 'campaign ID not found' error due to Patreon changes

v1.6.1
- Fix file extension sometimes missing ([#20](https://github.com/patrickkfkan/patreon-dl/issues/20))

v1.6.0
- Add external downloader support for embedded videos

v1.5.0
- Add support for fetching by user ID instead of creator vanity ([#18](https://github.com/patrickkfkan/patreon-dl/issues/18)):
  - Support URL format `https://www.patreon.com/user/posts?u=<user_id>`
  - Overload `PatreonDownloader.getCampaign()` to take `userId` arg
  - CLI: add `--list-tiers-uid`

v1.4.0
- Add ability to filter posts by tier ([#8](https://github.com/patrickkfkan/patreon-dl/issues/8))
- CLI:
  - Add `--list-tiers`
  - Add support for target-specific `include` options
  - Print summary at the end for multiple target URLs ([#13](https://github.com/patrickkfkan/patreon-dl/issues/13))

v1.3.0
- Add support for multiple target URLs
- Add `content.publishDate` field to the content dir name format ([PR #12](https://github.com/patrickkfkan/patreon-dl/pull/12) by [kazuoteramoto](https://github.com/kazuoteramoto))
- Bug fixes

v1.2.2
- Fix wrong file extension for some content types
- Fix YouTube API requests throwing errors due to YT changes

v1.2.1
- Bug fixes

v1.2.0
- Add support for granular control over:
  - posts to include in download based on type of media contained
  - the type of media to download
- Bug fixes

v1.1.1
- Fix initial data parsing following Patreon changes

v1.1.0
- Add support for downloading embedded YouTube videos

v1.0.1
- Fix missing types when importing as library
- Fix link in this README

v1.0.0
- Initial release

## PAH v0.8.0-alpha - Credential compatibility

- Separate ordinary private credential validation from
  systemd-managed credential validation.
- Preserve strict ownership and permissions for private files.
- Require protected root-owned systemd credential mounts.
- Reject ordinary directories impersonating systemd credentials.
- Retain bounded reads, symlink and hard-link protections,
  control-character rejection and ambiguous-source rejection.
- Synthetic systemd integration remains a deployment gate.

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

## Milestone 11C - Live downloader validation

Date: 2026-12-22

- Permanent systemd service passed synthetic credential,
  filesystem restriction, DNS and HTTPS validation.
- Interactive browser login succeeded inside the lab VM.
- Unauthenticated live dry-run completed 47 media tasks
  with zero reported errors and no archive files written.
- Live unauthenticated download completed 63 media tasks
  with zero reported errors in approximately 65 seconds.
- Persistent archive files and SQLite database verified.
- SQLite integrity check passed.
- Locked post content was identified as inaccessible.
  Retrieved post images were classified as previews.
- Authenticated downloader retrieval remains unverified.
- Live CLI tests ran outside the permanent systemd
  sandbox under the dedicated service account.
- Creator-prefixed post URLs require normalization.
- Legacy Deno warning requires correction and review.
- Temporary VNC and restricted SSH forwarding were
  configured for interactive browser access.
- Temporary browser infrastructure cleanup remains pending.
- Frontend development and domain integration deferred.
- Release status: NOT RELEASED.
