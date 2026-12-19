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
 * How well `folded` (a folded name) matches the folded query `q`, best first: 0 starts with it,
 * 1 has a word that does (a last name), 2 merely contains it, -1 no match.
 */
const tierOf = (folded: string, q: string) => {
  if (folded.startsWith(q)) return 0;
  if (folded.includes(` ${q}`)) return 1;
  return folded.includes(q) ? 2 : -1;
};

/**
 * Whether the palette may complete what was typed into an entry of `kind` (the faint hint, Tab
 * filling it in): a Student's, Group's or Club's name, never a page title, since what is typed is
 * usually a name ("Can" is a Student, not the start of "Canlı pano").
 */
export const completesInto = (kind: SearchKind) => kind !== "page";

/**
 * The faint rest of `name` shown after what was typed, so the field reads as the whole name; none
 * when the name doesn't start with it (a last-name match), as the rest wouldn't line up, or when
 * the entry is a page (`completesInto`).
 */
export function completionHint(query: string, name: string, kind: SearchKind = "student"): string | null {
  if (!completesInto(kind)) return null;
  const typed = name.slice(0, query.length);
  return foldForSearch(typed) === foldForSearch(query) ? name.slice(query.length) : null;
}

/** What the search palette finds. */
export type SearchKind = "student" | "group" | "club" | "page";

/** An active Student the search can find; the palette formats the name in the page's locale. */
export type SearchStudent = { publicId: string; firstName: string; lastName: string };

/** A Group or Club the search can find. */
export type SearchGroupItem = { publicId: string; name: string; kind: "group" | "club" };

/**
 * What the palette finds besides pages, loaded the first time it opens (GET /api/search-index,
 * staff only) rather than with every render of the shell.
 */
export type SearchIndex = { students: SearchStudent[]; groups: SearchGroupItem[] };

/** How long a loaded index is reused before opening the palette loads it again. */
export const SEARCH_INDEX_MAX_AGE_MS = 60_000;

/**
 * Whether opening the palette should load the index (again): never loaded, older than
 * `SEARCH_INDEX_MAX_AGE_MS`, or the server has rendered the shell since (`session` is the shell's
 * session data, a new object after every server render: a Server Action's, a `router.refresh()`),
 * so a Student or Group just added, renamed or deactivated is found as it is now.
 */
export function searchIndexStale(
  loaded: { at: number; session: unknown } | null,
  now: number,
  session: unknown,
): boolean {
  return loaded === null || loaded.session !== session || now - loaded.at >= SEARCH_INDEX_MAX_AGE_MS;
}

/** The order of the kinds when their best matches are equally good. */
const KIND_ORDER: readonly SearchKind[] = ["student", "group", "club", "page"];

export type SearchEntry = {
  kind: SearchKind;
  key: string;
  name: string;
  href: string;
  /** Other words that find the entry, ranked below its name (a page also called "Duty plan"). */
  keywords?: readonly string[];
};

export type SearchGroup = { kind: SearchKind; items: SearchEntry[] };

/** A keyword match ranks after any name match. */
const KEYWORD_TIER = 3;

/** The tier of an entry for the folded query `q`: its name's, else its best keyword's, else -1. */
function entryTier(entry: SearchEntry, q: string) {
  const byName = tierOf(foldForSearch(entry.name), q);
  if (byName >= 0 || !entry.keywords?.some((k) => tierOf(foldForSearch(k), q) >= 0)) return byName;
  return KEYWORD_TIER;
}

/**
 * The palette's results: the entries matching `query`, grouped by kind. Each group is ranked best
 * first (names that start with the query, then names with a word that does, then names that merely
 * contain it, then keywords), and the group holding the best match comes first, so the first
 * result overall is the best one. At most `limit` per kind.
 */
export function searchAll(entries: readonly SearchEntry[], query: string, limit = 6): SearchGroup[] {
  const q = foldForSearch(query);
  if (!q) return [];
  const groups = KIND_ORDER.map((kind) => {
    const ranked = entries
      .filter((e) => e.kind === kind)
      .map((entry) => ({ entry, tier: entryTier(entry, q) }))
      .filter((m) => m.tier >= 0)
      .sort((a, b) => a.tier - b.tier);
    return { kind, best: ranked[0]?.tier ?? 9, items: ranked.slice(0, limit).map((m) => m.entry) };
  }).filter((g) => g.items.length > 0);
  return groups.sort((a, b) => a.best - b.best).map(({ kind, items }) => ({ kind, items }));
}

/** How many entries the palette remembers as opened last. */
export const RECENT_LIMIT = 8;

/** The ids (`kind:key`) of the entries opened last, newest first: `id` moves to the front, once, keeping at most `max`. */
export function rememberRecent(recent: readonly string[], id: string, max = RECENT_LIMIT): string[] {
  return [id, ...recent.filter((r) => r !== id)].slice(0, max);
}

/** The id an entry is remembered by, and highlighted by in the palette. */
export const entryId = (entry: Pick<SearchEntry, "kind" | "key">) => `${entry.kind}:${entry.key}`;

export type EmptyQueryGroup = { id: "recent" | "suggested"; items: SearchEntry[] };

/**
 * What the palette shows before anything is typed: the entries opened last that still exist
 * (`recent`, newest first), then the first pages of the Navigation not among them, at most `limit`
 * of each. Groups with nothing in them are left out.
 */
export function emptyQueryGroups(
  entries: readonly SearchEntry[],
  recent: readonly string[],
  limit = 5,
): EmptyQueryGroup[] {
  const byId = new Map(entries.map((e) => [entryId(e), e]));
  const opened = recent.flatMap((id) => byId.get(id) ?? []).slice(0, limit);
  const shown = new Set(opened.map(entryId));
  const suggested = entries.filter((e) => e.kind === "page" && !shown.has(entryId(e))).slice(0, limit);
  const groups: EmptyQueryGroup[] = [
    { id: "recent", items: opened },
    { id: "suggested", items: suggested },
  ];
  return groups.filter((g) => g.items.length > 0);
}
