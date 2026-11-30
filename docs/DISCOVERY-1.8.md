# Free source investigation — 30 November 2026

## Anna’s Archive

A free account was created and signed in through the official browser page. The account displayed **Membership: None**. Anna’s signs in with a secret key, not an email address. The credential was not added to the repository, Netlify, APK or test fixtures. The account tab is left available to its owner. This browser session is not transferred to Android.

Both anonymous search and search in that free account reached DDoS-Guard. A working homepage or account page therefore does not establish working search or downloads. The [official FAQ](https://annas-archive.gd/faq#api) documents the stable fast-download API as a member feature; this release makes no paid API requests.

The public homepage calls `/dyn/recent_downloads/`. An ordinary anonymous GET returned 50 title/MD5 pairs. Those records are imported into a small **metadata preview**, alongside one inspected FAQ metadata example (_Against Intellectual Monopoly_): **51 records** initially. Only the example has verified language/author/format data; absent feed fields remain unknown. The first attempt to inspect another full metadata record returned 403 and was stopped. The 51 records are not 51 verified downloadable books or an index of the whole library.

The preview appears on Home, in the Anna source filter, and in federated search. “Search & import” opens the provider’s full search in Android’s isolated browser. Free account sign-in is available there. Supported EPUB/PDF downloads are checked and imported on-device; unsupported mirrors use the normal browser and Android Share/Open with MLibrary. Live challenge completion and an Anna book download remain unverified.

`npm run catalog:discovery` refreshes the public recent feed and a Memory of the World home sample, preserving the previous snapshot on failure. It does not crawl protected Anna search or request account data. `npm run catalog:anna -- <local.json|local.jsonl[.gz]> --limit=10000` imports a local Anna Elasticsearch metadata export. It normalizes identifiers, filters EN/FR/AR, deduplicates editions, imposes an index limit and replaces the output atomically. The full metadata mirror is not downloaded or advertised as imported. See [Anna’s metadata export guidance](https://annas-archive.gd/torrents#aa_derived_mirror_metadata) for large-scale indexing; a full index requires infrastructure beyond our function snapshots.

## Linked alternatives

| Candidate                                                    | Observation                                                                    | Integration                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [Open SLUM](https://open-slum.org/)                          | Public status monitor, including protected services and download hosts         | Monitoring only; “UP” does not verify a book. No automatic trust-list expansion.   |
| [SLUM mirror](https://open-slum.pages.dev/)                  | Alternate status site                                                          | Not a second book catalogue.                                                       |
| [Shadow Libraries](https://shadowlibraries.github.io/)       | Directory linking providers                                                    | Discovery input, not a book API.                                                   |
| LibGen `.li`, `.bz`, `.vg`                                   | All three tested homepages returned an nginx welcome page, despite HTTP 200    | Not enabled as working search/download adapters.                                   |
| WeLib                                                        | HTTP 403 / browser challenge                                                   | Not added as a working anonymous API.                                              |
| Liber3                                                       | Frontend loaded; its observed `/v1/searchV2` backend request failed to connect | Not enabled as a working catalogue.                                                |
| [Memory of the World](https://library.memoryoftheworld.org/) | Public structured search and edition metadata work                             | Live title/author search, home sample and automatic download/import adapter added. |

Memory of the World reported 180,328 upstream catalogue records at the time of testing. **Only 45 metadata records are included in the home sample**; live queries fetch one bounded 48-record page. The English _Pride and Prejudice_ query returned five results. The French _Madame Bovary_ sample yielded no French-tagged editions; the Arabic sample returned a successful empty result (`_items: null`, total 0), now handled without reporting a source failure. Missing language metadata is never guessed.

The sampled 932,712-byte EPUB downloaded completely; its ZIP entries, EPUB mimetype and container were verified. The provider rejected a request containing a fragment in its Referer; stripping fragments, as a normal browser does, fixed that request. Only exact publisher HTTPS file URLs are accepted. Unknown redirects, oversized/truncated files and HTML challenges fail before being saved. Availability and permissions remain edition-specific. There is no claim that all catalogue files were tested.

## Reader and covers

- Single page, two-page spread, and scrolling modes for text, EPUB and PDF. Spreads use actual pages/columns and collapse on narrow screens. PDF scrolling renders nearby pages lazily. Reading position, existing page curls, chapter bookmarks and selectable text are retained.
- PDF zoom supports 50–300% of the fitted view, buttons, two-finger pinch and Ctrl/⌘ + wheel. Pages are rerendered with aligned selectable text; canvas pixels are capped to bound memory. Zoom keeps the chosen point in view. At magnification above 100%, dragging pans and page navigation is direct; resetting the fit restores the page-fold gestures.
- “Add passage & continue” collects up to 40 passages / 20,000 characters across pages or chapters. One saved highlight/quote retains every original anchor and paints each passage separately. Omissions are shown with `[…]`. OCR selections retain their page and crop region. Drafts stay in the current device’s session; saved marks remain in normal backup/sync.
- Cover choices shipped in 1.7 using Open Library work/edition cover IDs. 1.8 adds a visible **Change cover** action in book details. Original-cover restore, saved choices, alternate editions and the existing quote-card customization remain available.
