# Milestone 7: browser-assisted member archival

## Implemented workflow

PAH now has an **Import a member download** form in the existing download
manager. From Safari on the iPad, a member can download an original file using
Patreon’s normal authenticated interface, then select the resulting file in
the PAH form and provide the creator name, creator page URL, post URL, and post
title. PAH streams the file into its archive and saves a searchable post and
attachment record in the existing SQLite archive. The file bytes are not
transcoded.

Import accepts PDF, EPUB, TXT, RTF, DOC, ZIP, 7Z, JPEG, PNG, GIF, MP3, M4A,
MP4, and MOV files up to 128 MiB. It checks a fixed extension allowlist and
signatures for supported formats, rejects unsafe filenames and Patreon URLs,
uses a server-generated destination beneath `imports/`, creates files with
private permissions, and rejects existing destinations. The file stream is
bounded by both declared and observed size. SHA-256 hashes are stored in a
small local index; a repeat file is reported as a duplicate and is not copied
again. Imported files are served through PAH’s existing safe archive media
handler, which serves non-image/audio/video formats as downloads and does not
execute imported content.

The import endpoints use the existing browser-origin middleware and POST
checks. The browser sends the selected file bytes to the same-origin PAH
server; it never sends or reads Patreon cookies, tokens, or session storage.
Metadata intents are single-use and expire after ten minutes. Up to twenty
pending intents are allowed per server process.

## Browser download integration feasibility

Chromium’s DevTools Protocol documents `Browser.setDownloadBehavior`,
`Browser.downloadWillBegin`, and `Browser.downloadProgress`. A future isolated
Chromium instance can use a dedicated PAH-managed download directory and
report completion from those events. The protocol’s completed event may
include a file path, though the protocol says that path is not guaranteed.
This is a documented mechanism for downloads initiated through Chromium; it
does not grant Patreon access or bypass a browser download restriction.

PAH does not launch or integrate an isolated Chromium browser in this
milestone. That would need an interactive display/input path for sign-in and
member navigation. CDP download events alone do not provide a browser UI to an
iPad, and exposing a remote-debugging endpoint would add a sensitive control
surface. No VNC or remote-debugging listener was added. The implemented Safari
download plus local file picker works without VNC: Patreon access stays in
Safari and PAH receives only the file the user explicitly selects.

## Synthetic tests and limits

`security/member-archive-import.test.mjs` uses synthetic PDF bytes. It checks
byte-preserving import, post/creator metadata indexing, duplicate detection,
traversal and unsupported-file rejection, signature validation, and symlinked
or hard-linked destination rejection. A mocked CDP download event pair is also
used to exercise a dedicated-directory completion fixture; it does not
represent an integrated Chromium feature. The existing archive browser and
media handlers provide search and safe file serving; no Patreon member content
was retrieved or used in testing.

This import workflow proves local archive ingestion only. It does not prove
that PAH’s downloader or OAuth can retrieve member-only originals. Actual
authorized retrieval remains unverified.

## Live acceptance procedure

1. Open the loopback PAH app in Safari through the existing Termius SSH
   forwarding. Keep using the existing non-public setup.
2. In Patreon, open a non-sensitive post you can access as a member and that
   has an explicitly downloadable original attachment. Use Patreon’s normal
   download action. Do not copy private URLs into PAH.
3. Return to PAH’s Download manager. Under **Import a member download**, enter
   the creator name, creator page URL if known, exact post URL, and post title.
   Select the file Safari saved in Files and tap **Import into archive**.
4. Confirm the completion message. Open the creator in PAH’s archive browser,
   find the imported post by title/search, and download/open the archived
   attachment. Compare its filename and byte size with the saved original.
5. Repeat the import with the same file to confirm PAH reports a duplicate.
   Do not share the file or screenshots containing private URLs.

Record local import acceptance separately from retrieval acceptance. The user
must first demonstrate the normal Patreon download in Safari; the synthetic
tests are not evidence of live member access.

## Validation command

From the repository root:

```sh
npm run build && npm run lint && node --test security/*.test.mjs security/*.integration.mjs
```

Run the command in the existing unprivileged development environment if the
Codex sandbox blocks local HTTP integration or browser startup.

## References

- [Chromium DevTools Protocol: Browser downloads](https://chromedevtools.github.io/devtools-protocol/tot/Browser/)
- [Patreon Help: post attachments](https://support.patreon.com/hc/en-us/articles/360038247591-Posting-images)
- [Patreon Help: supported post file formats](https://support.patreon.com/hc/en-us/articles/204606055-What-file-formats-are-supported-for-posts)
