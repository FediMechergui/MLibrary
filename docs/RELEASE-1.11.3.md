# MLibrary 1.11.3

Book imports no longer have a fixed 50 MB limit. Android Open with / Share,
publisher downloads, EPUB, PDF, MOBI, AZW3 and TXT imports accept complete files
without an app-imposed byte limit. Available storage, memory and hosting
constraints still determine practical capacity.

Large PDFs stay as blobs. Incremental SHA-256 hashing preserves existing book
identities, while metadata and reading use local byte ranges. Source file
selection and downloads no longer reject EPUBs above 50 MB or PDFs above 500 MB.
Whole-file-only community and OAPEN downloads stream to temporary server storage
before serving small ranges; incomplete files and mismatched hashes remain
rejected. Active downloads refresh their cache lifetime.

Import help and errors are updated in English, French and Arabic. Bookmarks,
reading positions, highlights and quotes retain their existing storage format.
The separate 250 MiB backup archive budget and 2 MiB encrypted notes-sync budget
remain in place; the obsolete 50 MiB per-book backup restriction is removed.

Install the APK over the current GitHub version. Android version code: **24**.
The APK uses the existing signing identity.
