# MLibrary 1.7.0 — Immersive reading and chapter navigation

- **Fullscreen:** hides the reader toolbar and Android system bars, with swipe-to-reveal system controls and an accessible exit button. Browsers use the Fullscreen API where supported, with a focused layout fallback.
- **Interactive page folds:** drag a page edge to control the fold in text, EPUB and PDF readers, including Arabic right-to-left editions. Android handles sit inside the system gesture inset so a page fold does not trigger Back. Drag back to cancel; reading progress changes only when the fold completes. Buttons also turn pages. Settled pages retain selection, highlights and OCR; reduced-motion mode uses direct page changes.
- **Chapters:** search EPUB tables of contents (including nested entries), PDF outlines and existing text sections. Jump to and bookmark chapters independently of page bookmarks. EPUBs without a table of contents fall back to spine sections; PDFs without an outline keep ordinary page bookmarks.
- **Cover choices:** Book details → Find alternate covers. Choose an Open Library edition cover, restore the original or use the generated library cover. Choices persist with the book and its backups/sync. Cover changes never replace the book file; the API needs no private key.
- **Source reliability:** coalesced searches, bounded partial/stale caches, combined cancellation/deadlines, host pacing and Retry-After cooldowns. Community metadata refreshes use conditional requests, preserve each failed source, reject suspicious shrinkage and replace snapshots atomically.
- **Recovery:** failed or unavailable reading attempts offer an explicit Open source button. Android's publisher browser now supports DOAB/OAPEN downloads and returns successful files to MLibrary. Other publisher hosts use external download/share. Browser verification remains user-assisted and provider-dependent.

The [dated audit](SOURCE-AUDIT-1.7.md) covers every listed source with representative books and searches. Gutenberg currently returns maintenance errors; OAPEN, Gallica live services and QDL have verification barriers. These are not advertised as universally working downloads. Existing offline files remain readable.

## Installation

Install **MLibrary-1.7.0.apk** over the previous GitHub APK without uninstalling. It uses the same development certificate and Android version code **11**. `SHA256SUMS.txt` identifies the exact file. Existing shelves, quotes, downloaded books and backups remain compatible.

This update publishes the GitHub APK. A new Play-signed AAB requires the original private upload keystore, which is not part of the restored Git checkout, and a Play Console account.

## Verification

The release asset `validation-1.7.json` records production builds, backend/browser regressions, live source/cover checks and Android checks. The new browser cases cover fullscreen restoration, EPUB/PDF chapter bookmarks, dragging/cancelling folds, forward/backward English and Arabic navigation, cover persistence/reset, and explicit source recovery. Android checks use an isolated API 35 emulator.
