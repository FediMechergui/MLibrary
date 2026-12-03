# MLibrary 1.11.1

- Explain a highlighted word as vocabulary: common meanings, useful grammar and an original example, in English, French or Arabic. Longer selections retain passage explanations.
- Keep your place when opening Android notifications or replying from the notification shade. Losing window focus cancels pending page folds and swipes, suppresses reader shortcuts and waits for the keyboard layout to settle before repagination.
- Keep the screen awake while reading by default. Change this in **Reading settings → Focus & lighting**. Leaving the reader or switching apps restores the normal screen timeout.

The GitHub APK keeps the existing signing identity and upgrades installed copies without removing their library. Android version code: 22. AI requests still use the server-held key and existing shared free-tier limits.

## Validation

127 backend tests, 23 targeted browser checks and 15 Android unit tests passed. Browser checks cover interruption during TXT, EPUB and PDF page folds, keyboard-driven resizing, stale swipes, IME composition, single-word selection, screen-awake cleanup, existing passage tools and page-turn performance.

An in-place Android 15 emulator update preserved the saved shelf and quotes. An actual incoming emulator SMS was opened in the notification shade; typing an unsent reply and moving its cursor left/right left the reading page unchanged. Dismissing the keyboard preserved the page, and a fresh page turn still worked. Screen awake was verified on entry, across app switching, when toggled off/on, and on reader exit. The test restores the original library and removes its generated book afterward.

APK SHA256: `0c896d9fb01d1ceb866a26db7a20236c7a044d609c40270b9d91a4e2fae58977`.

Google Play preparation and account requirements are tracked separately in `docs/STORE-READINESS.md`.
