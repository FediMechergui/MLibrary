# Unified catalogue search

MLibrary 1.15.2 ships a server-side SQLite FTS5 index across all 31 searchable sources. The first build contains 206,470 source editions. Multiple editions can describe one work. A metadata record alone never authorizes a download or establishes readability. The client still checks the exact reader file before displaying a new card.

## Search behavior

- Search matches normalized titles, authors, subject headings, publishers, ISBNs and selected alternate names. Tokens of three or more characters support prefix matching. French accents and Arabic vowel marks are folded. For Arabic the index also includes nouns without the definite article.
- The indexed request reads local postings and inflates just the required metadata blocks. The results respect language, excluded sources, per-provider pagination and edition grouping.
- The independent live request checks Wikisource, Internet Archive, Open Library and eligible Arabic Collections Online searches. It can find books outside the snapshot. Individual provider requests without a lane preserve their original page boundaries.
- Discover and recent queries use a bounded device cache. Partial responses retry sooner. Successful file checks are fresh for ten minutes. Older successes can appear while a new check is in progress for up to one day. If it fails, the result is withdrawn. Offline browsing uses bundled books and actual saved copies.
- Users can clear catalogue metadata and checks under **Our sources**. The cache excludes pasted archive references and URLs. The shelf, files, reading position and notes are separate.

## Build and verify

Use Node 22.13 or newer with the built-in SQLite module. Run `npm ci` and `npm run index:build` before local development. `npm test` rebuilds the database in its pretest script. Run `npm run build` before browser tests. Netlify builds the index first and packages the database only in the API function. The generated files under `server/generated/` stay out of Git, the website and the Android package.

`GET /api/index-status` reports the engine, revision, build time, record counts and applied updates. An unavailable index returns HTTP 503 there. Search falls back to the original adapters. Check `GET /api/search?lane=indexed&q=Frankenstein&language=en` for an index revision and `GET /api/search?lane=live&q=Frankenstein&language=en` for live enrichment.

## Refreshes

The build reads the bundled publications and the public metadata seed in `server/data/live-search.json.gz`. The seed adds 1,346 records from Wikisource, Internet Archive, Open Library and Arabic Collections Online. It covers a selection of public topics and titles. Run `npm run catalog:live` to renew it. The weekly catalogue workflow updates publisher snapshots.

Gutenberg refreshes hourly and DOAB/OAPEN daily. Each scheduled function compares the latest validated snapshot against its deployment's fingerprint manifest. It publishes a compressed set of new, changed and removed editions to Netlify Blobs. A separate hourly job rotates fixed public topics across English, French and Arabic for the live providers. It never uses readers' queries. These jobs retain previous data on failure.

Warm API instances check for changes every five minutes. The read-only base stays available while they fetch updates. Matching changes replace records in a transaction. Corrupt or incompatible updates cannot displace the last usable catalogue. HTTP and client caches can delay visibility of new records.
