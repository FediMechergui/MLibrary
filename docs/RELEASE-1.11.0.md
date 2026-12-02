# MLibrary 1.11.0 — Understand your reading

- **Patient highlighting:** TXT, PDF and EPUB selections wait three seconds after the selection settles and the finger lifts. Holding or adjusting selection handles keeps the passage tools closed. Clearing a selection or leaving the reader cancels pending tools.
- **Passage assistance:** Translate a selection or ask for an explanation in English, French or Arabic. The original quote stays intact. Copy an answer or add it to your note explicitly. OCR-reviewed passages can use the same tools.
- **Meaningful tags:** browse and search 74 multilingual genres, themes and tropes, including vampires, crime, dark romance, revolution, thriller and history. Open Library and Google Books metadata supplies suggestions. Existing automatic tags are refreshed; personal tags are preserved.
- **Mobile care:** wrapped passage controls, scrollable answers and genre choices, cancellation of obsolete AI requests, and cleanup of selection listeners when EPUB chapters are replaced.

Android version code: **21**, signed with the existing GitHub APK certificate for an in-place update. Keep your installed app and install the new APK over it.

**Gemini passage assistance is live.** A dedicated free-tier Google project supplies the production backend, with billing not configured. The key stays in Netlify and is excluded from Git, the web bundle and the APK. No Netlify billing plan was changed. Highlighting, quotes and tags also work independently of AI.

When configured, AI requires connectivity and a shared allowance: 30 requests per day and 200 per month across the app by default. It sends selected text only when Translate or Explain is tapped. Credentials remain on the backend. See [passage assistance](PASSAGE-ASSISTANCE.md) and the app's updated privacy page.

The AnyBooks APK audit identified its old servers, category routes and 40 bundled preference tags. The live genre catalogue could not be retrieved. MLibrary incorporates the recovered categories into its expanded vocabulary, without claiming to have copied the unavailable full server list. See [verified findings](ANYBOOKS-CATEGORIES-1.11.md).

## Validation

126 backend tests, 99 browser tests and 15 Android unit tests passed. One optional private-book browser test was skipped. The final passage, annotation and reading-view checks passed all 25 tests. The APK was installed over the existing Android 15 emulator app, preserving its shelf and quotes. A real 5.5-second Android long press verified that tools stayed closed during the hold and waited after release. Native selection handles are dismissed after the passage is captured, and highlighting remains usable when AI is unavailable. All six Gemini 3.5 Flash-Lite language/action combinations passed: translation and explanation in English, French and Arabic. The French checks ran inside Android and verified Add to note without changing the source quote.

APK SHA256: `0e769b8a7a7a41d68eb9f6e07e56b7e20b3882baccde9e47836060ba75ef5748`.
