# MLibrary 1.12.0 · Play catalogue candidate

This branch changes which providers MLibrary contacts. Test the web client and Android build against the matching preview API. Existing installations continue using the production API until promotion.

## Finding a book

Search groups records across server results, the phone's fast and live searches, and later pages. A single card can offer several providers under **Available editions**. An existing saved copy is preferred when opening the card. Selecting a different edition changes the provider, formats and attribution. Reading positions, downloads, highlights and bookmarks stay with the chosen edition.

An exact source ID, a shared DOAB/OAPEN handle, a valid normalized ISBN, or matching title, authors and language can identify a match. Matching tolerates accents, Arabic vowel marks, inverted author names and expanded initials. Local imports, unknown authors without a matching identifier, different languages and different volume titles stay separate. These are conservative matches. Source totals count records and can overlap.

## Source coverage

- The [DOAB metadata feed](https://doabooks.org/en/librarians/doab-metadata) supplied 74,019 rows for supported languages in this snapshot. Repeated handles reduce to 74,008 DOAB editions. The 27,244 linked OAPEN entries overlap that collection. A record in the feed does not imply a downloadable file.
- [Standard Ebooks](https://github.com/standardebooks) contributes 1,505 publisher editions. The weekly catalogue job refreshes the index, OpenITI and community metadata. The application uses the publisher's own EPUB route. It checks download destinations and file signatures before saving content.
- Project Gutenberg, OpenITI, Gallica, Unglue.it, Faded Page and Global Grey have local search indexes. Wikisource, Open Library and Internet Archive provide live searches. Archive file access requires explicit public-domain or accepted license information from the provider. Hindawi and Qatar Digital Library have source-specific entry points.
- Indexed providers support browsing beyond the first 100 pages. Live providers stop at page 100. Some sources offer metadata, borrowing or manual access only. Respect provider cooldowns, verification and country-specific rights. A missing file can be addressed by choosing another edition or importing a copy the reader may use.

## Existing references

[Anna's Archive's operator notice](https://annas-archive.gl/) says the team lost access to its servers and data. There is no verified live database connection in this build. The Play candidate drops live Anna's Archive, Library Genesis, Memory of the World and Open SLUM routes. Existing offline copies and shelf records are retained. No credential, proxy or mirror is required.

The search box accepts a known old MD5 or record link. The backend maps 101 historical IDs to bibliographic titles, then looks for those titles in the active catalogues. Unknown references prompt a title/author search. The app strips URL query strings and fragments before sending pasted links to MLibrary. Never paste a token or account link.

For an authorized local metadata export, run `npm run catalog:anna -- path/to/records.jsonl`. JSON, JSONL and gzip inputs are supported. The bounded index retains only IDs and titles. Check licensing before sharing any snapshot. This lookup is separate from full-text access.

## Verification and rollout

Run `npm test`, `npm run build`, and `npm run test:e2e`. Run `node scripts/audit-sources.mjs` separately for representative network checks. The private report in `artifacts/source-audit-play.json` includes upstream diagnostics. Do not publish it without review.

On 18 December 2026 the 77 sample checks across 14 sources yielded 61 passes, seven unavailable files and nine failed requests. The failures affected Gallica, QDL, Hindawi and OAPEN. Cached Gallica text and a Hindawi PDF still worked. The OAPEN rate-limit case subsequently received a tested source fallback. Separate checks retrieved PDF bytes from three licensed DOAB publisher links and a complete Standard Ebooks EPUB. Coverage varies by book and network.

Before promoting the matching API, review provider terms, attribution, artwork and distribution territories, and test existing clients. Rebuild the store bundle against the stable production API after promotion. Follow [store readiness](STORE-READINESS.md) for upload signing, account and listing requirements.
