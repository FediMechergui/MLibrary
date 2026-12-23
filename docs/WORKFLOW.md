# Development and release workflow

Use small changes that can be verified independently: source adapters, reader behavior, then visual styling. Keep the existing library data and signing identity intact.

## Normal development

- `npm run dev` starts the app and local API.
- `npm run verify` checks release versions, backend behavior, the production build and the browser suite. Stop a manually started preview first so the browser suite can own its server.
- Use original generated EPUB/PDF/text fixtures in tests. Private books, screenshots, keys, and diagnostic exports stay out of Git and release assets.
- Source tests should cover successful content, partial results, timeout, cancellation, rate limiting and rejected HTML masquerading as a book. A catalogue listing alone does not prove a downloadable edition works.

## Android updates

1. Increase `package.json`, both root versions in `package-lock.json`, Android `versionName`, the API health version and `public/sw.js`'s shell version together. Increase Android `versionCode` monotonically. `npm run release:check` catches mismatches, including an old offline cache that would retain the previous app icon.
2. Run `npm run verify`. For an identity or native import change, also run Gradle's `testDebugUnitTest` and an in-place install on a device. Never uninstall to simulate an upgrade: that destroys the persistence check.
3. `npm run android:build` creates `artifacts/MLibrary-debug.apk`, checks its package/version, verifies its signature, and compares its public signing fingerprint with `scripts/release-certificate.sha256`. A clean machine with a new debug key must not publish an incompatible update. The original private signing key is required; never commit or upload it.
4. Copy the verified APK to a versioned name, commit and push the tested revision, and publish only that APK with concise release notes. Match the release tag to that revision. Keep store-signed builds separate from GitHub APK upgrades.
5. Confirm hosted CI passes, Netlify publishes the same commit, API health reports the new version, and the release asset digest matches the local SHA256. A successful upload alone is not completion.

For native reader comfort changes, run `node scripts/android-comfort-smoke.mjs --isolated` with the isolated emulator's WebView forwarded to port 9223. It checks notification-policy settings, foreground/background restoration, window-only brightness and preservation of a stricter existing DND rule. It restores the initial library, removes its generated fixture and revokes its test permission afterward. Back up the emulator before in-place upgrade testing.

`node scripts/android-reader-interruptions-smoke.mjs --isolated` checks an actual notification reply draft, page preservation, screen-awake defaults and cleanup. It requires the private pre-update snapshot at `artifacts/emulator-before-1.11.1.json` and the emulator's default Messages app. It sends only a simulated incoming SMS through the emulator console; the reply draft is never sent. Its generated book is removed and the original library restored. Android screen-awake ownership belongs to the WebView: clearing the Activity's flag alone leaves that view's request active.

For reading-position updates, install the previous APK in an isolated emulator and run `node scripts/android-navigation-smoke.mjs --isolated --prepare`. This adds original TXT/EPUB/PDF fixtures with saved passages, bookmarks and a quote, keeping a private snapshot of the original library. Install the new APK with `adb install -r`, then run the script again without `--prepare`. It verifies data retention, repeated fullscreen transitions, backgrounding, force-stop/reopening and navigation to old bookmarks. It restores the original library and removes only its generated fixtures afterward. Never publish its private snapshot files.

`tests/browser/reader-position.spec.ts` checks deep saved passages across layout changes in all three text reading modes, EPUB passage visibility (including its actual text range), PDF page restoration, bookmarks above long chapter lists and synchronous progress flushing on native focus loss. Text offsets and EPUB CFIs are authoritative; page numbers are recalculated for the current layout. EPUB typography must be applied before seeking a CFI in a newly rendered iframe, including fullscreen resize and reopening.

As of 1.15.3, Android uses the app-private SQLite library as the authoritative record. Startup imports the previous WebView shelf and merges newer strict IndexedDB reading checkpoints once. Later launches ignore the browser mirror. Each transaction includes metadata, changed shelf rows, notes and deletions with a revision guard. File bytes are written in chunks, synced and made visible through an atomic manifest switch. Legacy files migrate one at a time. The web app continues to use the browser stores.

Use `node scripts/test-android-recovery.mjs --isolated emulator-5554 artifacts/MLibrary-1.15.2.apk artifacts/MLibrary-1.15.3.apk` on a fresh disposable emulator with no prior installation. The test installs both versions in sequence, verifies generated book hashes, edits the shelf through the reader, force-stops the process, clears both WebView stores for the test origin, interrupts a replacement file and verifies rollback of a failed SQLite batch. Pre-1.15.3 smoke scripts that seed localStorage must seed it on the old version before upgrading. Editing the mirror after migration cannot change the native library.

## Performance checks

`tests/performance.test.mjs` verifies shared request cancellation, ordered parallel downloads, bounded source searches and the separation of indexed/live results. `tests/browser/experience.spec.ts` checks early search results, PDF cache reuse, page jumps, immediate progress saving, and mobile scroll restoration. Existing reader tests cover zoom, text selection, OCR, page folds, quotes and chapter bookmarks.

Search results arrive in two groups: indexed catalogues first and network providers independently. Live searches have a nine-second upstream budget and do not retry in that request. Downloads retain source-specific retry and pacing rules. Never bypass a provider's access controls or retry aggressively after a 429.

PDF decoding is limited to two concurrent jobs. The raster cache retains at most four pages and 24 MiB, with a four-million-pixel ceiling per render. Neighboring pages render near the scroll viewport; page mode prefetches the next page after idle time. Measure on actual phones before promising a frame-rate or latency figure.

`tests/browser/session-performance.spec.ts` checks that repeated page turns return animation-frame and resize-listener counts to their baseline, and that repeated quote editing releases preview image URLs. Quote thumbnails are rendered near the viewport, preview jobs are serialized and cancelled when obsolete, and full-resolution exports are checked separately. The pinned page-flip lifecycle patch runs at install and build time; review it and retain the regression test when upgrading the dependency.
