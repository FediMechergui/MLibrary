# Catalogue additions in MLibrary 1.15.0

On 22 December 2026 the 19 indexed collections contained **16,979 edition records** with **22,900 distinct file links**. Applying the app’s grouping rules to these records yielded **15,049 results**. These counts cover the new indexes alone. Results can also match older providers and live NYU records.

Choose a provider from **All sources** to browse its selection or search by title, author, subject or complete ISBN where present. Source preferences apply to combined search. A book with both formats opens as EPUB by default. The reader’s format selector also offers its PDF. After a successful download the edition is saved on the device.

| Publisher or service | Search ID | Editions | Available formats |
| --- | --- | ---: | --- |
| [NYU Arabic Collections Online](https://aco.dlib.nyu.edu) | aco | 100 | PDF |
| [Bibebook](https://www.bibebook.com) | bibebook | 1,722 | EPUB, PDF |
| [Wikimedia Commons](https://commons.wikimedia.org) | commons | 819 | PDF |
| [Storybooks Canada](https://www.storybookscanada.ca) | storybooks | 240 | PDF |
| [World Bank Open Knowledge Repository](https://openknowledge.worldbank.org) | worldbank | 112 | EPUB, PDF |
| [Bibliothèque électronique du Québec](https://beq.ebooksgratuits.com) | beq | 1,380 | EPUB, PDF |
| [Bibliothèque numérique romande](https://ebooks-bnr.com) | bnr | 1,493 | EPUB |
| [OpenStax](https://openstax.org) | openstax | 70 | PDF |
| [Thoth · Open access publishers](https://thoth.pub) | thoth | 674 | EPUB, PDF |
| [Wellcome Collection](https://wellcomecollection.org) | wellcome | 1,318 | PDF |
| [Hindawi / Safahat](https://www.safahat.org/books/) | hindawi | 3,291 | PDF |
| [Open Textbook Library](https://open.umn.edu/opentextbooks/) | opentextbooks | 18 | PDF |
| [The Complete Sherlock Holmes](https://sherlock-holm.es/epub/) | sherlock | 66 | EPUB |
| [Loyal Books](https://www.loyalbooks.com) | loyalbooks | 15 | EPUB |
| [Ex-Classics](https://www.exclassics.com) | exclassics | 74 | EPUB, PDF |
| [ÉFÉLÉ](https://efele.net/ebooks/) | efele | 712 | EPUB |
| [Ebooks libres et gratuits](https://www.ebooksgratuits.com) | elg | 3,271 | EPUB, PDF |
| [OpenEdition Books](https://books.openedition.org) | openedition | 195 | PDF |
| [Wikisource Export](https://wikisource.org) | wsexport | 1,409 | EPUB |

## Scope and provenance

These are selections of downloadable editions, including some individual stories, articles and chapters. Each card links to its original page. Check each edition for credits, rights, territory and conditions of reuse. The repository stores catalogue metadata. Books are retrieved from their providers on demand.

- NYU adds live search to its local Arabic selection. The indexed results are available during service interruptions. The book still needs a working download for the first read.
- Hindawi uses book identifiers from the [Hindawi scraper index](https://github.com/Abdallah4Z/Hindawi-arabic-books-scraper) and [Hindawi metadata](https://github.com/Ma7moud3ly/hindawi-org). Files come from the publisher's public PDF service.
- Commons and Wikisource use selected language categories. The EPUB export and the corresponding Wikisource article share a page identifier for grouping. Storybooks includes bilingual editions.
- The academic indexes include only selected publishers and downloadable files. OpenEdition includes a separately identified chapter. World Bank refreshes a recent window of books and the two reference reports. The Thoth selection includes MayFly Books.
- The French collections use publisher lists, OPDS feeds and edition pages. BNR, ÉFÉLÉ and ELG have specific conditions for distribution and commercial use. The original credits and file contents are preserved.
- Loyal Books uses a small, rotating selection from the English chart, respecting its 60-second crawl delay. Android downloads the original EPUB directly from Loyal Books. Its public endpoint refused the cloud service during production testing. On the web, an unavailable edition can open a matching readable edition under its own credit and storage ID if you have no reading history for the original. Sherlock Holmes and Ex-Classics use publication pages with explicit file links.

## Grouping and reader checks

A repeat ID is discarded. Within a reading language, shared edition identifiers, validated ISBNs or normalized title and author matches group related records. Distinct volumes, translations and ambiguous authorless records are kept separate unless an identifier connects them. Alternatives retain their provider, rights, file choices, bookmarks and offline storage. Differences in unstructured source metadata can still leave similar entries.

The reader requests a provider, edition ID and format. The server looks up the file, checks every redirect against that provider’s allowed HTTPS hosts, and validates byte ranges. Whole-file responses use temporary disk storage. Each Wikisource export is read from one downloaded file per cache entry. Upstream outages, restrictions and removed publications can still interrupt a new download.

## Refresh and verification

- `npm run catalog:collections` refreshes the 19 metadata files. Append one or more search IDs to update a subset. Weekly catalogue automation retains prior snapshots when a feed fails or unexpectedly loses more than 20 percent of its records.
- `node --test tests/collections-*.test.mjs` checks the adapters, grouping, snapshots, redirects and file handling.
- `node scripts/audit-collections.mjs` requests a representative book from every source through the API, checking its format, initial bytes and final range. Set `AUDIT_BASE` to test a deployment.
- For full-file checks, set `AUDIT_SAVE=1` for the audit, then `AUDIT_SAMPLES=1` for `npx playwright test tests/browser/collections.spec.ts`. This uses locally downloaded samples in the ignored artifacts directory. The regular browser suite uses small fixtures with real indexed searches.
