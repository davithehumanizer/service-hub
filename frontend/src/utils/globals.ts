const API_URL = process.env.REACT_APP_API_URL || "http://localhost:3000";

// Public origin of the PartsFinder catalogue, which serves spare part pages
// under its `data.` subdomain. The parts shown here come from its Meilisearch
// indexes, so a hit's objectID is the id that catalogue expects.
//
// CRA freezes REACT_APP_* into the bundle at build time: changing this needs a
// frontend rebuild, not a container restart.
const SPAREPARTS_URL =
  process.env.REACT_APP_SPAREPARTS_URL || "https://data.spareparts.care2repair.eu";

/** Page for one spare part in the PartsFinder catalogue, in the visitor's language. */
const sparePartCatalogueUrl = (objectID: string): string =>
  `${SPAREPARTS_URL}/items/${encodeURIComponent(objectID)}`;

/**
 * The catalogue's own search, opened on spare parts. Carrying the term over
 * means the visitor does not retype what they just searched here.
 */
const sparePartsCatalogueSearchUrl = (query?: string): string => {
  const params = new URLSearchParams({ tab: "spare_parts" });
  // The catalogue refuses a longer term with an error page.
  if (query) params.set("q", query.slice(0, 192));

  return `${SPAREPARTS_URL}/?${params}`;
};

export {
  API_URL,
  SPAREPARTS_URL,
  sparePartCatalogueUrl,
  sparePartsCatalogueSearchUrl,
};
