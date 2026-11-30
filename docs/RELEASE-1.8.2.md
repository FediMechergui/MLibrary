# MLibrary 1.8.2

Anna’s home-feed and search records now offer free slow-server downloads directly. The previous LibGen lookup for Anna records has been removed. LibGen remains available as its own source.

The reader shows download instructions and links to slow servers 1 and 3, plus the original book page for other slow links. Android opens the device’s publisher browser; after completing any verification and queue, supported downloads import and open automatically. The website opens a new tab and explains how to import the downloaded file.

Android now accepts the HTTPS hosts used by the provider’s published slow and slowest server lists, allows a longer idle timeout for slow transfers, and reports unsupported navigation instead of silently ignoring it. Saved source attribution uses the public book identifier, without temporary download parameters. The 50 MB import limit remains.

The provider’s normal verification and queues still apply. Both live slow-server entry points returned a verification page during development; a complete live Anna download has not been verified. No member API, paid download, or verification bypass is used.

Android package `app.mlibrary.reader`, version code 14. Uses the existing development signing certificate for updates from the GitHub APK.

Local checks: 86 backend tests, 7 targeted browser cases, and 11 Android unit tests passed. The production web build passed. Browser checks cover the home-feed slow links, provider popup, second server, mobile width, and existing source imports.

Provider references: [download FAQ](https://annas-archive.gd/faq), [normal slow-download route](https://software.annas-archive.gl/AnnaArchivist/annas-archive/-/blob/main/allthethings/page/views.py), and [published slow-server hosts](https://software.annas-archive.gl/AnnaArchivist/annas-archive/-/blob/main/allthethings/utils.py).
