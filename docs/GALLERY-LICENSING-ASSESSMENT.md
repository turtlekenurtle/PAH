# Gallery licensing and distribution decision

## Current dependency and approved distribution direction

The production UI imports `lightgallery@2.8.3` in `MediaGrid.tsx`,
`MediaGallery.tsx`, and `PostCard.tsx`, including its React adapter and
thumbnail, zoom, and video plugins. The upstream licensing page states that
LightGallery is GPLv3 and is available without a commercial license when the
project is distributed under GPLv3-compatible terms. It offers commercial
licenses for projects not distributed under those terms; its extended license
category applies to products that create copies using LightGallery. The
applicability of a particular plan to a PAH distribution has not been decided.

The combined PAH 3.9.1 distribution is now marked `GPL-3.0-only`. This is the
operator-approved direction for an open-source distribution that retains
LightGallery. The full GPLv3 text is the top-level `LICENSE`. The complete
original upstream MIT text is separately preserved in `LICENSE-MIT-UPSTREAM`;
the original copyright/permission notice is not removed. No commercial license
was purchased and no gallery replacement was made.

The LightGallery vendor states that open-source projects distributed under a
GPLv3-compatible license may use LightGallery under GPLv3. The repository's
lockfile declares GPLv3 for `lightgallery@2.8.3`, and the production UI imports
the core, React adapter, and gallery plugins. The combined derivative is
therefore offered under GPLv3-only, subject to the third-party terms and
notices recorded in `NOTICE` and `THIRD-PARTY-LICENSES.md`.

## Previously assessed alternatives (not selected)

| Option | License evidence | Function and accessibility | Security, maintenance, and effort | Assessment |
| --- | --- | --- | --- | --- |
| Retain LightGallery 2.8.3 | GPLv3 under the vendor's current terms, or a commercial license under vendor terms | Current implementation already uses React, mobile gallery, image zoom, thumbnails, and video plugins; existing behavior and tests are the reference | Lowest engineering risk. Requires an explicit GPL-compatible distribution decision or valid commercial license. Keep upstream notices. | Technically lowest change; legal decision blocks publication. |
| PhotoSwipe 5.4.4 | Project site identifies MIT | Image lightbox, responsive image loading, zoom/gesture support. Its v5 page says the built-in caption feature was removed due to accessibility problems; a caption plugin/custom design needs review. No built-in video capability is identified in the core page. | No GPL conflict indicated by the vendor; would require a new React adapter/integration, bespoke video handling, and focused keyboard/screen-reader/mobile regressions. | Good image-focused option; larger behavioral gap for PAH's video and thumbnail UI. |
| Viewer.js | GitHub repository identifies MIT | General JavaScript image viewer. Existing React composition would need a wrapper. The repository's stated scope is image viewing; video is not a built-in equivalent. | A permissive option, but gallery ordering, React lifecycle, keyboard, screen-reader, touch, and lifecycle cleanup all require validation in PAH. | Smaller licensing barrier; not feature-equivalent without extra work. |
| Yet Another React Lightbox (YARL) | Upstream repository identifies MIT | Built for React and current documentation lists keyboard, pointer, touch, responsive images, optional video, zoom, and thumbnails plugins. | Closest conceptual match. New dependency graph and integration still need security review, license inventory, accessibility checks, mobile browser testing, and functional regression work. | Strongest candidate for a future replacement evaluation; not approved or tested in PAH. |
| Obtain a LightGallery commercial license | Vendor offers commercial plans; exact plan and distribution rights require vendor/rights-holder confirmation | Keeps current feature set and implementation | Lowest code compatibility risk, but cost, scope, redistributability, and license terms must be reviewed and documented. | Requires operator approval and vendor terms; no purchase has occurred. |

## Compatibility review and scope

The dependency inventory covers all 730 lockfile package-path records (384
distinct production name/version nodes and 322 development/build/optional
path records). Its declarations fall into MIT, ISC, Apache-2.0, BSD-2-Clause,
BSD-3-Clause, BlueOak-1.0.0, Python-2.0, CC-BY-4.0, WTFPL, public-domain,
GPLv3, 0BSD, and OR/AND expressions composed from those terms. The
permissive licenses are compatible with GPLv3; Apache-2.0 is GPLv3-compatible.
The Blue Oak Council says it sees no incompatibility between BlueOak 1.0.0 and
GPLv3. GNU identifies WTFPL v2 as GPL-compatible. Python-2.0 is a
development/build-tool declaration, not a production dependency. CC-BY-4.0 is
declared by the development/build-only `caniuse-lite`; its package data is not
included in the public source export or production closure. `deep-freeze`
declares public domain. For `sanitize-filename`, the upstream expression is
`WTFPL OR ISC`; the inventory preserves both choices and the ISC option is
compatible. No dependency override or version change was made.

This assessment is a package-level compatibility review, not a legal opinion
or a substitute for inspecting all source-level copyright notices when a
redistribution includes installed dependency sources or generated assets.
Redistributors must retain each dependency's own notices and license texts.
`NOTICE` calls out the major frontend dependencies and their attribution;
the complete lockfile-derived table identifies the full package set and
declared licenses. Packages that declare a license but ship no root notice in
the package metadata remain a review caveat for an actual binary/package
redistribution. This public source export does not include `node_modules`,
`dist`, or the accepted production image.

The upstream repository identifies Patrick Kan as author and uses MIT terms.
PAH retains the original MIT notice and links to the upstream repository while
identifying itself as an independent derivative. This does not assert that
the upstream author contributed to or endorses PAH changes.

Any replacement evaluation must cover image and video posts, thumbnail and
zoom controls, captions, gallery ordering, close/navigation behavior,
keyboard-only use, accessible names and focus return, touch gestures on mobile,
archive links/downloads, malformed or unavailable media, and current
dependencies. It must also rerun build, lint, full tests, browser acceptance,
license inventory, and vulnerability audits. No claim is made about the
security superiority of any candidate.

## Sources

- [LightGallery license terms](https://www.lightgalleryjs.com/docs/license/)
- [GNU GPLv3 license](https://www.gnu.org/licenses/gpl-3.0.html)
- [GNU license compatibility guide](https://www.gnu.org/licenses/quick-guide-gplv3.html)
- [Blue Oak Model License FAQ](https://blueoakcouncil.org/license-faq)
- [GNU WTFPL v2 compatibility entry](https://www.gnu.org/licenses/license-list.html#WTFPL)
- [Original patreon-dl repository and license](https://github.com/patrickkfkan/patreon-dl)
- [PhotoSwipe project and license](https://photoswipe.com/)
- [Viewer.js repository and license](https://github.com/fengyuanchen/viewerjs)
- [Yet Another React Lightbox project](https://yet-another-react-lightbox.com/)
- [Yet Another React Lightbox source license](https://github.com/igordanchenko/yet-another-react-lightbox/blob/main/LICENSE)

## Final disposition

GPLv3-compatible distribution retaining LightGallery is the selected project
license direction. The root package metadata uses SPDX `GPL-3.0-only`, the
full GPLv3 text is distributed at the repository root, the original upstream
MIT license remains available as `LICENSE-MIT-UPSTREAM`, and third-party
licenses/attributions are summarized in `NOTICE` and the package inventory.
No legal incompatibility was found in the reviewed package declarations.
Publication remains conditional on exact-export secret scanning, an
independent licensing/security review, and operator completion of GitHub
private vulnerability reporting. This report does not claim that production
image provenance has been established.
