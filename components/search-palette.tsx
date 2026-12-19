"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import {
  Autocomplete,
  AutocompleteClear,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { DialogCloseIcon, DialogContent, DialogRoot, DialogTitle } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n/client";
import {
  completesInto,
  completionHint,
  emptyQueryGroups,
  entryId,
  foldForSearch,
  rememberRecent,
  searchAll,
  searchIndexStale,
  type SearchEntry,
  type SearchIndex,
  type SearchKind,
} from "@/lib/search";

/** The shell's search text, shared with the page: the board filters by it while it changes. */
type SearchState = {
  query: string;
  setQuery: (q: string) => void;
  /** The board registers what Enter does while it is showing (open the one matching student). Returns the unregister. */
  registerSubmit: (fn: () => void) => () => void;
  onSubmit: React.RefObject<(() => void) | null>;
};

export const SearchContext = createContext<SearchState | null>(null);

/**
 * The search text, shared with whatever page uses it. The target page filters live as it changes;
 * elsewhere, submitting navigates to `searchHref` with the query kept.
 */
export function useShellSearch() {
  const ctx = use(SearchContext);
  if (!ctx) throw new Error("useShellSearch() needs an <AppShell searchHref> above it.");
  return ctx;
}

/** `warm` starts loading the Students and Groups early, when a pointer or focus reaches a trigger. */
type PaletteControl = { available: boolean; open: () => void; warm: () => void };

export const SearchPaletteContext = createContext<PaletteControl>({ available: false, open: () => {}, warm: () => {} });

/**
 * Opens the search palette from anywhere under the shell. `available` is false where there is none
 * (a Student account), so a trigger can hide itself.
 */
export function useSearchPalette() {
  return use(SearchPaletteContext);
}

/** The look of a round icon button in the shell's chrome (the palette's trigger, the menu button, the drawer's close). */
export const ICON_BUTTON =
  "relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-ink transition-colors hover:bg-sunken [&_svg]:size-5";

/**
 * A search icon button that opens the palette; it renders nothing for a User without search. For
 * headers that have no sidebar (the phone's Home).
 */
export function SearchPaletteButton({ className }: { className?: string }) {
  const { t } = useI18n();
  const { available, open, warm } = useSearchPalette();
  if (!available) return null;
  return (
    <Tip label={t("nav.searchLabel")}>
      <Button
        onClick={open}
        onPointerEnter={warm}
        onFocus={warm}
        aria-label={t("nav.searchLabel")}
        data-tour="search-icon"
        className={className ?? ICON_BUTTON}
      >
        <Search aria-hidden />
      </Button>
    </Tip>
  );
}

/** Where the palette loads its Students and Groups from (`app/api/search-index/route.ts`). */
export const SEARCH_INDEX_URL = "/api/search-index";

/** `loading` and `error` only while there is no index to show: a reload keeps showing the last one. */
export type SearchIndexStatus = "idle" | "loading" | "ready" | "error";

/**
 * The palette's Students and Groups, fetched from `SEARCH_INDEX_URL` on the first `load()` and kept
 * for the life of the shell. A later `load()` (opening the palette again) fetches again only when
 * the index is stale (`searchIndexStale`: a minute old, or the server rendered `session` anew since)
 * and keeps the old one meanwhile; after a failure the next `load()` retries. One request at a time,
 * aborted on unmount.
 */
export function useSearchIndex(session: unknown) {
  const [state, setState] = useState<{ status: SearchIndexStatus; index: SearchIndex | null }>({
    status: "idle",
    index: null,
  });
  const loaded = useRef<{ at: number; session: unknown } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const currentSession = useRef(session);
  useEffect(() => {
    currentSession.current = session;
  }, [session]);
  useEffect(() => () => pending.current?.abort(), []);

  const load = useCallback(() => {
    const session = currentSession.current;
    if (pending.current || !searchIndexStale(loaded.current, Date.now(), session)) return;
    const request = new AbortController();
    pending.current = request;
    setState((s) => (s.index ? s : { status: "loading", index: null }));
    fetch(SEARCH_INDEX_URL, { cache: "no-store", signal: request.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`search index: HTTP ${res.status}`);
        const index = (await res.json()) as SearchIndex;
        loaded.current = { at: Date.now(), session };
        setState({ status: "ready", index });
      })
      .catch(() => {
        if (!request.signal.aborted) setState((s) => (s.index ? s : { status: "error", index: null }));
      })
      .finally(() => {
        if (pending.current === request) pending.current = null;
      });
  }, []);

  return { ...state, load };
}

const KIND_LABEL = {
  student: "nav.searchStudents",
  group: "nav.searchGroups",
  club: "nav.searchClubs",
  page: "nav.searchPages",
} as const satisfies Record<SearchKind, string>;

/** Where the palette keeps the entries opened last (`rememberRecent`), on this device. */
const RECENT_KEY = "unitakip.search-recent";

function readRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function remember(entry: SearchEntry) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(rememberRecent(readRecent(), entryId(entry))));
  } catch {}
}

/**
 * The search palette: a field over results grouped by kind. Before anything is typed it lists the
 * entries opened last on this device, then suggested pages; a query nothing matches says so. The arrows move the highlight, Tab
 * fills the highlighted name in (a Student's, Group's or Club's, never a page title) and Enter (or a click) opens it. With nothing highlighted, Enter
 * runs the target page's registered submit handler, or takes the query to `targetHref` from any
 * other page. The first Escape closes the results, the next clears the field, the last closes the
 * palette. Render it while it is open.
 */
export function SearchPalette({
  entries,
  indexStatus = "ready",
  targetHref,
  onClose,
}: {
  entries: readonly SearchEntry[];
  /** Whether the Students and Groups in `entries` are there yet: pages are found meanwhile. */
  indexStatus?: SearchIndexStatus;
  targetHref: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { query, setQuery, onSubmit } = useShellSearch();
  const inputRef = useRef<HTMLInputElement>(null);
  // The results hang from the whole field, not from the input inside it.
  const [pill, setPill] = useState<HTMLFormElement | null>(null);
  // Typing or focusing the field asks for the results; Escape, leaving it or opening one hides them.
  const [listWanted, setListWanted] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);

  // Read once per opening: the palette is rendered only while it is open.
  const [recent] = useState(readRecent);
  const typed = foldForSearch(query) !== "";
  const groups = useMemo(
    () =>
      typed
        ? searchAll(entries, query).map((g) => ({ id: g.kind, label: t(KIND_LABEL[g.kind]), items: g.items }))
        : emptyQueryGroups(entries, recent).map((g) => ({
            id: g.id,
            label: t(g.id === "recent" ? "nav.searchRecent" : "nav.searchSuggested"),
            items: g.items,
          })),
    [typed, entries, query, recent, t],
  );
  // While the Students and Groups load (or failed to), a query shows a note in the results.
  const indexNote =
    typed && (indexStatus === "loading" || indexStatus === "error")
      ? t(indexStatus === "loading" ? "nav.searchIndexLoading" : "nav.searchIndexFailed")
      : null;
  const noResults = typed && groups.length === 0 && indexNote === null;
  const listOpen = listWanted && (groups.length > 0 || indexNote !== null || noResults);
  const current = listOpen ? groups.flatMap((g) => g.items).find((e) => entryId(e) === highlighted) : undefined;
  const hint = current ? completionHint(query, current.name, current.kind) : null;

  const submit = () => {
    if (onSubmit.current) {
      onSubmit.current();
      onClose();
    } else if (query.trim()) {
      router.push(targetHref);
      onClose();
    } else inputRef.current?.focus();
  };

  const open = (entry: SearchEntry) => {
    setListWanted(false);
    remember(entry);
    router.push(entry.href);
    onClose();
  };

  return (
    <DialogRoot open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        variant="sheet"
        initialFocus={() => inputRef.current}
        className="sm:max-w-lg sm:!mt-[12vh] sm:!mb-auto"
      >
        <DialogTitle className="sr-only">{t("nav.searchLabel")}</DialogTitle>
        <div className="flex items-center gap-1 p-3 pe-2">
        <form
          ref={setPill}
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="relative flex h-11 min-w-0 flex-1 items-center rounded-full bg-sunken transition-shadow focus-within:bg-surface focus-within:shadow-[0_0_0_2px_var(--pine)]"
        >
          <Autocomplete
            value={query}
            onValueChange={(next, details) => {
              // Choosing a result opens it (below); the text stays what was typed.
              if (details.reason === "item-press") details.cancel();
              else setQuery(next);
            }}
            open={listOpen}
            onOpenChange={setListWanted}
            onHighlight={setHighlighted}
            // Ranked by `searchAll`, which folds case, accents and the Turkish i.
            filter={false}
            status={indexStatus === "loading" ? "loading" : indexStatus === "error" ? "error" : "idle"}
            autoHighlight
            openOnFocus
            // What screen readers hear once typing pauses, in the page's language.
            announcement={(change) =>
              change.type !== "results"
                ? null
                : change.loading
                  ? t("common.loading")
                  : change.count === 0
                    ? t("nav.searchNoResults", { query: change.query })
                    : t("nav.searchResults", { count: change.count })
            }
          >
            <Search aria-hidden className="ms-3.5 size-4 shrink-0 text-faint" />
            <div className="relative flex min-w-0 flex-1 self-stretch">
              {/* The rest of the highlighted name, behind the input and lined up after what was typed. */}
              {hint && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-2.5 text-sm whitespace-pre"
                >
                  <span className="invisible">{query}</span>
                  <span className="text-faint">{hint}</span>
                </span>
              )}
              <AutocompleteInput
                unstyled
                ref={inputRef}
                type="search"
                autoComplete="off"
                data-autofocus
                placeholder={t("nav.searchPlaceholder")}
                aria-label={t("nav.searchLabel")}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  // Not through `onValueChange`: a name Tab filled in is chosen without a change of text.
                  if (e.key === "Enter" && current) {
                    open(current);
                    return;
                  }
                  // Tab fills the highlighted name in (never a page title); once it is filled, Tab moves on as usual.
                  if (
                    e.key === "Tab" &&
                    current &&
                    completesInto(current.kind) &&
                    foldForSearch(current.name) !== foldForSearch(query)
                  ) {
                    e.preventDefault();
                    setQuery(current.name);
                    return;
                  }
                  // The first Escape closes the results, the next clears the field, the last closes the palette.
                  if (e.key !== "Escape" || listOpen) return;
                  if (query) {
                    e.preventDefault();
                    e.stopPropagation();
                    setQuery("");
                  } else onClose();
                }}
                enterKeyHint="search"
                className="relative min-w-0 flex-1 bg-transparent px-2.5 text-sm text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
              />
            </div>
            <AutocompleteClear
              aria-label={t("nav.clearSearch")}
              className="me-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-mute transition-colors hover:bg-sunken hover:text-ink [&_svg]:size-3.5"
            >
              <X aria-hidden />
            </AutocompleteClear>
            <AutocompleteContent anchor={pill} aria-label={t("nav.searchLabel")}>
              {indexNote && (
                <p role="status" className="px-3 py-1.5 text-xs text-mute">
                  {indexNote}
                </p>
              )}
              {noResults && (
                <AutocompleteEmpty className="px-3 py-1.5 text-sm text-mute">
                  {t("nav.searchNoResults", { query: query.trim() })}
                </AutocompleteEmpty>
              )}
              <AutocompleteList>
                {groups.map((group) => (
                  <AutocompleteGroup key={group.id}>
                    <AutocompleteGroupLabel>{group.label}</AutocompleteGroupLabel>
                    {group.items.map((entry) => (
                      <AutocompleteItem
                        key={entry.key}
                        value={entryId(entry)}
                        label={entry.name}
                        onClick={() => open(entry)}
                      >
                        {entry.name}
                      </AutocompleteItem>
                    ))}
                  </AutocompleteGroup>
                ))}
              </AutocompleteList>
            </AutocompleteContent>
          </Autocomplete>
        </form>
        <DialogCloseIcon className="!me-0" />
        </div>
      </DialogContent>
    </DialogRoot>
  );
}
