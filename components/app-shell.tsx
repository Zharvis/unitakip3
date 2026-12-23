"use client";

import Link from "next/link";
import {
  Suspense,
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Menu,
  Search,
} from "lucide-react";
import { useShortcut } from "@ui-sdk/react/shortcuts";
import {
  ICON_BUTTON,
  SearchContext,
  SearchPalette,
  SearchPaletteButton,
  SearchPaletteContext,
  useSearchIndex,
  useSearchPalette,
  useShellSearch,
  type SearchIndexStatus,
} from "@/components/search-palette";
import { Button } from "@/components/ui/button";
import { NavSlotLayoutProvider } from "@/components/nav-slot-layout";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent } from "@/components/ui/drawer";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import type { SearchGroupItem, SearchIndex, SearchStudent } from "@/lib/search";
import {
  BREAKPOINT,
  matchesMedia,
  storedBoolean,
  useMediaQuery,
  useStoredBoolean,
} from "@/lib/device";
import {
  shellNav,
  type Grant,
  type GuideCounts,
  type ModuleManifest,
  type AdministrationCategory,
  type RosterArea,
  type ShellNavInput,
  type Shell,
} from "@/lib/module-manifest";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";
import { CountPill, Wordmark, resolveBadge } from "@/components/shell-nav-parts";
import { RailArea, RailLink } from "@/components/shell-rail";
import { searchEntries } from "@/components/shell-search-entries";
import { SearchRow, SidebarLink, SidebarTree } from "@/components/shell-sidebar";
import { TabBarFallback, TabBarTab } from "@/components/shell-tab-bar";

/** From here the desktop sidebar sits beside the content; md..xl uses the mini rail + drawer. */
const WIDE = BREAKPOINT.xl;
/** Remembers, per device, that someone folded the desktop sidebar down to the mini rail. */
const collapsedStore = storedBoolean("unitakip.guide-collapsed");

/** Where search lives: `useShellSearch` shares its text with a page, `useSearchPalette` opens it from anywhere. */
export { useShellSearch };
export { useNavSlotLayout } from "@/components/nav-slot-layout";
export { SearchPaletteButton, useSearchPalette } from "@/components/search-palette";

export type ShellSessionData = {
  counts: Record<string, GuideCounts>;
  isAdmin: boolean;
  /** The grants the User holds, which add Module sections to their shell (ADR 0008). */
  grants?: readonly Grant[];
  /** The ids of the Modules a Guest has Module access to: the only ones their shell shows (ADR 0021). */
  moduleAccess?: readonly string[];
  pendingUsers: number;
  unread: number;
  /** The signed-in User's active Facility name, displayed subtly in Navigation. */
  facilityName?: string | null;
  /** The Administration categories this User may open (`administrationCategories(isAdmin)`), offered as pages by the palette. */
  administration?: readonly AdministrationCategory[];
};

/** The Students, Groups and Clubs the search finds, loaded when the palette opens (`useSearchIndex`). */
export type { SearchGroupItem, SearchIndex, SearchStudent };

const NO_INDEX: SearchIndex = { students: [], groups: [] };
const NO_CATEGORIES: readonly AdministrationCategory[] = [];

const EMPTY_SESSION: ShellSessionData = {
  counts: {},
  isAdmin: false,
  pendingUsers: 0,
  unread: 0,
};

const ShellSessionContext = createContext<{
  data: ShellSessionData;
  setData: (next: ShellSessionData) => void;
}>({
  data: EMPTY_SESSION,
  setData: () => {},
});

/** Streams server-fetched counts, admin flag, Facility name, and unread count into the prerendered shell. */
export function ShellSessionSync({ counts, isAdmin, grants, moduleAccess, pendingUsers, unread, facilityName, administration }: ShellSessionData) {
  const { setData } = use(ShellSessionContext);
  useEffect(() => {
    setData({ counts, isAdmin, grants, moduleAccess, pendingUsers, unread, facilityName, administration });
  }, [counts, isAdmin, grants, moduleAccess, pendingUsers, unread, facilityName, administration, setData]);
  return null;
}

export type AppShellProps = {
  shell: Shell;
  /** Where the wordmark goes: the shell's landing page. */
  landing: string;
  /** When set, the shell has search (staff): the page that filters by the query (the Live board), where Enter with nothing highlighted goes from other pages. */
  searchHref?: string;
  modules: readonly ModuleManifest[];
  /** The Roster (staff only): an entry in the switcher, and the guide on its pages. */
  roster?: RosterArea;
  /** Streamed server bridge that calls <ShellSessionSync /> inside Suspense. */
  sessionBridge?: React.ReactNode;
  /** Left out where the shell has no inbox yet (Guests). */
  bell?: React.ReactNode;
  account: React.ReactNode;
  children: React.ReactNode;
};

/**
 * The platform shell, one fixed Navigation on every page (ADR 0016):
 * - Computer (`md+`): a sidebar (an icon rail below xl) with every area, Administration, the
 *   bell and the account menu at its bottom; no top bar.
 * - Phone (`< md`): a floating tab bar of five fixed icon-only tabs, the last one the account
 *   menu; on Home a header with the bell (and search for staff); and the floating action button
 *   with the page's actions (`usePageAction`), above the tab bar.
 * - For a Guest the same frame with only their Modules (`moduleAccess`) and the account menu: no
 *   Home, so no header on a phone, and a tab bar as short as their list of Modules.
 * - For staff (`searchHref`), the search palette: ⌘K/Ctrl+K opens it, as does `useSearchPalette()`.
 */
export function AppShell(props: AppShellProps) {
  const [sessionData, setSessionData] = useState<ShellSessionData>(EMPTY_SESSION);
  const [query, setQuery] = useState("");
  const onSubmit = useRef<(() => void) | null>(null);

  const registerSubmit = useCallback((fn: () => void) => {
    onSubmit.current = fn;
    return () => {
      if (onSubmit.current === fn) onSubmit.current = null;
    };
  }, []);

  const searchState = useMemo(
    () => ({ query, setQuery, registerSubmit, onSubmit }),
    [query, registerSubmit],
  );
  const sessionValue = useMemo(() => ({ data: sessionData, setData: setSessionData }), [sessionData]);

  const { searchHref } = props;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const available = searchHref !== undefined;
  // The palette's Students and Groups: fetched when it first opens, again when stale.
  const searchIndex = useSearchIndex(sessionData);
  const loadIndex = searchIndex.load;
  const warm = useCallback(() => {
    if (available) loadIndex();
  }, [available, loadIndex]);
  const onPaletteOpenChange = useCallback(
    (open: boolean) => {
      setPaletteOpen(open && available);
      if (open) warm();
    },
    [available, warm],
  );
  const palette = useMemo(
    () => ({ available, open: () => onPaletteOpenChange(true), warm }),
    [available, onPaletteOpenChange, warm],
  );
  useShortcut(available ? "mod+k" : null, () => onPaletteOpenChange(true));
  const onNavigate = useCallback(
    (path: string) => {
      // Leaving the search target drops the query; arriving at it (from a submit elsewhere) keeps it.
      if (!searchHref || path !== searchHref) setQuery("");
    },
    [searchHref],
  );

  return (
    <SearchContext value={searchState}>
      <ShellSessionContext value={sessionValue}>
        <Suspense fallback={null}>
          <PathWatcher onChange={onNavigate} />
        </Suspense>
        {/* A slot the server fills is rendered as an only child: among siblings, React 19's dev key check
            misses it while its code still loads, and warns that it has no key. */}
        <>{props.sessionBridge}</>
        <SearchPaletteContext value={palette}>
          <PageActionsProvider>
            <ShellLayout
              {...props}
              session={sessionData}
              searchIndex={searchIndex.index ?? NO_INDEX}
              searchIndexStatus={searchIndex.status}
              paletteOpen={paletteOpen}
              onPaletteOpenChange={onPaletteOpenChange}
            />
          </PageActionsProvider>
        </SearchPaletteContext>
      </ShellSessionContext>
    </SearchContext>
  );
}

function PathWatcher({ onChange }: { onChange: (path: string) => void }) {
  const path = useAppPath();
  useEffect(() => onChange(path), [path, onChange]);
  return null;
}

type ShellState = {
  session: ShellSessionData;
  searchIndex: SearchIndex;
  searchIndexStatus: SearchIndexStatus;
  paletteOpen: boolean;
  onPaletteOpenChange: (open: boolean) => void;
};

/** Static shell frame so `{children}` never suspends when pathname-reading chrome resolves. */
function ShellLayout(props: AppShellProps & ShellState) {
  const collapsed = useStoredBoolean(collapsedStore, false) ?? false;
  return (
    <div data-app-shell data-guide={collapsed ? "collapsed" : "expanded"} className="group/shell flex flex-1 flex-col">
      <Suspense fallback={<TabBarFallback account={props.account} />}>
        <ShellChrome {...props} collapsed={collapsed} />
      </Suspense>

      {/* Main Content — min-w-0 prevents long rows from widening the mobile viewport */}
      <main className="flex min-w-0 flex-1 flex-col md:ps-[4.75rem] xl:group-data-[guide=expanded]/shell:ps-60 print:ps-0">
        <div className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-7 print:max-w-none print:p-0">
          <Suspense fallback={null}>
            <AreaTabRow {...props} />
          </Suspense>
          {props.children}
          <Suspense fallback={null}>
            <FloatingActionButton />
          </Suspense>
        </div>
      </main>
    </div>
  );
}


/** The shell's navigation state for the page at `path`, shared by the chrome and the area's tab row. */
function useShellNav(
  { shell, modules, roster }: Pick<AppShellProps, "shell" | "modules" | "roster">,
  session: ShellSessionData,
  path: string,
) {
  return useMemo(
    () =>
      shellNav(modules, {
        shell,
        path,
        roster,
        isAdmin: session.isAdmin,
        grants: session.grants,
        moduleAccess: session.moduleAccess,
        counts: session.counts,
        unread: session.unread,
        pendingUsers: session.pendingUsers,
      } satisfies ShellNavInput),
    [modules, shell, path, roster, session.isAdmin, session.grants, session.moduleAccess, session.counts, session.unread, session.pendingUsers],
  );
}

/** A Student account's My week as a row of tabs at the top of the page, with the Uni plan beside it. Staff have none. */
function AreaTabRow(props: AppShellProps & { session: ShellSessionData }) {
  const { t } = useI18n();
  const path = useAppPath();
  const { areaTabs } = useShellNav(props, props.session, path);
  if (!areaTabs) return null;
  return (
    <nav aria-label={t("nav.pagesOf", { area: t(areaTabs.area) })} className="mb-4 flex flex-wrap gap-1.5 print:hidden">
      {areaTabs.items.map((item) => {
        const badge = resolveBadge(item.count, t);
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={item.current ? "page" : undefined}
            className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition-colors ${
              item.current ? "bg-ink-strong text-surface" : "bg-sunken text-ink hover:bg-sunken-hover"
            }`}
          >
            <span>{t(item.label)}</span>
            {badge && <CountPill n={badge.n} label={badge.label} />}
          </Link>
        );
      })}
    </nav>
  );
}

function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return scrolled;
}

function ShellChrome({
  shell,
  landing,
  searchHref,
  modules,
  roster,
  bell,
  account,
  session,
  searchIndex,
  searchIndexStatus,
  paletteOpen,
  onPaletteOpenChange,
  collapsed,
}: AppShellProps & ShellState & { collapsed: boolean }) {
  const { t } = useI18n();
  const { warm } = useSearchPalette();
  const path = useAppPath();
  const scrolled = useScrolled();
  const wide = useMediaQuery(WIDE);
  // The phone's header and tab bar only exist below md; the sidebar from md up.
  const mdUp = useMediaQuery(BREAKPOINT.md);
  // The sidebar is docked at its full width from xl, unless someone folded it to the rail.
  const docked = wide && !collapsed;

  // Scope overlay states to the pathname so any navigation dismisses them without an effect.
  const [drawerAtPath, setDrawerAtPath] = useState<string | null>(null);
  const drawerOpen = drawerAtPath === path && !wide;

  const { navigation, tabBar } = useShellNav({ shell, modules, roster }, session, path);

  const toggleSidebar = () => {
    if (matchesMedia(WIDE)) collapsedStore.write(!collapsed);
    else setDrawerAtPath((prev) => (prev === path ? null : path));
  };

  /** The bell and the account menu, each once in the whole page: at the bottom of the sidebar, or on a phone in Home's header and the tab bar. */
  const bellNode = bell !== undefined && (
    <span data-tour="bell" className="inline-flex">
      {bell}
    </span>
  );
  const accountNode = (
    <span data-tour="account" className="inline-flex">
      {account}
    </span>
  );
  const bellAndAccount = (
    <>
      {bellNode}
      {accountNode}
    </>
  );
  // Guests have no Home: their first area is a Module, and there is none until their access is known.
  const onHome = shell !== "guest" && navigation.areas[0].current;

  const tree = (
    <SidebarTree areas={navigation.areas} onNavigate={() => setDrawerAtPath(null)} />
  );

  const administration = navigation.bottom.administration;

  const entries = useMemo(
    () =>
      searchHref
        ? searchEntries({
            students: searchIndex.students,
            groups: searchIndex.groups,
            pages: navigation,
            extraPages: modules.flatMap((m) => m.searchPages ?? []),
            administration: session.administration ?? NO_CATEGORIES,
            t,
          })
        : [],
    [searchHref, searchIndex, session.administration, navigation, modules, t],
  );
  const searchRow = searchHref ? <SearchRow onOpen={() => onPaletteOpenChange(true)} onWarm={warm} /> : null;

  /** The sidebar's whole content, docked or in the drawer: the tree, then the bottom items and the legal links. */
  const sidebarBody = (withAccount: boolean) => (
    <ScrollArea className="flex-1" contentClassName="flex min-h-full flex-col px-3 pt-2 pb-3">
      {searchRow && <div className="pb-2">{searchRow}</div>}
      {tree}
      <div className="mt-auto flex flex-col gap-1 pt-4">
        {administration && <SidebarLink item={administration} onNavigate={() => setDrawerAtPath(null)} />}
        {withAccount && (
          // The account as a full-width row, the bell beside it, together on one card.
          <div className="flex items-center gap-1 rounded-[0.875rem] bg-sunken/70 p-1">
            <NavSlotLayoutProvider value="row">
              <div className="min-w-0 flex-1 [&>[data-tour]]:flex [&>[data-tour]]:w-full">{accountNode}</div>
            </NavSlotLayoutProvider>
            {bellNode}
          </div>
        )}
      </div>
    </ScrollArea>
  );

  return (
    <>
      {/* The phone's Home header (< md): the bell, and search for staff. Other pages have no header,
          but the bell stays mounted (it keeps the app badge in step), out of sight. */}
      {!mdUp &&
        (onHome ? (
          <header
            className={`sticky top-0 z-30 flex h-14 items-center gap-2 bg-chrome/92 px-3 backdrop-blur-md transition-shadow duration-200 sm:px-4 ${
              scrolled ? "shadow-[var(--shadow-bar)]" : ""
            }`}
          >
            <Wordmark href={landing} />
            <div className="ms-auto flex shrink-0 items-center gap-1">
              {searchHref && <SearchPaletteButton />}
              {bellNode}
            </div>
          </header>
        ) : (
          <div hidden>{bellNode}</div>
        ))}

      {/* The icon rail (md..xl, or folded at xl): areas as icons, their pages in a flyout */}
      <nav
        aria-label={t("nav.main")}
        data-tour="nav-rail"
        className="fixed start-0 top-0 bottom-0 z-20 hidden w-[4.75rem] flex-col bg-chrome md:flex xl:group-data-[guide=expanded]/shell:hidden"
      >
        <div className="flex h-14 shrink-0 items-center justify-center gap-1">
          {!docked && (
            <Button
              onClick={toggleSidebar}
              aria-expanded={wide ? !collapsed : drawerOpen}
              aria-label={t("nav.menu")}
              className={ICON_BUTTON}
            >
              <Menu aria-hidden />
            </Button>
          )}
        </div>
        <ScrollArea className="flex-1" contentClassName="flex min-h-full flex-col items-center gap-1 px-1.5 pt-1 pb-3">
          {searchHref && (
            <Tip label={t("nav.searchLabel")}>
              <Button
                onClick={() => onPaletteOpenChange(true)}
                onPointerEnter={warm}
                onFocus={warm}
                aria-label={t("nav.searchLabel")}
                data-tour="search-rail"
                className={ICON_BUTTON}
              >
                <Search aria-hidden />
              </Button>
            </Tip>
          )}
          {navigation.areas.map((area) => (
            <RailArea key={area.id} area={area} />
          ))}
          <div className="mt-auto flex flex-col items-center gap-1 pt-4">
            {administration && <RailLink item={administration} />}
            {mdUp && !docked && !drawerOpen && <div className="flex flex-col items-center gap-1.5 py-1">{bellAndAccount}</div>}
          </div>
        </ScrollArea>
      </nav>

      {/* The docked sidebar beside the content (xl+, unless folded): the whole Navigation, always the same */}
      <aside
        aria-label={t("nav.main")}
        data-tour="nav-sidebar"
        className="fixed start-0 top-0 bottom-0 z-20 hidden w-60 flex-col bg-chrome xl:group-data-[guide=expanded]/shell:flex"
      >
        <div className="flex h-14 shrink-0 items-center gap-2 px-3">
          <Wordmark href={landing} />
          {docked && (
            <Button
              onClick={toggleSidebar}
              aria-expanded
              aria-label={t("nav.menu")}
              className={`${ICON_BUTTON} ms-auto`}
            >
              <Menu aria-hidden />
            </Button>
          )}
        </div>
        {session.facilityName && (
          <p className="truncate px-4 pb-1 text-xs font-medium text-mute">{session.facilityName}</p>
        )}
        {sidebarBody(mdUp && docked)}
      </aside>

      {/* The same sidebar as a drawer over the page (md..xl) */}
      <Drawer side="start" open={drawerOpen} onOpenChange={(open) => setDrawerAtPath(open ? path : null)}>
        <DrawerBackdrop />
        <DrawerContent aria-label={t("nav.main")} className="max-w-60 !rounded-none">
          <div className="flex h-14 shrink-0 items-center gap-2 px-3">
            <DrawerClose aria-label={t("common.close")} className={ICON_BUTTON}>
              <Menu aria-hidden />
            </DrawerClose>
            <Wordmark href={landing} />
          </div>
          {session.facilityName && (
            <p className="truncate px-4 pb-1 text-xs font-medium text-mute">{session.facilityName}</p>
          )}
          {sidebarBody(drawerOpen)}
        </DrawerContent>
      </Drawer>

      {/* The phone's floating tab bar (< md): fixed icon-only tabs, the last one the account menu. Five
          share the full width (28rem at most); a Guest's fewer keep the same size in a shorter bar. */}
      {!mdUp && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <nav
            aria-label={t("nav.main")}
            data-tour="nav-phone"
            style={{ maxWidth: `${tabBar.length * 5.6}rem` }}
            className="pointer-events-auto mx-auto grid h-14 auto-cols-fr grid-flow-col items-center gap-1 rounded-full bg-surface/95 p-1.5 shadow-[var(--shadow-lift)] backdrop-blur-md"
          >
            {tabBar.map((item) => (
              <TabBarTab key={item.key} item={item} account={accountNode} />
            ))}
          </nav>
        </div>
      )}
      {paletteOpen && searchHref && (
        <SearchPalette
          entries={entries}
          indexStatus={searchIndexStatus}
          targetHref={searchHref}
          onClose={() => onPaletteOpenChange(false)}
        />
      )}
    </>
  );
}
