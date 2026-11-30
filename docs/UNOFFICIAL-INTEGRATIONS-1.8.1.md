# Unofficial integration investigation — 30 November 2026

## Verified route: Library Genesis

The `.la` and `.gl` mirrors returned real search tables. `/json.php?object=f&addkeys=*&md5=…` returned file metadata, and `object=e&ids=…` returned its linked edition metadata. An older `ids=…&fields=…` request instead returned `No Request keys`. A 200 response containing the nginx welcome page is rejected, not counted as an empty search.

The [halfurness client notes](https://pkg.go.dev/github.com/halfurness/libgen-cli) and [cal-annas implementation](https://github.com/an1nf/cal-annas/blob/main/annas_archive.py) supplied leads. We independently tested the current pages and implemented our own bounded adapter; third-party clients were not installed or executed.

| Probe                       | Observed outcome                                                                                                                                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| English title + author      | Search returned EPUB/PDF metadata for Jane Austen's _Pride and Prejudice_.                                                                                                                                             |
| French title + author       | _Madame Bovary_ returned French editions; page 2 returned additional editions.                                                                                                                                         |
| Arabic title                | `ألف ليلة وليلة` returned Arabic records. Arabic file downloads were not verified.                                                                                                                                     |
| Previously requested titles | French search returned Maggie Nelson's _Les Argonautes_ (PDF metadata), and English author search returned Haruki Murakami entries including _The Wind-Up Bird Chronicle_. These particular downloads were not tested. |
| English EPUB                | 933,180 bytes; MD5 `a422afa97f6e6728f67a2fc566c5e600`; ZIP, EPUB mimetype and container verified.                                                                                                                      |
| French PDF                  | 1,006,310 bytes; MD5 `7e7605b73cda99a8757b8d8914e68a72`; PDF signature verified.                                                                                                                                       |
| Download routing            | The advertised `ads.php` page issued a temporary `get.php` link, which redirected to `cdn3.booksdl.lc`. Complete files matched the metadata hashes.                                                                    |

The app exposes live title/author search, EPUB/PDF automatic reader import, source-link import, and a small home sample. Language filtering applies to each upstream page; returned match counts are not total catalogue sizes. Duplicate file hashes are removed within a page. The home sample is refreshed with `npm run catalog:libgen` and the existing weekly catalogue workflow, retaining the previous sample on failure.

Anna records now try the same MD5 through LibGen. This only finds overlapping files. It does not turn the local Anna preview into a full Anna search index, and does not promise every result can be downloaded. The original Anna browser option remains when no matching supported file is available.

Downloads resolve temporary links on demand. The backend accepts only the two observed mirrors and the observed CDN path, preserves the referring download page, caps files at 50 MiB, validates the complete length and MD5 before serving chunks, and limits its existing download queue/cache. Search falls back on a broken mirror but stops on HTTP 429. Neither account keys nor paid APIs are involved. Metadata/download pages are parsed as data; embedded scripts and advertising links are not executed.

## Other candidates checked

| Candidate                                                                     | Evidence and outcome                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [bitesized/annas-archive-api](https://github.com/bitesized/annas-archive-api) | A wrapper around protected HTML search and the official member download API. It claims an account cookie helps search, but our signed-in free account still reached DDoS-Guard. No independent free download service was established.                         |
| [iziplay/anna-api](https://github.com/iziplay/anna-api)                       | A self-hosted PostgreSQL metadata index populated from exports. No hosted endpoint was found. Requires a separate database and import worker; cannot run as a drop-in Netlify function.                                                                       |
| [TribeStick](https://anna.tribestick.com/)                                    | Its published frontend advertises a free tier of 50 search requests/month, while download links appear in paid plans. Its documented `/searchBook` request returned HTTP 404. No account or subscription was created and no Anna credentials were sent there. |
| [lib3 on PyPI](https://pypi.org/project/lib3/)                                | Read the published wheel as text after verifying SHA-256, without installing it. Its `gateway.magnode.ru` API hostname returned DNS `ENOTFOUND`. The previously tested Liber3 frontend's `lgate.glitternode.ru` endpoint was also unavailable.                |
| [Librarr](https://github.com/JeremiahM37/librarr)                             | Its provider definitions helped identify the additional LibGen mirrors. A list of configured providers alone was not treated as proof that their downloads work.                                                                                              |

These observations are dated tests, not uptime guarantees. The full Anna metadata export remains a possible independent-search route, but it requires substantial indexing/storage infrastructure; this update did not download the full export.
