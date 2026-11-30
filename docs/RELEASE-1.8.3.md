# MLibrary 1.8.3

Fixes rejection of valid legacy MOBI headers, including the supplied 228-byte-header, Huff/CDIC-compressed book. Conversion now runs its decompression in a worker. Overlapping dialogs release their scroll locks correctly, and import errors distinguish decoding problems from the file-size limit.

Book details now supports local cover uploads with crop, zoom, position and fit controls. Browser image formats plus HEIC/HEIF and TIFF are decoded locally and saved as a compact JPEG. Limits: 20 MB input and 40 megapixels. Animated images use a still frame; TIFF uses its first page. Proprietary camera RAW formats are not guaranteed. Custom covers survive library backups.

Tags default to embedded/source subjects. Missing tags are looked up through Open Library, with Google Books as a fallback. Matching checks titles and authors or ISBN; results are cached and failures never prevent reading. Tags are editable beside the cover, and custom edits—including removing all tags—are preserved. Suggestions can also be requested manually. No paid API key is used.

Android package `app.mlibrary.reader`, version code 15, existing signing certificate.

Metadata references: [Open Library search](https://openlibrary.org/dev/docs/api/search), [Google Books volumes](https://developers.google.com/books/docs/v1/reference/volumes).

Image codecs: [heic-to 1.6.7](https://github.com/hoppergee/heic-to) (LGPL-3.0, unmodified CSP build, lazy loaded) and [UTIF 3.1.0](https://github.com/photopea/UTIF.js) (MIT). Notices ship in `public/licenses`. The corresponding source is available from the linked repositories and exact npm package versions in package-lock.json; rebuild with `npm ci` and `npm run build` to replace either codec.
