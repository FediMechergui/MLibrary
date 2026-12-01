# MLibrary 1.9.3 — Faster page turns

Page flip previously captured the current page and a hidden next-page rendition, encoded both images, decoded them, and only then started a 550ms animation. On a generated text fixture at 390 × 844 with 4× browser CPU throttling, that preparation took 2.5–3.6 seconds after each tap.

The reader now prepares a bounded set of current/adjacent page images while the page is idle. A ready fold uses decoded images immediately. If preparation is unavailable, taps advance the book directly and swipes still respect the completion/cancellation threshold. The curl animation lasts 380ms; no book navigation waits for a missing screenshot.

- Screenshot capture is limited to the relevant reader subtree and at most one million pixels. Hidden/unrelated reading views and unloaded images do not hold up capture.
- EPUB folds include the visible iframe text, including Arabic. Only the visible columns are captured, with no chapter-wide bitmap or scripting enabled in imported books.
- At most three prepared page images are retained per active reader. Background screenshot jobs run serially, queued obsolete jobs are removed, canvases are released, and images used by an active fold remain valid until it finishes.
- Previews are invalidated by navigation, resizing, palette/font changes and annotations. Closing or hiding the reader cancels queued work and discards late results; a screenshot already running may finish before releasing its canvas. EPUB/PDF preparation checks cancellation between asynchronous stages.
- Real forward/backward folds, Arabic direction, drag cancellation and selectable live pages remain covered by tests. Unchanged annotations no longer trigger EPUB repainting on routine progress updates.

The final local browser run started prepared curls in 36–106ms with no screenshot capture or image encoding between the tap and the fold. This measures the prepared path on a throttled desktop browser, not every phone or cold-book load.

Install **MLibrary-1.9.3.apk** over the existing GitHub APK. Version code **19**, same package and signing certificate.
