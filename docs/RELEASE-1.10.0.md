# MLibrary 1.10.0 — Reading focus

- **Focus & lighting:** open Reading settings (Aa) to enable Android Do Not Disturb or set reading brightness. Android asks for notification-policy access once. Alarms remain allowed by MLibrary's focus rule. Leaving the reader or switching apps restores the previous settings; returning to the active reading session reapplies them. The web app has a reading dimmer; notification silencing uses the device's own settings.
- **Reading habits:** today's goal, current and best streak, and twelve achievements for reading time, consecutive days, completed books and saved quotes. A minute of reading counts toward a streak. Time spent in settings or editing a quote is excluded. Earned achievements survive book/quote removal, backup restoration and device sync.
- **Existing shelf covers:** missing covers are matched automatically through Open Library using title and author. Custom and existing covers are preserved. Disable this in My library → Fill missing covers. Lookups run in small cached batches and pause during reading and quote editing; ambiguous matches and broken images keep the generated cover.
- **More to explore:** the bundled DOAB catalogue now contains 73,638 distinct English, French or Arabic records, up from 38,614; Faded Page has 9,041 records. Discover has shortcuts to classics, Arabic books, French collections, stories and open research. Records can overlap across providers and are not a count of guaranteed downloads. Publisher permissions and availability still apply.

Android version code: **20**. Uses the existing GitHub APK signing certificate for in-place updates. Keep the installed app and install the update over it.

## Validation

116 backend/state tests and 15 Android unit tests passed. Browser checks cover the reader formats, quotes, covers, streak timing, backup/sync, both palettes and mobile English/French/Arabic layouts. The optional private MOBI fixture is excluded from public CI. Android 15 emulator testing verified an in-place upgrade from 1.8.3, the notification-policy permission screen, actual 35% window brightness, restoration on background/exit, reapplication on return, and preservation of a stricter existing DND rule. These are emulator results, not a test on the user's phone.

APK SHA256: `95780b4e5c9dd433c37ad029dab8cb927cf0ba98ea8a3da664ac55c94ed311a4`.

## Source behavior

The DOAB refresh uses its official metadata export and retains the previous snapshot after an incomplete download. A newer bundled catalogue takes precedence over an older cached snapshot. Recent OAPEN sample requests returned 403/429; the app retains source-specific errors and pacing rather than marking those downloads as successful. The Gutenberg refresh returned 503 and its complete existing index was retained. Safahat still blocks automated catalogue requests.

Cover matching uses one Open Library Search API request for up to eight books, cached for a day. Missing covers are checked once per day or after title/author edits, and images are validated before being saved. This sends title and author metadata to Open Library, never book contents. Covers remain remote URLs, with generated artwork when unavailable offline.

References: [Android notification policy](<https://developer.android.com/reference/android/app/NotificationManager#setInterruptionFilter(int)>), [window brightness](https://developer.android.com/reference/android/view/WindowManager.LayoutParams#screenBrightness), [Open Library API usage](https://openlibrary.org/developers/api), [cover images](https://openlibrary.org/dev/docs/api/covers).
