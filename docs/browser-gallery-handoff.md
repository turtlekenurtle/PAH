# Historical browser gallery handoff feasibility

> This is a historical feasibility record, not a supported PAH 3.9.0
> retrieval provider. The accepted native downloader remains primary. The
> record below is intentionally generalized and contains no post URL, local
> workstation path, account identifier, or content hash.

## Independently verified live acceptance

The account owner manually opened an authorized member post in graphical
Chromium and confirmed 32 visible gallery images. The browser harness reported
32 images, with gallery thumbnails and an enlarged display image. Using
Chromium's normal viewer and **Save image as**, the owner saved a PNG at
1360 × 1800. One archived image matched that manually saved file byte-for-byte.
The creator's original upload resolution remains unknown.

This is evidence that the user can save a displayed member image through the browser UI. The original upload resolution is unknown; these observations do not establish original-quality retrieval. The save action was performed manually by the account owner. It is not evidence that PAH automated the live download.

## Handoff implementation

`BrowserGalleryHandoffService` is a local-only archive boundary for completed files. It accepts ordered image streams and bounded post metadata; it has no browser handle, media URL, cookie, token, or network fetch capability. It validates safe filenames, supported image signatures and formats, exact byte counts, dimensions, and size limits. It stores blobs under a SHA-256-derived name and persists post image records with order and dimensions in the existing archive database. Repeated bytes share one stored blob while each gallery position remains represented. The upstream downloader remains independent and unchanged.

The service is currently a tested handoff component, not an end-to-end Chromium provider or an exposed web route. Chromium's normal download completion events and a dedicated download directory can supply files to a local process without exporting authentication material. A future bridge should pass completed local files and user-confirmed post metadata to this service, then submit archive work through the existing job manager. It must not resolve or rewrite protected media URLs, read browser storage, or retry blocked requests through another path.

## Platform authorization

Membership access proves what the account can view in the interface; it does not itself authorize automated collection. Patreon’s current [Security Policy](https://www.patreon.com/policy/security) says not to “crawl, scrape or otherwise index information on Patreon” and says a useful feature may be allowed only after checking with Patreon. This makes creator-wide enumeration and indexing require prior platform approval. The policy does not clearly define whether a user-directed save action for one already-open post is exempt. Obtain written guidance/permission from Patreon before automating even one-post retrieval; do not infer permission from successful rendering or a normal UI control.

The confirmed browser-supported action is the account owner's manual use of Chromium's **Save image as**. No PAH-controlled live image download action has been demonstrated. Original-quality retrieval, unattended creator-wide enumeration, pagination, and incremental synchronization remain unverified and blocked pending platform authorization and a supported retrieval method.

## Synthetic regression coverage

`security/browser-gallery-handoff.test.mjs` uses synthetic PNG data to verify exact byte preservation, image dimensions, post/creator metadata, gallery order, hash deduplication, and rejection of invalid filenames, ordering, signatures, and lengths. `security/browser-pipe-poc.mjs` separately tests private pipe transport, browser sandbox checks, gallery inventory (including gallery siblings outside the text container), delayed/dynamic controls, and local synthetic downloads. These tests establish local mechanics only, not Patreon permission or live retrieval.

## External validation

The browser-pipe harness was a controlled development experiment, not part of
the supported container deployment. Its old invocation depended on a specific
graphical lab and persistent profile and has intentionally been removed from
this general-purpose documentation. Do not launch another browser against an
operator profile or automate Patreon actions without prior platform
authorization.

The manual browser save establishes only that a user could save the displayed
image through Chromium. It does not establish that PAH can automate the action,
that the saved dimensions are the creator's original upload, or that
creator-wide enumeration is permitted.
