# Discover and cite books in MLibrary 1.13

## Finding a readable edition

The daily shelf links back to [Open Library’s daily chart](https://openlibrary.org/trending/daily). It lists works with records in your preferred language. A work can have multiple translations, publication dates, covers and access conditions. Tap a book to see its languages and the number of editions Open Library reports. **Find another edition** looks across your enabled sources, or the fallback you selected for that provider. A chart entry alone gives no assurance of a downloadable file.

Type two characters to see local suggestions drawn from your shelf, starter books, recent results and the topic vocabulary. Unsubmitted suggestions stay on your device. Submitting a suggestion runs a normal catalogue search. Topic buttons on a book use the language of that book when available. Personal tags are searched as entered.

After a search, switch between a compact list and covers. Narrow the loaded results by format, year and immediate reading access. All conditions must match the same edition. For example, a 2001 PDF grouped with an 1899 text edition will never appear as an 1899 PDF. **Clear filters** restores the grouped result. Loading more pages retains the filters. The source and language menus change the underlying search.

In **Our sources**, use the switch next to each searchable collection to choose which ones appear in all-source search. The language, format and fallback controls remain under each provider’s settings. Turning off Open Library removes the daily shelf. Automatic cover and subject lookups are independent metadata features.

## Covers and source credit

Wikisource results use explicit front covers or the first page of a linked scan when available. Already-saved books with missing covers are checked by their original page ID. Open Library can supply a matching work cover, including when Wikidata links a Wikisource title to an Open Library work across scripts. The displayed cover may be from another edition. **Cover source** links to its credit separately from the book citation.

Only visible or nearby catalogue cards are queued for missing-cover lookups, in batches of up to eight. **Fill missing covers** in My library controls these and the separate shelf checks. Uploaded covers and the explicit generated-cover option take priority. If an image is still loading, is a one-pixel placeholder, fails or cannot be matched, the app draws a jacket locally with the title and an ornament. These local designs work offline.

## Understanding topics and citations

- **Explore by topic** includes the full set of 82 localized topics in English, French and Arabic. On a book, **Topic sources** shows which terms came from the record, embedded file metadata, online enrichment or personal edits. Legacy tags whose origin was never saved are labeled as saved topics.
- **Find topics** can fill in a book with missing subjects before saving it. The server prefers direct work identifiers and ISBNs. When it needs a title search, it ranks candidates and takes a single strong match per provider. Its public sources are [Open Library](https://openlibrary.org/dev/docs/api/search) and [Google Books](https://developers.google.com/books/docs/v1/using). The lookup uses bibliographic metadata. File contents and passages stay out of this request.
- **Cite this edition** generates a plain-text reference, BibTeX or RIS for the selected record. Verify the edition against the title page before submitting academic work. MLibrary omits unknown fields and ambiguous ISBNs. For Open Library work records the first publication year goes in a note. The URL retains only recognized record parameters for Wikisource and Faded Page. Personal files have no local path in the citation.
- Copying a quote in **My Quotes** includes its reference. PDF locators count from the first file page, including front matter. A reflowable book’s screen position varies with font size, so its citation omits a page number.

## Integration and availability

[OpenlibExtended at e14da1b](https://github.com/warreth/OpenlibExtended/tree/e14da1b5d4b874397eee357add348bee4f085d8b) informed the phone layout, active navigation label, search refinements and source controls. Its [discovery services](https://github.com/warreth/OpenlibExtended/blob/e14da1b5d4b874397eee357add348bee4f085d8b/lib/services/open_library.dart) include multiple website adapters. This implementation uses the public Open Library JSON feed and MLibrary’s [existing catalogue providers](PLAY-CATALOG.md). The reference app’s code, credentials, mirror lists and browser challenge handlers are outside this integration.

`GET /api/trending?language=en` accepts `en`, `fr`, `ar` and `all`. One shared snapshot covers up to 60 works and returns up to 18 per language before deduplication with other shelves. Refreshes share a pending request within a server instance. The snapshot is fresh for three hours. If the provider fails, the server can use a marked cached selection for up to 24 hours and waits five minutes before retrying. An empty response hides this shelf. Other shelves and the local starter collection load independently.

The browser tests in [discovery-tools.spec.ts](../tests/browser/discovery-tools.spec.ts) use fixed records to verify matching, privacy, source controls and export formats. [edition-topics.spec.ts](../tests/browser/edition-topics.spec.ts) covers attribution and personal edits. [openlibrary-trending.test.mjs](../tests/openlibrary-trending.test.mjs) exercises provider responses, caching and outages.
