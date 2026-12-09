/**
 * Folds text for name search, so a query matches however it was typed: case, accents and the
 * Turkish dotted/dotless i are ignored ("sukru" finds "Şükrü", "ivan" finds "Ivan" under any UI
 * locale, "ISIK" finds "Işık").
 */
export function foldForSearch(text: string) {
  return text
    .replace(/[İIı]/g, "i")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The students a search most likely means, best first: names that start with the query, then
 * names with a word that does (a last name), then names that merely contain it.
 */
export function rankSuggestions<T extends { name: string }>(
  students: readonly T[],
  query: string,
  limit = Infinity,
): T[] {
  const q = foldForSearch(query);
  if (!q) return [];
  const tier = (name: string) => {
    const folded = foldForSearch(name);
    if (folded.startsWith(q)) return 0;
    if (folded.includes(` ${q}`)) return 1;
    return folded.includes(q) ? 2 : -1;
  };
  return students
    .map((student) => ({ student, tier: tier(student.name) }))
    .filter((s) => s.tier >= 0)
    .sort((a, b) => a.tier - b.tier)
    .slice(0, limit)
    .map((s) => s.student);
}

/**
 * The faint rest of `name` shown after what was typed, so the field reads as the whole name; none
 * when the name doesn't start with it (a last-name match), as the rest wouldn't line up.
 */
export function completionHint(query: string, name: string): string | null {
  const typed = name.slice(0, query.length);
  return foldForSearch(typed) === foldForSearch(query) ? name.slice(query.length) : null;
}

/** What a key does in the search field while it suggests students. */
export type SearchKeyAction =
  | { type: "move"; highlight: number }
  | { type: "fill"; index: number }
  | { type: "open"; index: number }
  | { type: "close" };

/**
 * The search field's keys while it suggests students: the arrows move the highlight round the list,
 * Tab fills in the highlighted name (once it is `filled`, Tab moves on as usual), Enter opens that
 * student and Escape closes the list. Null leaves the key to the browser.
 */
export function searchKey(
  key: string,
  { highlight, count, filled = false }: { highlight: number; count: number; filled?: boolean },
): SearchKeyAction | null {
  if (count === 0) return null;
  if (key === "ArrowDown") return { type: "move", highlight: (highlight + 1) % count };
  if (key === "ArrowUp") return { type: "move", highlight: (highlight - 1 + count) % count };
  if (key === "Tab") return filled ? null : { type: "fill", index: highlight };
  if (key === "Enter") return { type: "open", index: highlight };
  if (key === "Escape") return { type: "close" };
  return null;
}
