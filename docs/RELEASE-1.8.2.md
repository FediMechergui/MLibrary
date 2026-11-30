# MLibrary 1.8.2

MOBI and AZW3 imports now convert locally into the app’s EPUB reader. Compatible books retain embedded title/author information, chapter navigation, images, highlights, quotes and offline reading. Android’s Open with / Share actions and publisher downloads accept these formats. Files protected by Kindle DRM show an explicit message and are not imported. The original and converted file limits are 50 MB.

The conversion uses the MIT-licensed [Lingo MOBI parser](https://github.com/hhk-png/lingo-reader/tree/main/packages/mobi-parser); license notices ship in `public/licenses`. Legacy, PalmDOC-compressed and metadata-free MOBI fixtures were tested in the reader. Hybrid KF8 detection and encryption checks have separate binary-format tests; compatibility with every Kindle variant is not guaranteed.

Anna’s home-feed and search records now offer free slow-server downloads directly. The previous LibGen lookup for Anna records has been removed. LibGen remains available as its own source.

The reader shows download instructions and links to slow servers 1 and 3, plus the original book page for other slow links. Android opens the device’s publisher browser; after completing any verification and queue, supported downloads import and open automatically. The website opens a new tab and explains how to import the downloaded file.

Android now accepts the HTTPS hosts used by the provider’s published slow and slowest server lists, allows a longer idle timeout for slow transfers, and reports unsupported navigation instead of silently ignoring it. Saved source attribution uses the public book identifier, without temporary download parameters. The 50 MB import limit remains.

The provider’s normal verification and queues still apply. Both live slow-server entry points returned a verification page during development; a complete live Anna download has not been verified. No member API, paid download, or verification bypass is used.

Android package `app.mlibrary.reader`, version code 14. Uses the existing development signing certificate for updates from the GitHub APK.

Local checks: 89 backend tests and 11 targeted browser cases passed. Browser checks cover the home-feed slow links, provider popup, second server, mobile width, existing source imports, MOBI conversion, quotes and offline reading. Android checks include download signatures and the confirmed slow-server hosts.

Provider references: [download FAQ](https://annas-archive.gd/faq), [normal slow-download route](https://software.annas-archive.gl/AnnaArchivist/annas-archive/-/blob/main/allthethings/page/views.py), and [published slow-server hosts](https://software.annas-archive.gl/AnnaArchivist/annas-archive/-/blob/main/allthethings/utils.py).
