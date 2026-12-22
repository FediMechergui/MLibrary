import { collectionSources } from "../shared/collections.mjs";
import { collectionIndex } from "./collections.mjs";
// Evidence: docs/SOURCE-AUDIT-1.7.md and docs/source-audit-1.7.json.
// These are dated observations, not a claim of continuous availability.
const findings = {
  openiti: [
    "limited",
    "Primary Arabic editions are indexed from an official, pinned OpenITI release. Full texts open in the reader; large works are divided into navigable sections. OCR and transcription quality varies.",
    "Search in Arabic or transliterated author/title. Open Contents for large works. Download fetches every section before marking the complete work offline. Large works need sufficient device storage and memory. Preserve OpenITI attribution and the CC BY-NC-SA license.",
  ],
  gutenberg: [
    "working",
    "English and French texts opened in the reader. The indexed collection has limited Arabic coverage.",
    "Search by title or author. The reader verifies the public-domain declaration before fetching a text.",
  ],
  wikisource: [
    "working",
    "English, French and Arabic search and text passed. Results can be poems, contents pages or chapters, rather than complete books.",
    "Open Contents in the reader to follow the work's chapters. Select a language before searching; import a complete EPUB when you need the entire work offline.",
  ],
  openlibrary: [
    "limited",
    "Open Library lists works, including some with only borrowing options or catalogue information.",
    "Automatic checks linked texts, matching editions in enabled libraries and verified online scans. Borrowing stays with Open Library.",
  ],
  archive: [
    "limited",
    "Search is limited to scans with a recognized open license or public-domain statement. Restricted files remain unavailable.",
    "Automatic tries text, then EPUB/PDF when text fails. Choose PDF for scans or EPUB for reflowable text. Downloads retry interrupted chunks and save only complete files.",
  ],
  gallica: [
    "limited",
    "Live Gallica metadata, text and IIIF services are challenged. BnF's official bulk-download service works; a validated French BnF–OBVIL text subset is imported and searchable here. Malformed XML files were excluded.",
    "Search this library or paste a link to an imported edition. Its OCR text opens and saves offline, with BnF–OBVIL attribution. This is a limited text collection, not all Gallica scans; original OCR errors may remain. Gallica reuse conditions apply.",
  ],
  standardebooks: [
    "limited",
    "Public edition metadata is indexed from the publisher’s GitHub organization. Book availability is checked when opening an edition.",
    "Search by title or author, or paste an individual Standard Ebooks page. The app imports the publisher’s public EPUB.",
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
  if (collectionSources.includes(id)) {
    const { entries, updatedAt } = collectionIndex(id);
    return {
      status: "limited",
      finding:
        entries.length.toLocaleString("en") +
        " indexed editions. Coverage and publisher availability vary.",
      solution:
        "Search this selection and open a book to save its EPUB or PDF in the reader. If a file is unavailable, try another edition.",
      checkedAt: updatedAt,
    };
  }
  const added = {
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
  };
  const [status, finding, solution] = added[id] || findings[id];
  return {
    status,
    finding,
    solution,
    checkedAt: [
      "gutenberg",
      "standardebooks",
      "archive",
      "openlibrary",
    ].includes(id)
      ? "2026-12-18T12:58:00.000Z"
      : "2026-11-30T09:55:51.744Z",
  };
}
