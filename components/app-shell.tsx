"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Suspense,
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowLeft, Menu, Search, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { useAppPath } from "@/components/app-nav";

/** From here the guide sits beside the content; below it opens as a drawer over the page. */
const WIDE = "(width >= 80rem)";
/** Remembers, per device, that someone folded the guide down to the mini rail. */
const COLLAPSED_KEY = "unitakip.guide-collapsed";

type SearchState = {
  query: string;
  setQuery: (q: string) => void;
  /** The board registers what Enter does while it is showing (open the one matching student). Returns the unregister. */
  registerSubmit: (fn: () => void) => () => void;
  onSubmit: React.RefObject<(() => void) | null>;
};

const SearchContext = createContext<SearchState | null>(null);

/**
 * The top-bar search, shared with whatever page uses it. The board filters live as it changes;
 * elsewhere, submitting goes to the board with the query kept.
 */
export function useShellSearch() {
  const ctx = use(SearchContext);
  if (!ctx) throw new Error("useShellSearch() needs an <AppShell search> above it.");
  return ctx;
}

function subscribeWide(cb: () => void) {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** The folded-guide preference: localStorage when it works, memory when it doesn't. */
let collapsedMemory = false;
const collapsedListeners = new Set<() => void>();
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return collapsedMemory;
  }
}
function writeCollapsed(next: boolean) {
  collapsedMemory = next;
  try {
    localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
  } catch {}
  collapsedListeners.forEach((l) => l());
}
function subscribeCollapsed(cb: () => void) {
  collapsedListeners.add(cb);
  return () => {
    collapsedListeners.delete(cb);
  };
}
const useCollapsed = () => useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);

const useWide = () =>
  useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );

/**
 * The app frame, laid out like a video site: a top bar (menu button, wordmark, centred search,
 * Admin, account), a guide down the start side and the page beside it.
 *
 * - From 1280px the full guide (240px) sits beside the content; the menu button folds it to the
 *   mini rail and back, remembered per device.
 * - 768 to 1280px: the mini rail (80px) sits beside the content and the menu button opens the full
 *   guide as a drawer over the page.
 * - Below 768px: no rail; the menu button opens the drawer, and search folds into an icon that
 *   opens a full-width search field over the bar.
 */
export function AppShell({
  home,
  search = false,
  guide,
  mini,
  account,
  actions,
  footer,
  children,
}: {
  /** Where the wordmark goes. */
  home: string;
  /** Show the top-bar search (staff only). */
  search?: boolean;
  /** The full guide's nav, already wrapped in its own Suspense. */
  guide: React.ReactNode;
  /** The mini rail's nav, likewise. */
  mini: React.ReactNode;
  account: React.ReactNode;
  /** Top-bar links just before the avatar (Admin, for admins). */
  actions?: React.ReactNode;
  /** Legal links at the foot of the guide. */
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const wide = useWide();
  const collapsed = useCollapsed();
  const [drawerWanted, setDrawerOpen] = useState(false);
  // Once wide, the guide is in place (or folded on purpose): a drawer opened while narrow ends.
  const drawerOpen = drawerWanted && !wide;
  const [query, setQuery] = useState("");
  const onSubmit = useRef<(() => void) | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);

  const onNavigate = useCallback((path: string) => {
    // Any navigation closes the drawer.
    setDrawerOpen(false);
    // Leaving the board drops the search; arriving at it (from a submit elsewhere) keeps it.
    if (path !== "/board") setQuery("");
  }, []);

  // The open drawer is modal: Escape closes it, the page behind can't scroll, focus starts inside.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setDrawerOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    drawer.current?.querySelector<HTMLElement>("a[href], button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = overflow;
    };
  }, [drawerOpen]);

  const toggleGuide = () => {
    if (window.matchMedia(WIDE).matches) writeCollapsed(!collapsed);
    else setDrawerOpen((o) => !o);
  };

  const registerSubmit = useCallback((fn: () => void) => {
    onSubmit.current = fn;
    return () => {
      if (onSubmit.current === fn) onSubmit.current = null;
    };
  }, []);
  const searchState = useMemo(() => ({ query, setQuery, registerSubmit, onSubmit }), [query, registerSubmit]);
  // In place beside the content: wide and not folded. Otherwise the guide is the drawer.
  const docked = wide && !collapsed;

  return (
    <SearchContext value={searchState}>
      {/* Reading the path can suspend on routes with request-time params; keep it out of the frame. */}
      <Suspense fallback={null}>
        <PathWatcher onChange={onNavigate} />
      </Suspense>
      <div data-app-shell data-guide={collapsed ? "collapsed" : "expanded"} className="group/shell flex flex-1 flex-col">
        <TopBar
          home={home}
          search={search}
          menuButton={menuButton}
          actions={actions}
          menuExpanded={wide ? !collapsed : drawerOpen}
          onMenu={toggleGuide}
          account={account}
        />

        {/* Mini rail: 768px up, whenever the full guide isn't docked. */}
        <nav
          aria-label={t("nav.main")}
          className="fixed start-0 top-14 bottom-0 z-20 hidden w-20 overflow-y-auto bg-ground px-1 pt-1 md:block xl:group-data-[guide=expanded]/shell:hidden"
        >
          {mini}
        </nav>

        {/* The full guide: docked from 1280px, otherwise a drawer over a scrim. */}
        <div
          aria-hidden
          onClick={() => setDrawerOpen(false)}
          className={`fixed inset-0 z-40 bg-scrim transition-opacity duration-200 xl:hidden ${
            drawerOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />
        <aside
          ref={drawer}
          aria-label={t("nav.main")}
          inert={!docked && !drawerOpen}
          aria-modal={drawerOpen || undefined}
          role={drawerOpen ? "dialog" : undefined}
          className={`fixed inset-y-0 start-0 z-50 flex w-60 flex-col bg-surface shadow-[var(--shadow-lift)] transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none ${
            drawerOpen ? "visible translate-x-0" : "invisible -translate-x-full rtl:translate-x-full"
          } xl:group-data-[guide=expanded]/shell:visible xl:group-data-[guide=expanded]/shell:top-14 xl:group-data-[guide=expanded]/shell:z-20 xl:group-data-[guide=expanded]/shell:translate-x-0 xl:group-data-[guide=expanded]/shell:bg-ground xl:group-data-[guide=expanded]/shell:shadow-none xl:group-data-[guide=expanded]/shell:transition-none`}
        >
          {/* The drawer repeats the bar's start so the menu button stays where the thumb left it. */}
          <div className="flex h-14 shrink-0 items-center gap-2 px-2 xl:group-data-[guide=expanded]/shell:hidden">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                menuButton.current?.focus();
              }}
              aria-label={t("common.close")}
              className="grid size-10 place-items-center rounded-full text-ink transition-colors hover:bg-sunken [&_svg]:size-5"
            >
              <Menu aria-hidden />
            </button>
            <Wordmark href={home} />
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-1 pb-4 xl:group-data-[guide=expanded]/shell:pt-3">
            <nav aria-label={t("nav.main")}>{guide}</nav>
            <div className="mt-auto pt-4">
              <div className="border-t border-line pt-3">{footer}</div>
            </div>
          </div>
        </aside>

        <main className="flex flex-1 flex-col md:ps-20 xl:group-data-[guide=expanded]/shell:ps-60">
          <div className="mx-auto w-full max-w-[90rem] flex-1 px-4 py-5 sm:px-6 lg:px-7">{children}</div>
        </main>
      </div>
    </SearchContext>
  );
}

function PathWatcher({ onChange }: { onChange: (path: string) => void }) {
  const path = useAppPath();
  useEffect(() => onChange(path), [path, onChange]);
  return null;
}

function Wordmark({ href }: { href: string }) {
  return (
    <Link href={href} className="rounded-sm px-1 text-xl font-bold tracking-[-0.01em] text-pine">
      unitakip
    </Link>
  );
}

function TopBar({
  home,
  search,
  menuButton,
  actions,
  menuExpanded,
  onMenu,
  account,
}: {
  home: string;
  search: boolean;
  menuButton: React.RefObject<HTMLButtonElement | null>;
  actions?: React.ReactNode;
  menuExpanded: boolean;
  onMenu: () => void;
  account: React.ReactNode;
}) {
  const { t } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  // Phones: the search field opens over the bar.
  const [searching, setSearching] = useState(false);

  // The bar is the page's own colour; it only lifts off the page once something scrolls under it.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const iconButton =
    "relative grid size-10 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-sunken [&_svg]:size-5";

  return (
    <header
      className={`sticky top-0 z-30 flex h-14 items-center gap-2 bg-ground/90 px-2 backdrop-blur-md transition-shadow duration-200 sm:px-4 ${
        scrolled ? "shadow-[var(--shadow-bar)]" : ""
      }`}
    >
      {search && searching ? (
        <>
          <button type="button" onClick={() => setSearching(false)} aria-label={t("common.close")} className={iconButton}>
            <ArrowLeft aria-hidden className="rtl:rotate-180" />
          </button>
          <SearchField autoFocus onDone={() => setSearching(false)} />
        </>
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-2 md:w-56">
            <button
              ref={menuButton}
              type="button"
              onClick={onMenu}
              aria-expanded={menuExpanded}
              aria-label={t("nav.menu")}
              className={iconButton}
            >
              <Menu aria-hidden />
            </button>
            <Wordmark href={home} />
          </div>

          {search ? (
            <>
              <div className="hidden min-w-0 flex-1 justify-center md:flex">
                <SearchField />
              </div>
              <div className="ms-auto flex items-center gap-1.5 md:ms-0 md:w-56 md:justify-end">
                <button
                  type="button"
                  onClick={() => setSearching(true)}
                  aria-label={t("board.searchLabel")}
                  className={`${iconButton} md:hidden`}
                >
                  <Search aria-hidden />
                </button>
                {actions}
                {account}
              </div>
            </>
          ) : (
            <div className="ms-auto flex items-center gap-1">
              {actions}
              {account}
            </div>
          )}
        </>
      )}
    </header>
  );
}

/**
 * The search pill with its attached search button. Typing filters the board live; Enter (or the
 * button) opens the one matching student there, or goes to the board from any other page.
 */
function SearchField({ autoFocus, onDone }: { autoFocus?: boolean; onDone?: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { query, setQuery, onSubmit } = useShellSearch();
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = () => {
    // The board registers its handler while mounted; anywhere else, take the query to the board.
    if (onSubmit.current) onSubmit.current();
    else if (query.trim()) router.push("/board");
    else inputRef.current?.focus();
  };

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex h-10 w-full max-w-[40rem] min-w-0 rounded-full bg-surface shadow-[var(--shadow-card)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--pine)]"
    >
      <input
        ref={inputRef}
        type="search"
        autoFocus={autoFocus}
        placeholder={t("board.searchPlaceholder")}
        aria-label={t("board.searchLabel")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          if (query) setQuery("");
          else onDone?.();
        }}
        enterKeyHint="search"
        className="min-w-0 flex-1 rounded-s-full bg-transparent ps-4 pe-2 text-sm text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
          aria-label={t("board.clearSearch")}
          className="grid size-10 shrink-0 place-items-center rounded-full text-mute transition-colors hover:text-ink [&_svg]:size-4"
        >
          <X aria-hidden />
        </button>
      )}
      <button
        type="submit"
        aria-label={t("board.searchLabel")}
        className="grid w-14 shrink-0 place-items-center rounded-e-full border-s border-line bg-sunken text-ink transition-colors hover:bg-line-strong [&_svg]:size-5"
      >
        <Search aria-hidden />
      </button>
    </form>
  );
}
