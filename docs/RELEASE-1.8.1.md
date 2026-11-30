# MLibrary 1.8.1

Library Genesis now appears on Home and in catalogue search. Supported EPUB/PDF editions download directly into the reader and remain available offline. English, French and Arabic metadata searches are supported; the home shelf contains a small sample, not a full local mirror.

Opening an Anna record now checks whether the exact file hash is available through LibGen. If it is, the app uses the automatic import flow. Otherwise its original provider-browser option remains. No paid API or new account is required.

Downloads are checked for complete length, file signature and matching hash. Unexpected redirect hosts are rejected. Source-link import and the Android provider browser support the verified LibGen mirrors.

Android package `app.mlibrary.reader`, version code 13. Uses the existing development signing certificate for upgrades from the GitHub APK. Investigation and remaining limits: [unofficial integration evidence](UNOFFICIAL-INTEGRATIONS-1.8.1.md).

Validation: 84 backend tests, 64 browser cases, and 10 Android unit tests passed. Live API checks downloaded a complete English EPUB and French PDF through the Anna exact-file fallback with matching hashes. The real EPUB also opened in the app's web reader and reopened offline. Arabic search was checked; Arabic downloads and the full Anna catalogue remain unverified.
