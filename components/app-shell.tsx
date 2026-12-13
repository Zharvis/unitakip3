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
  ChevronRight,
  CircleUser,
  History,
  House,
  Inbox,
  Menu,
  Search,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts";
import { ICON_BUTTON, SearchContext, SearchPalette, SearchPaletteButton, SearchPaletteContext, useShellSearch } from "@/components/search-palette";
import { Button } from "@/components/ui/button";
import { NavSlotLayoutProvider } from "@/components/nav-slot-layout";
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent } from "@/components/ui/drawer";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { studentHref } from "@/lib/routes";
import type { SearchEntry } from "@/lib/search";
import type { I18n, MessageKey } from "@/lib/i18n/core";
import {
  BREAKPOINT,
  matchesMedia,
  storedBoolean,
  storedStrings,
  useMediaQuery,
  useStoredBoolean,
  useStoredStrings,
} from "@/lib/device";
import {
  shellNav,
  type CoreNavIcon,
  type Grant,
  type GuideCounts,
  type ManifestIcon,
  type ModuleManifest,
  administrationCategoryHref,
  type AdministrationCategory,
  type FixedNavigation,
  type NavArea,
  type RosterArea,
  type ShellNavInput,
  type Shell,
  type ShellNavBadge,
  type SearchPage,
  type ShellNavItem,
  type TabBarItem,
} from "@/lib/module-manifest";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";

/** From here the desktop sidebar sits beside the content; md..xl uses the mini rail + drawer. */
const WIDE = BREAKPOINT.xl;
/** Remembers, per device, that someone folded the desktop sidebar down to the mini rail. */
const collapsedStore = storedBoolean("unitakip.guide-collapsed");
/** Remembers, per device, which areas of the sidebar the User left open (the current area is always open). */
const expandedStore = storedStrings("unitakip.nav-expanded");

/** Where search lives: `useShellSearch` shares its text with a page, `useSearchPalette` opens it from anywhere. */
export { useShellSearch };
export { useNavSlotLayout } from "@/components/nav-slot-layout";
export { SearchPaletteButton, useSearchPalette } from "@/components/search-palette";

export type ShellSessionData = {
  counts: Record<string, GuideCounts>;
  isAdmin: boolean;
  /** The grants the User holds, which add Module sections to their shell (ADR 0008). */
  grants?: readonly Grant[];
  pendingUsers: number;
  unread: number;
  /** The active Students the search finds, by name. */
  students?: readonly SearchStudent[];
  /** The Groups and Clubs the search finds. */
  groups?: readonly SearchGroupItem[];
  /** The Administration categories this User may open (`administrationCategories(isAdmin)`), offered as pages by the palette. */
  administration?: readonly AdministrationCategory[];
};

/** A Student the search can find. */
export type SearchStudent = { id: number; publicId: string; name: string };

/** A Group or Club the search can find. */
export type SearchGroupItem = { publicId: string; name: string; kind: "group" | "club" };

const NO_STUDENTS: readonly SearchStudent[] = [];
const NO_GROUPS: readonly SearchGroupItem[] = [];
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

/** Streams server-fetched counts, admin flag, and unread count into the prerendered shell. */
export function ShellSessionSync({ counts, isAdmin, grants, pendingUsers, unread, students, groups, administration }: ShellSessionData) {
  const { setData } = use(ShellSessionContext);
  useEffect(() => {
    setData({ counts, isAdmin, grants, pendingUsers, unread, students, groups, administration });
  }, [counts, isAdmin, grants, pendingUsers, unread, students, groups, administration, setData]);
  return null;
}

const CORE_ICONS: Record<CoreNavIcon, ManifestIcon> = {
  home: <House />,
  inbox: <Inbox />,
  history: <History />,
  settings: <Settings />,
  admin: <ShieldCheck />,
  account: <CircleUser />,
};

function navItemIcon(item: ShellNavItem): ManifestIcon {
  return item.coreIcon ? CORE_ICONS[item.coreIcon] : item.icon;
}

function resolveBadge(badge: ShellNavBadge | null, t: I18n["t"]): { n: number; label: string } | null {
  if (!badge) return null;
  if ("label" in badge) return badge;
  return { n: badge.n, label: t(badge.labelKey, { count: badge.n }) };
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
  bell: React.ReactNode;
  account: React.ReactNode;
  /** Quiet legal links shown at the foot of the sidebar and mobile switcher sheet. */
  footer: React.ReactNode;
  children: React.ReactNode;
};

/**
 * The platform shell, one fixed Navigation on every page (ADR 0016):
 * - Computer (`md+`): a sidebar (an icon rail below xl) with every area, Administration, the
 *   bell and the account menu at its bottom; no top bar.
 * - Phone (`< md`): a floating tab bar of five fixed icon-only tabs, the last one the account
 *   menu; on Home a header with the bell (and search for staff); and a row of the area's pages
 *   above its pages.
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
  const palette = useMemo(
    () => ({ available, open: () => setPaletteOpen(available) }),
    [available],
  );
  useShortcut(available ? "mod+k" : null, () => setPaletteOpen(true));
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
        {props.sessionBridge}
        <SearchPaletteContext value={palette}>
          <ShellLayout
            {...props}
            session={sessionData}
            paletteOpen={paletteOpen}
            onPaletteOpenChange={setPaletteOpen}
          />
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
          {/* The legal links: in the sidebar from md up, at the foot of the page on a phone. */}
          <div className="mt-8 md:hidden print:hidden">{props.footer}</div>
        </div>
      </main>
    </div>
  );
}

/** The tab bar before the path is known: only the account menu. */
function TabBarFallback({ account }: { account: React.ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-end px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
      <div className="pointer-events-auto grid h-14 w-14 place-items-center rounded-full bg-surface/95 shadow-[var(--shadow-lift)]">{account}</div>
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
        counts: session.counts,
        unread: session.unread,
        pendingUsers: session.pendingUsers,
      } satisfies ShellNavInput),
    [modules, shell, path, roster, session.isAdmin, session.grants, session.counts, session.unread, session.pendingUsers],
  );
}

/**
 * The pages of the current area as a row of tabs at the top of the page: on phones for staff
 * (a computer has the sidebar), on every screen for a Student account's My week, which holds the Uni plan.
 */
function AreaTabRow(props: AppShellProps & { session: ShellSessionData }) {
  const { t } = useI18n();
  const path = useAppPath();
  const mdUp = useMediaQuery(BREAKPOINT.md);
  const { areaTabs } = useShellNav(props, props.session, path);
  if (!areaTabs || (mdUp && !areaTabs.everywhere)) return null;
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

/** Wraps an icon without cloneElement (manifest icons can be lazy client references). */
function NavIcon({
  icon,
  current,
  size = "md",
  className = "",
}: {
  icon: ManifestIcon;
  current?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeCls =
    size === "lg" ? "[&_svg]:size-6" : size === "sm" ? "[&_svg]:size-4" : "[&_svg]:size-5";
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center ${sizeCls} ${
        current ? "text-ink-strong [&_svg]:stroke-[2.35]" : "[&_svg]:stroke-[1.9]"
      } ${className}`}
    >
      {icon}
    </span>
  );
}

function Wordmark({ href }: { href: string }) {
  return (
    <Link href={href} className="rounded-sm px-1 text-xl font-bold tracking-[-0.01em] text-pine">
      uniyurt
    </Link>
  );
}

function CountPill({ n, label }: { n: number; label: string }) {
  return (
    <Tip label={label} describe>
      <span
        className="inline-flex min-w-5 items-center justify-center rounded-full bg-warn-soft px-1.5 py-px text-[0.6875rem] leading-4 font-bold text-warn"
      >
        {n}
        <span className="sr-only"> · {label}</span>
      </span>
    </Tip>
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
  footer,
  session,
  paletteOpen,
  onPaletteOpenChange,
  collapsed,
}: AppShellProps & ShellState & { collapsed: boolean }) {
  const { t } = useI18n();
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

  const expanded = useStoredStrings(expandedStore);
  const setExpanded = useCallback(
    (id: string, open: boolean) => {
      const without = expanded.filter((e) => e !== id);
      expandedStore.write(open ? [...without, id] : without);
    },
    [expanded],
  );

  const toggleSidebar = () => {
    if (matchesMedia(WIDE)) collapsedStore.write(!collapsed);
    else setDrawerAtPath((prev) => (prev === path ? null : path));
  };

  /** The bell and the account menu, each once in the whole page: at the bottom of the sidebar, or on a phone in Home's header and the tab bar. */
  const bellNode = (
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
  const onHome = navigation.areas[0].current;

  const tree = (
    <SidebarTree
      areas={navigation.areas}
      expanded={expanded}
      onExpandedChange={setExpanded}
      onNavigate={() => setDrawerAtPath(null)}
    />
  );

  const administration = navigation.bottom.administration;

  const entries = useMemo(
    () =>
      searchHref
        ? searchEntries({
            students: session.students ?? NO_STUDENTS,
            groups: session.groups ?? NO_GROUPS,
            pages: navigation,
            extraPages: modules.flatMap((m) => m.searchPages ?? []),
            administration: session.administration ?? NO_CATEGORIES,
            t,
          })
        : [],
    [searchHref, session.students, session.groups, session.administration, navigation, modules, t],
  );
  const searchRow = searchHref ? <SearchRow onOpen={() => onPaletteOpenChange(true)} /> : null;

  /** The sidebar's whole content, docked or in the drawer: the tree, then the bottom items and the legal links. */
  const sidebarBody = (withAccount: boolean) => (
    <ScrollArea className="flex-1" contentClassName="flex min-h-full flex-col px-3 pt-2 pb-3">
      {searchRow && <div className="pb-2">{searchRow}</div>}
      {tree}
      <div className="mt-auto flex flex-col gap-1 pt-4">
        {administration && <SidebarLink item={administration} onNavigate={() => setDrawerAtPath(null)} />}
        {withAccount && (
          <NavSlotLayoutProvider value="row">
            <div className="flex flex-col gap-1 [&>[data-tour]]:flex [&>[data-tour]]:w-full">{bellAndAccount}</div>
          </NavSlotLayoutProvider>
        )}
        <div className="border-t border-line pt-3">{footer}</div>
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
          {sidebarBody(true)}
        </DrawerContent>
      </Drawer>

      {/* The phone's floating tab bar (< md): five fixed icon-only tabs, the last one the account menu */}
      {!mdUp && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <nav
            aria-label={t("nav.main")}
            data-tour="nav-phone"
            className="pointer-events-auto mx-auto grid h-14 max-w-md grid-cols-5 items-center gap-1 rounded-full bg-surface/95 p-1.5 shadow-[var(--shadow-lift)] backdrop-blur-md"
          >
            {tabBar.map((item) => (
              <TabBarTab key={item.key} item={item} account={accountNode} />
            ))}
          </nav>
        </div>
      )}
      {paletteOpen && searchHref && (
        <SearchPalette entries={entries} targetHref={searchHref} onClose={() => onPaletteOpenChange(false)} />
      )}
    </>
  );
}

/** One tab of the phone's bar: an icon with an accessible name, a dot when something waits; the account's is the avatar. */
function TabBarTab({ item, account }: { item: TabBarItem; account: React.ReactNode }) {
  const { t } = useI18n();
  if (item.href === null) return <div className="flex h-11 items-center justify-center">{account}</div>;
  return (
    <Link
      href={item.href}
      aria-label={t(item.label)}
      aria-current={item.current ? "page" : undefined}
      className={`relative grid h-11 place-items-center rounded-full transition-colors ${
        item.current ? "bg-sunken text-ink-strong" : "text-mute"
      }`}
    >
      <NavIcon icon={item.coreIcon ? CORE_ICONS[item.coreIcon] : item.icon} current={item.current} size="lg" />
      {item.dot && <span data-dot aria-hidden className="absolute end-[calc(50%-1.1rem)] top-2 size-2 rounded-full bg-warn ring-2 ring-surface" />}
    </Link>
  );
}

/** The search row at the top of the sidebar: looks like a field, opens the palette. */
function SearchRow({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const hint = useShortcutHint("mod+k");
  return (
    <Button
      onClick={onOpen}
      aria-keyshortcuts={hint.ariaKeyshortcuts}
      data-tour="search-row"
      className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-[0.625rem] bg-sunken px-3 text-sm text-mute transition-colors hover:bg-sunken-hover"
    >
      <Search aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-start">{t("nav.searchLabel")}</span>
      <kbd aria-hidden className="shrink-0 font-sans text-xs text-faint">
        {hint.text}
      </kbd>
    </Button>
  );
}

/**
 * Everything the palette finds: the Students, Groups and Clubs, and the pages of the Navigation
 * (every area and its pages, Administration) that the shell shows this User, so a page they can't
 * open is never offered. Settings' categories and History are pages too.
 */
function searchEntries({
  students,
  groups,
  pages,
  extraPages,
  administration,
  t,
}: {
  students: readonly SearchStudent[];
  groups: readonly SearchGroupItem[];
  pages: FixedNavigation;
  extraPages: readonly SearchPage[];
  administration: readonly AdministrationCategory[];
  t: I18n["t"];
}): SearchEntry[] {
  const pageEntries = new Map<string, SearchEntry>();
  const addPage = (href: string, label: MessageKey) => {
    if (!pageEntries.has(href)) pageEntries.set(href, { kind: "page", key: href, name: t(label), href });
  };
  for (const area of pages.areas) {
    addPage(area.href, area.label);
    for (const page of area.pages) addPage(page.href, page.label);
  }
  if (pages.bottom.administration) addPage(pages.bottom.administration.href, pages.bottom.administration.label);
  addPage("/settings", "settings.title");
  for (const { id, label } of administration) addPage(administrationCategoryHref(id), label);
  // The Modules' own: a page that exists already is found by this name too.
  for (const { href, label } of extraPages) {
    const existing = pageEntries.get(href);
    if (existing) pageEntries.set(href, { ...existing, keywords: [...(existing.keywords ?? []), t(label)] });
    else addPage(href, label);
  }
  return [
    ...students.map((s) => ({ kind: "student" as const, key: s.publicId, name: s.name, href: studentHref(s.publicId) })),
    ...groups.map((g) => ({ kind: g.kind, key: g.publicId, name: g.name, href: `/${g.kind}s/${g.publicId}` })),
    ...pageEntries.values(),
  ];
}

const rowBase = "flex h-10 min-w-0 items-center gap-3 rounded-[0.625rem] px-3 text-sm transition-colors";
const rowState = (current: boolean) =>
  current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-ink hover:bg-sunken";

/** A plain link of the sidebar: Administration, or a flat area. */
function SidebarLink({ item, onNavigate }: { item: ShellNavItem; onNavigate?: () => void }) {
  const { t } = useI18n();
  const badge = resolveBadge(item.count, t);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={item.current ? "page" : undefined}
      className={`${rowBase} ${rowState(item.current)}`}
    >
      <NavIcon icon={navItemIcon(item)} current={item.current} className={item.current ? "" : "text-mute"} />
      <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>{" "}
      {badge && <CountPill n={badge.n} label={badge.label} />}
    </Link>
  );
}

/**
 * The sidebar's areas. An area is a link to its main page (its first page), which it stands for:
 * that page isn't listed again under it. An area with more pages has a button that shows or hides
 * them; the current area is always open. Areas with one page (Home, a Student account's pages) are
 * plain links.
 */
function SidebarTree({
  areas,
  expanded,
  onExpandedChange,
  onNavigate,
}: {
  areas: readonly NavArea[];
  expanded: readonly string[];
  onExpandedChange: (id: string, open: boolean) => void;
  onNavigate: () => void;
}) {
  const { t } = useI18n();
  return (
    <ul className="flex flex-col gap-0.5">
      {areas.map((area) => {
        const [main, ...more] = area.pages;
        if (!main || more.length === 0) {
          return (
            <li key={area.id}>
              <SidebarLink item={area} onNavigate={onNavigate} />
            </li>
          );
        }
        const open = area.current || expanded.includes(area.id);
        const name = t(area.label);
        // Collapsed, the area carries its pages' badges; open, only its main page's own.
        const badge = resolveBadge(open ? main.count : area.count, t);
        return (
          <li key={area.id}>
            <Collapsible open={open} onOpenChange={(next) => onExpandedChange(area.id, next)} disabled={area.current}>
              <div className={`flex items-center rounded-[0.625rem] transition-colors ${rowState(main.current)}`}>
                <Link
                  href={area.href}
                  onClick={() => {
                    // Open it at once rather than when the page arrives and makes it current.
                    onExpandedChange(area.id, true);
                    onNavigate();
                  }}
                  aria-current={main.current ? "page" : undefined}
                  className="flex h-10 min-w-0 flex-1 items-center gap-3 ps-3 text-sm"
                >
                  <NavIcon icon={navItemIcon(area)} current={area.current} className={area.current ? "" : "text-mute"} />
                  <span className={`min-w-0 flex-1 truncate ${area.current ? "font-bold text-ink-strong" : ""}`}>{name}</span>{" "}
                  {badge && <CountPill n={badge.n} label={badge.label} />}
                </Link>
                <CollapsibleTrigger
                  aria-label={t(open ? "nav.collapseArea" : "nav.expandArea", { area: name })}
                  className="grid size-10 shrink-0 place-items-center rounded-[0.625rem] text-mute [&_svg]:size-4 [&_svg]:transition-transform data-open:[&_svg]:rotate-90 data-disabled:cursor-default data-disabled:opacity-40"
                >
                  <ChevronRight aria-hidden className="rtl:rotate-180 rtl:data-open:-rotate-90" />
                </CollapsibleTrigger>
              </div>
              <CollapsiblePanel>
                <ul className="ms-5 mt-0.5 flex flex-col gap-0.5 border-s border-line ps-2">
                  {more.map((page) => (
                    <li key={page.key}>
                      <SidebarLink item={page} onNavigate={onNavigate} />
                    </li>
                  ))}
                </ul>
              </CollapsiblePanel>
            </Collapsible>
          </li>
        );
      })}
    </ul>
  );
}

const railItem =
  "flex w-full flex-col items-center gap-0.5 rounded-[0.625rem] px-0.5 py-2 text-[0.6875rem] leading-tight transition-colors";
const railState = (current: boolean) =>
  current ? "font-bold text-ink-strong" : "font-semibold text-mute hover:bg-sunken hover:text-ink";

function RailBody({ item, label }: { item: ShellNavItem; label: string }) {
  const { t } = useI18n();
  const badge = resolveBadge(item.count, t);
  return (
    <>
      <span className={`relative inline-flex h-8 w-11 items-center justify-center rounded-full ${item.current ? "bg-sunken" : ""}`}>
        <NavIcon icon={navItemIcon(item)} current={item.current} />
        {badge && (
          <span className="absolute -top-0.5 end-0.5 rounded-full bg-warn-soft px-1 text-[0.625rem] leading-3.5 font-bold text-warn ring-2 ring-chrome">
            {badge.n}
            <span className="sr-only"> · {badge.label}</span>
          </span>
        )}
      </span>
      {/* A few short lines rather than a cut-off label: the rail has the height, not the width. */}
      <span className="line-clamp-3 max-w-full text-center break-words">{label}</span>
    </>
  );
}

/** A flat entry of the rail: Home, Administration, a Student account's page. */
function RailLink({ item }: { item: ShellNavItem }) {
  const { t } = useI18n();
  const label = t(item.label);
  return (
    <Tip label={label} truncated>
      <Link
        href={item.href}
        aria-current={item.current ? "page" : undefined}
        className={`${railItem} ${railState(item.current)}`}
      >
        <RailBody item={item} label={label} />
      </Link>
    </Tip>
  );
}

/** An area in the rail: its icon, with a flyout of its pages on hover and on keyboard focus. */
function RailArea({ area }: { area: NavArea }) {
  const { t } = useI18n();
  const more = area.pages.slice(1);
  if (more.length === 0) return <RailLink item={area} />;
  return (
    <HoverCard delay={100} closeDelay={150}>
      <HoverCardTrigger
        href={area.href}
        render={<Link href={area.href} />}
        className={`${railItem} ${railState(area.current)}`}
      >
        <RailBody item={area} label={t(area.label)} />
      </HoverCardTrigger>
      <HoverCardContent aria-label={t("nav.pagesOf", { area: t(area.label) })} className="w-56">
        <ul className="flex flex-col gap-0.5">
          {more.map((page) => (
            <li key={page.key}>
              <SidebarLink item={page} />
            </li>
          ))}
        </ul>
      </HoverCardContent>
    </HoverCard>
  );
}
