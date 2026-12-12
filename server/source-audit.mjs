// Evidence: docs/SOURCE-AUDIT-1.7.md and docs/source-audit-1.7.json.
// These are dated observations, not a claim of continuous availability.
const findings = {
  openiti: [
    "limited",
    "Primary Arabic editions are indexed from an official, pinned OpenITI release. Full texts open in the reader; large works are divided into navigable sections. OCR and transcription quality varies.",
    "Search in Arabic or transliterated author/title. Open Contents for large works. Download fetches every section before marking the complete work offline. Large works need sufficient device storage and memory. Preserve OpenITI attribution and the CC BY-NC-SA license.",
  ],
  gutenberg: [
    "limited",
    "The catalogue snapshot remains searchable, but live metadata and English/French text downloads returned HTTP 503 maintenance responses on 30 November. PGLAF reports rebuilding the website. The documented mirror also timed out from this server.",
    "Previously saved editions and the two complete starter books remain readable. Try Wikisource, another edition, or local import while the provider recovers. Refresh failures preserve the last good catalogue.",
  ],
  wikisource: [
    "working",
    "English, French and Arabic search and text passed. Results can be poems, contents pages or chapters, rather than complete books.",
    "Open Contents in the reader to follow the work's chapters. Select a language before searching; import a complete EPUB when you need the entire work offline.",
  ],
  openlibrary: [
    "limited",
    "Search passed in all three languages. The French Madame Bovary record now opens after checking older linked editions. The sampled English and Arabic first results still have no public download.",
    "The reader checks public editions in the requested language. Choose another format, search your fallback library, or import a copy you already have.",
  ],
  archive: [
    "limited",
    "All three language searches and sampled full texts passed, along with actual PDF bytes. Restricted editions correctly stay unavailable.",
    "Automatic tries text, then EPUB/PDF when text fails. Choose PDF for scans or EPUB for reflowable text. Downloads retry interrupted chunks and save only complete files.",
  ],
  hindawi: [
    "limited",
    "The website and tested EPUB are challenged, but the publisher's advertised PDF server returned a complete 366-page Arabic book with its title and author. Search is not connected.",
    "Paste a Safahat or Hindawi book link below. Available public PDFs up to 32 MB download into the reader and remain offline. Copyright notices stay in the file. Unavailable PDFs stop with an explanation; EPUB challenges are not bypassed.",
  ],
  gallica: [
    "limited",
    "Live Gallica metadata, text and IIIF services are challenged. BnF's official bulk-download service works; a validated French BnF–OBVIL text subset is imported and searchable here. Malformed XML files were excluded.",
    "Search this library or paste a link to an imported edition. Its OCR text opens and saves offline, with BnF–OBVIL attribution. This is a limited text collection, not all Gallica scans; original OCR errors may remain. Gallica reuse conditions apply.",
  ],
  standardebooks: [
    "limited",
    "The catalogue opens, but anonymous OPDS returns HTTP 401. The EPUB URL first returns HTML; the publisher's download action was verified to return actual EPUB bytes.",
    "Paste an individual Standard Ebooks book page below. MLibrary follows its public download action, saves the EPUB and opens it automatically. The authenticated OPDS feed remains separate; use Gutenberg as your searchable fallback.",
  ],
  doab: [
    "limited",
    "Searchable public metadata and the OAI endpoint work. The sampled English OAPEN-hosted edition returned HTTP 403; the sampled French and Arabic OpenEdition links need a separate publisher adapter. Catalogue inclusion does not guarantee a downloadable file.",
    "Supported public publisher files import with their license. Open the original source from a failed reader attempt; Android's DOAB/OAPEN browser can import a successful public download. Other publisher hosts use your browser and Share/Open with MLibrary. Unsupported editions offer local import or another edition.",
  ],
  oapen: [
    "limited",
    "Indexed English/French metadata remains searchable, but the sampled OAI records and direct public PDF now return HTTP 403 browser verification. Earlier successful downloads do not establish current availability.",
    "Use Open source from the reader to complete any verification in the Android browser and import an available EPUB/PDF. Provider acceptance is not guaranteed. Saved files remain readable. Server requests are paced and stop on access denial or rate limits.",
  ],
  qdl: [
    "blocked",
    "The collection and search again returned HTTP 403 verification pages. Earlier probes also found challenged IIIF and PDF routes. A British Library OCR training dataset contains sample pages, not complete QDL books.",
    "On Android, use Browse & import PDF: complete any verification in the on-device browser, then choose QDL's PDF download. A successful download imports into the offline reader. If the embedded browser is refused, use Chrome, download, then Open with / Share to MLibrary. This user-assisted route does not unlock automated catalogue access; live QDL verification remains provider-dependent.",
  ],
};
export function sourceAudit(id) {
  const added = {
    libgen: [
      "limited",
      "Live search and current metadata requests worked on 30 November 2026. An English EPUB and French PDF were downloaded completely and matched their catalogue hashes. Arabic metadata search also worked; not every file was tested.",
      "Search by title or author, then open an EPUB/PDF. Downloads are checked against the exact file hash, without a fixed book-size cap. Unavailable editions keep their source-page option. Anna records also try this exact-file route.",
    ],
    memory: [
      "limited",
      "Public catalogue search works. A complete 932,712-byte EPUB was downloaded and its container verified on 30 November. The home shelf is a metadata sample; file availability varies by edition.",
      "Search by title or author, then open a supported EPUB/PDF to import it automatically. Language filtering applies to each upstream result page. If a file is unavailable, use the source page or another edition.",
    ],
    unglue: [
      "limited",
      "A bounded, growing OPDS snapshot is searchable; it is not the entire advertised catalogue.",
      "Open an edition to download its public EPUB/PDF. Publisher-hosted files outside the supported service offer the original download page.",
    ],
    fadedpage: [
      "working",
      "Public English and French catalogue metadata is indexed. Downloads require the session from the book page.",
      "MLibrary opens that normal publisher session and imports the complete EPUB/PDF automatically. Canadian public-domain conditions remain attached.",
    ],
    globalgrey: [
      "working",
      "Category metadata is searchable and public publisher EPUB/PDF links are resolved on demand.",
      "Choose a book to download it into the reader. Original credits and branding remain in the file; personal-use publisher terms apply.",
    ],
    annas: [
      "limited",
      "A public recent-books feed and local metadata preview are searchable. The feed supplies titles and identifiers only; missing authors and languages stay unknown. A new free account signed in successfully, but search still reached DDoS-Guard. The official download API is members-only.",
      "Opening an Anna record always offers free slow servers in the device browser. Complete verification and any queue; supported EPUB/PDF downloads import automatically on Android. A second HTTPS slow server is offered. No LibGen fallback or paid API is used for Anna records.",
    ],
  };
  const [status, finding, solution] = added[id] || findings[id];
  return {
    status,
    finding,
    solution,
    checkedAt: ["libgen", "annas"].includes(id)
      ? "2026-11-30T13:00:00.000Z"
      : id === "memory"
        ? "2026-11-30T12:04:21.222Z"
        : "2026-11-30T09:55:51.744Z",
  };
}
