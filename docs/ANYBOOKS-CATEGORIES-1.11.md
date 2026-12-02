# AnyBooks servers and categories — 2 December 2026

Rechecked the user-supplied AnyBooks 3.19.0 APK, package `free.collection.download.read.ebook.anybooks`. SHA256: `c0160df86193bf6a36a309d538cfd2f575842003d298e9bb191a6b3abd68f741`. The earlier [APK audit](ANYBOOKS-AUDIT.md) documents the emulator findings and app configuration.

The APK identifies `https://api.anybooks.live` as its production API. The earlier running app also selected `https://api.anybooks.mobi` through remote configuration. Its bundled source map confirms these category routes:

| Route | Purpose |
| --- | --- |
| `/v4/genres?limit=30&offset=0&language=english` | Paginated genre list |
| `/v4/genres/list/recommend?language=english` | Recommended genres |
| `/v4/ranking/{genreID}/popular` | Popular books in a genre |
| `/v4/ranking/{genreID}/growup` | Trending books in a genre |
| `/v4/ranking/{genreID}/new` | New books in a genre |

The genre store starts empty and requests its data from the server. Current public DNS checks returned SERVFAIL for `api.anybooks.live` and NXDOMAIN for `api.anybooks.mobi`; ordinary HTTPS requests failed or timed out. **No complete live category response was recovered.** These findings identify the old service, but do not establish access to a functioning catalogue. No embedded signing credentials were replayed.

## Recovered bundled preference tags

A separate `mobx/Application/tags.js` module does contain this complete **40-item preference list**. It is distinct from the server's paginated genre catalogue:

Art, Biography, Business, Chick Lit, Children's, Christian, Classics, Comics, Contemporary, Cookbooks, Crime, Education, Fantasy, Fiction, Gay and Lesbian, Graphic Novels, Historical Fiction, History, Horror, Humor and Comedy, Memoir, Music, Mystery, Nonfiction, Paranormal, Philosophy, Poetry, Psychology, Religion, Romance, Sex, Science, Science Fiction, Self Help, Suspense, Spirituality, Sports, Thriller, Travel, Young Adult.

The final source-map search found no bundled labels for vampire, dark romance or revolution. Those are additions to MLibrary's vocabulary, not categories claimed to have been recovered from AnyBooks.

The other supplied APK, BookHub 1.1.0, is a separate app using `api.bookhubapp.com`. That hostname resolved in this check, but its HTTPS probe timed out. See [BookHub audit](BOOKHUB-AUDIT.md).

## MLibrary genre vocabulary

MLibrary uses an expanded, editable, multilingual vocabulary in `shared/book-taxonomy.mjs`. It covers the recovered preference categories using normalized labels (for example, “Chick Lit” maps to “Women's fiction”, and “Cookbooks” to “Cooking”). It also includes vampires, werewolves, magic, dark fantasy, dystopia, mythology, magical realism, dark romance, paranormal and historical romance, romantic suspense, enemies to lovers, slow burn, found family, psychological thrillers, detective fiction, true crime, espionage, noir, revolution, war, politics, social justice, colonialism, adventure, coming of age, family sagas, satire and more. It is not presented as AnyBooks' full live genre list.

Automatic suggestions match Open Library subjects and Google Books categories to this vocabulary. Hierarchical labels such as “Fiction / Thrillers / Psychological” retain their meaning. Broad fiction-only matches can be enriched by the second provider. The system does not infer dark romance from a generic romance label or classify a book from its title alone. Unrecognized useful subjects are retained; catalogue housekeeping labels are removed. Existing automatic tags are refreshed once, and custom tags remain untouched.

References: [Open Library Search API](https://openlibrary.org/dev/docs/api/search), [Google Books volume metadata](https://developers.google.com/books/docs/v1/reference/volumes).
