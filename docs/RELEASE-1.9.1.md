# MLibrary 1.9.1 — Long-session performance fixes

- Fixes a page-flip lifecycle leak shared by text, EPUB/MOBI and PDF readers. The engine now cancels its animation frame and removes its resize listener when a turn finishes. Previously, ten completed turns left ten loops and ten listeners running even after leaving the reader.
- Releases temporary page-fold canvases and image URLs. Image encoding no longer builds synchronous base64 strings on each turn.
- Quote thumbnails render only near the viewport, at 320px width. The editor uses a 540px preview, cancels obsolete work and renders one preview at a time. Full-resolution PNG exports retain their original dimensions and pagination in every format.
- Quote images are released when replaced or closed. Reading activity updates skip unchanged books and quotes during change detection, and unchanged cloud quotes retain their object identities.
- Adds repeated-use checks for page-turn cleanup, customization cycles, preview resource release and full-resolution exports.

Install **MLibrary-1.9.1.apk** over the existing GitHub APK. Android version code **17**, same package and signing identity. No library-data migration is required.

The page-flip 2.0.7 lifecycle repair is applied by `scripts/patch-page-flip.mjs` during installation and before builds. It patches both packaged entry points, is idempotent and stops the build if the pinned dependency no longer matches. Keep the lifecycle regression test when upgrading that library.
