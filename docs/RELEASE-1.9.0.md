# MLibrary 1.9.0 — A calmer, faster reading room

The home screen now puts your current book within reach, with an evergreen and ivory palette, refreshed app icons, compact mobile navigation, collection shortcuts, and real library/reading totals. My Library gains local title/author/tag search, sorting, and a compact list alongside the cover grid. French and Arabic layouts remain supported.

## Reading and navigation

- Returning to a tab restores its scroll position. Screen changes use short transitions and honor reduced-motion preferences; scrolling stays native.
- PDF pages share a bounded render queue and raster cache. Page mode prepares the next page during idle time, and page-fold previews reuse rendered pages. Scroll mode shares a visibility observer and prepares nearby page dimensions before drawing.
- Jump directly to a PDF page. Chapter entries show their starting page where the document provides it, and the footer includes the current chapter.
- Reading progress writes are buffered during navigation, then flushed when closing or backgrounding the reader. Changing book metadata no longer reloads its content.
- Imports show preparation feedback and can be cancelled. MOBI parsing remains in its worker. Existing highlights, OCR, multi-page quotes, zoom and chapter bookmarks remain available.

## Resource requests

- Indexed catalogues and live providers return independently, so slower providers do not hide results already available.
- Identical metadata requests share one network request. Successful results are cached briefly; partial errors expire sooner and explicit retry clears the client cache.
- Live searches use a nine-second upstream budget without in-request retries. Source rate-limit cooldowns remain enforced, while downloads retain their own timeout/retry settings.
- Supported file downloads retrieve at most two ranges concurrently, validate their lengths, preserve file order, and cancel sibling requests on failure. Hindawi remains serial.

These changes reduce avoidable waiting and rendering work. They do not remove provider verification or guarantee every remote edition is currently downloadable.

## Development workflow

`npm run verify` runs version checks, backend tests, the production build and browser regressions. Android builds verify the package version and existing GitHub signing certificate before an APK is ready to publish. See [the workflow](WORKFLOW.md).

Install **MLibrary-1.9.0.apk** over the previous GitHub APK. Android version code is **16** and the development signing identity is preserved. Existing local books, reading positions, highlights, covers, tags and backups remain compatible.
