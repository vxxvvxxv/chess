/**
 * "Study this opening in a new tab" links.
 *
 * The link opens the app with `?study=opening&eco=…&name=…`; that tab starts
 * in training mode on the opening tutorials, opens the matching tutorial (or
 * the list filtered to the opening family) and never touches the autosaved
 * game of the main tab.
 */

const STUDY_PARAM = "study";

/**
 * Build the URL of the study tab for an opening, on top of the current page
 * URL (keeps the deploy base path, drops any existing query/hash).
 * @param {{ name?: string, eco?: string }} opening
 * @param {string} [currentHref]  Defaults to window.location.href
 */
export const buildOpeningStudyUrl = (opening, currentHref) => {
  const href =
    currentHref ??
    (typeof window === "undefined"
      ? "http://localhost/"
      : window.location.href);
  const url = new URL(href);
  url.search = "";
  url.hash = "";
  url.searchParams.set(STUDY_PARAM, "opening");
  if (opening?.eco) url.searchParams.set("eco", opening.eco);
  if (opening?.name) url.searchParams.set("name", opening.name);
  return url.toString();
};

/**
 * Parse a study request from a query string.
 * @returns {{ type: "opening", eco: string, name: string } | null}
 */
export const parseStudyRequest = (search) => {
  const params = new URLSearchParams(search || "");
  if (params.get(STUDY_PARAM) !== "opening") return null;
  const eco = (params.get("eco") || "").trim();
  const name = (params.get("name") || "").trim();
  if (!eco && !name) return null;
  return { type: "opening", eco, name };
};

/**
 * Opening family used to search tutorials: the first word of the name
 * ("Sicilian Defense" → "Sicilian", "Caro-Kann Defense" → "Caro-Kann").
 */
export const openingFamily = (name) =>
  String(name || "")
    .trim()
    .split(/[\s:]+/)[0] || "";

/**
 * Tutorials of a catalog matching an opening: exact ECO first, otherwise the
 * opening family in the tutorial's tags or title. Tags are in English in both
 * catalogs, so this works for the Russian catalog too.
 * @param {{ eco?: string, title?: string, tags?: string[] }[]} items
 * @param {{ eco?: string, name?: string }} opening
 */
export const findTutorialsForOpening = (items, opening) => {
  const list = Array.isArray(items) ? items : [];
  const eco = String(opening?.eco || "").toUpperCase();
  if (eco) {
    const exact = list.filter(
      (item) => String(item.eco || "").toUpperCase() === eco,
    );
    if (exact.length > 0) return exact;
  }
  const family = openingFamily(opening?.name).toLowerCase();
  if (!family) return [];
  return list.filter(
    (item) =>
      (item.tags || []).some((tag) => String(tag).toLowerCase() === family) ||
      String(item.title || "")
        .toLowerCase()
        .startsWith(family),
  );
};
