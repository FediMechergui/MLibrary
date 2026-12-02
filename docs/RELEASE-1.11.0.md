# MLibrary 1.11.0 — Understand your reading

- **Patient highlighting:** TXT, PDF and EPUB selections wait three seconds after the selection settles and the finger lifts. Holding or adjusting selection handles keeps the passage tools closed. Clearing a selection or leaving the reader cancels pending tools.
- **Passage assistance:** Translate a selection or ask for an explanation in English, French or Arabic. The original quote stays intact. Copy an answer or add it to your note explicitly. OCR-reviewed passages can use the same tools.
- **Meaningful tags:** browse and search 74 multilingual genres, themes and tropes, including vampires, crime, dark romance, revolution, thriller and history. Open Library and Google Books metadata supplies suggestions. Existing automatic tags are refreshed; personal tags are preserved.
- **Mobile care:** wrapped passage controls, scrollable answers and genre choices, cancellation of obsolete AI requests, and cleanup of selection listeners when EPUB chapters are replaced.

Android version code: **21**, signed with the existing GitHub APK certificate for an in-place update. Keep your installed app and install the new APK over it.

**AI activation is pending a provider key.** Live verification confirmed that the existing legacy Free Netlify account excludes AI Gateway. The backend accepts `GEMINI_API_KEY` for Google's free tier or `OPENAI_API_KEY`; no billing plan was changed. Highlighting, quotes and tags work independently. The implemented AI interface has been tested with simulated provider responses, not claimed as live inference.

When configured, AI requires connectivity and a shared allowance: 30 requests per day and 200 per month across the app by default. It sends selected text only when Translate or Explain is tapped. Credentials remain on the backend. See [passage assistance](PASSAGE-ASSISTANCE.md) and the app's updated privacy page.

The AnyBooks APK audit identified its old servers, category routes and 40 bundled preference tags. The live genre catalogue could not be retrieved. MLibrary incorporates the recovered categories into its expanded vocabulary, without claiming to have copied the unavailable full server list. See [verified findings](ANYBOOKS-CATEGORIES-1.11.md).

## Validation

126 backend tests and 15 Android unit tests passed. The full browser suite passed 98 checks with one optional private-book test skipped; the additional Android selection-takeover regression and the focused passage/performance suite then passed all 11 checks. The APK was installed over the existing Android 15 emulator app, preserving its shelf and quotes. A real 5.5-second Android long press verified that tools stayed closed during the hold and waited after release; highlighting remained usable when AI was unavailable. Live AI activation remains unverified until a provider key is configured.

APK SHA256: `d72cadfa17b497861cc4d92e1fc2a007a9b4d89a5e63ce0dbdddece641359068`.
