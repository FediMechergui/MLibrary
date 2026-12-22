export const collectionNames = {
  aco: "NYU Arabic Collections Online",
  bibebook: "Bibebook",
  commons: "Wikimedia Commons",
  storybooks: "Storybooks Canada",
  worldbank: "World Bank Open Knowledge Repository",
  beq: "Bibliothèque électronique du Québec",
  bnr: "Bibliothèque numérique romande",
  openstax: "OpenStax",
  thoth: "Thoth · Open access publishers",
  wellcome: "Wellcome Collection",
  hindawi: "Hindawi / Safahat",
  opentextbooks: "Open Textbook Library",
  sherlock: "The Complete Sherlock Holmes",
  loyalbooks: "Loyal Books",
  exclassics: "Ex-Classics",
  efele: "ÉFÉLÉ",
  elg: "Ebooks libres et gratuits",
  openedition: "OpenEdition Books",
  wsexport: "Wikisource Export",
};
export const collectionSources = Object.keys(collectionNames);
export function collectionKey(source, key) {
  return (
    Object.hasOwn(collectionNames, source) &&
    typeof key === "string" &&
    !key.includes("..") &&
    (source === "hindawi"
      ? /^\d{8}$/
      : /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/
    ).test(key)
  );
}

export const collectionSites = [
  "aco.dlib.nyu.edu",
  "www.bibebook.com",
  "commons.wikimedia.org",
  "www.storybookscanada.ca",
  "openknowledge.worldbank.org",
  "beq.ebooksgratuits.com",
  "ebooks-bnr.com",
  "openstax.org",
  "thoth.pub",
  "doi.org",
  "wellcomecollection.org",
  "iiif.wellcomecollection.org",
  "www.safahat.org",
  "open.umn.edu",
  "sherlock-holm.es",
  "www.loyalbooks.com",
  "www.exclassics.com",
  "efele.net",
  "www.ebooksgratuits.com",
  "books.openedition.org",
  "mayflybooks.org",
  "www.hindawi.org",
];
