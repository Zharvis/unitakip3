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
} from "react";
import {
  ArrowLeft,
  Grip,
  History,
  House,
  Inbox,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  Autocomplete,
  AutocompleteClear,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { studentHref } from "@/lib/routes";
import { completionHint, foldForSearch, rankSuggestions } from "@/lib/search";
import type { I18n } from "@/lib/i18n/core";
import { BREAKPOINT, matchesMedia, storedBoolean, useMediaQuery, useStoredBoolean } from "@/lib/device";
import {
  shellNav,
  type CoreNavIcon,
  type Grant,
  type GuideCounts,
  type ManifestIcon,
  type ModuleManifest,
  type RosterArea,
  type SettingsCategory,
  type Shell,
  type ShellNavBadge,
  type ShellNavItem,
} from "@/lib/module-manifest";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";

/** From here the desktop sidebar sits beside the content; md..xl uses the mini rail + drawer. */
const WIDE = BREAKPOINT.xl;
/** Remembers, per device, that someone folded the desktop sidebar down to the mini rail. */
const collapsedStore = storedBoolean("unitakip.guide-collapsed");

type SearchState = {
  query: string;
  setQuery: (q: string) => void;
  /** The board registers what Enter does while it is showing (open the one matching student). Returns the unregister. */
  registerSubmit: (fn: () => void) => () => void;
  onSubmit: React.RefObject<(() => void) | null>;
};

export const SearchContext = createContext<SearchState | null>(null);

/**
 * The top-bar search, shared with whatever page uses it. The target page filters live as it changes;
 * elsewhere, submitting navigates to `searchHref` with the query kept.
 */
export function useShellSearch() {
  const ctx = use(SearchContext);
  if (!ctx) throw new Error("useShellSearch() needs an <AppShell searchHref> above it.");
  return ctx;
}

export type ShellSessionData = {
  counts: Record<string, GuideCounts>;
  isAdmin: boolean;
  /** The grants the User holds, which add Module sections to their shell (ADR 0008). */
  grants?: readonly Grant[];
  pendingUsers: number;
  unread: number;
  /** The active Students the top-bar search suggests, by name. */
  students?: readonly SearchStudent[];
};

/** A Student the top-bar search can suggest. */
export type SearchStudent = { id: number; publicId: string; name: string };

const NO_STUDENTS: readonly SearchStudent[] = [];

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
export function ShellSessionSync({ counts, isAdmin, grants, pendingUsers, unread, students }: ShellSessionData) {
  const { setData } = use(ShellSessionContext);
  useEffect(() => {
    setData({ counts, isAdmin, grants, pendingUsers, unread, students });
  }, [counts, isAdmin, grants, pendingUsers, unread, students, setData]);
  return null;
}

const CORE_ICONS: Record<CoreNavIcon, ManifestIcon> = {
  home: <House />,
  inbox: <Inbox />,
  history: <History />,
  settings: <Settings />,
  admin: <ShieldCheck />,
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
  /** When set, shows the top-bar search and navigates here on submit from other pages. */
  searchHref?: string;
  modules: readonly ModuleManifest[];
  /** The Roster (staff only): an entry in the switcher, and the guide on its pages. */
  roster?: RosterArea;
  /** Settings' categories, which the guide lists on Settings pages (staff only). */
  settings?: readonly SettingsCategory[];
  /** Streamed server bridge that calls <ShellSessionSync /> inside Suspense. */
  sessionBridge?: React.ReactNode;
  bell: React.ReactNode;
  account: React.ReactNode;
  /** Quiet legal links shown at the foot of the sidebar and mobile switcher sheet. */
  footer: React.ReactNode;
  children: React.ReactNode;
};

/**
 * The platform shell:
 * - Desktop (`md+`): a calm top bar with wordmark, contextual search, bell, top-right 9-dot
 *   (`Grip`) app switcher popover (3-column grid of Module and Core app tiles), and account avatar;
 *   plus a focused sidebar/mini-rail for the active Module (no Home tab, no hairline clutter).
 * - Mobile (`< md`): a fixed floating capsule bottom dock showing the active Module's tabs and
 *   the rightmost circular 9-dot (`Grip`) app switcher button opening the minimal bottom sheet.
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
        <ShellLayout {...props} session={sessionData} />
      </ShellSessionContext>
    </SearchContext>
  );
}

function PathWatcher({ onChange }: { onChange: (path: string) => void }) {
  const path = useAppPath();
  useEffect(() => onChange(path), [path, onChange]);
  return null;
}

/** Static shell frame so `{children}` never suspends when pathname-reading chrome resolves. */
function ShellLayout(props: AppShellProps & { session: ShellSessionData }) {
  const collapsed = useStoredBoolean(collapsedStore, false) ?? false;
  return (
    <div data-app-shell data-guide={collapsed ? "collapsed" : "expanded"} className="group/shell flex flex-1 flex-col">
      <Suspense fallback={<TopBarFallback landing={props.landing} bell={props.bell} account={props.account} />}>
        <ShellChrome {...props} collapsed={collapsed} />
      </Suspense>

      {/* Main Content — min-w-0 prevents long rows from widening the mobile viewport */}
      <main className="flex min-w-0 flex-1 flex-col md:ps-[4.75rem] xl:group-data-[guide=expanded]/shell:ps-60 print:ps-0">
        <div className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-7 print:max-w-none print:p-0">
          {props.children}
        </div>
      </main>
    </div>
  );
}

function TopBarFallback({
  landing,
  bell,
  account,
}: {
  landing: string;
  bell: React.ReactNode;
  account: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 bg-chrome/92 px-3 backdrop-blur-md sm:px-4">
      <Wordmark href={landing} />
      <div className="flex items-center gap-1.5">
        {bell}
        {account}
      </div>
    </header>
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
  settings,
  bell,
  account,
  footer,
  session,
  collapsed,
}: AppShellProps & { session: ShellSessionData; collapsed: boolean }) {
  const { t } = useI18n();
  const path = useAppPath();
  const scrolled = useScrolled();
  const wide = useMediaQuery(WIDE);
  // The mobile sheet only exists below md; widening the window closes it.
  const mdUp = useMediaQuery(BREAKPOINT.md);

  // Scope overlay states to the pathname so any navigation dismisses them without an effect.
  const [drawerAtPath, setDrawerAtPath] = useState<string | null>(null);
  const [switcherAtPath, setSwitcherAtPath] = useState<string | null>(null);
  const [mobileSheetAtPath, setMobileSheetAtPath] = useState<string | null>(null);
  const [searchAtPath, setSearchAtPath] = useState<string | null>(null);

  const drawerOpen = drawerAtPath === path && !wide;
  const switcherOpen = switcherAtPath === path;
  const mobileSheetOpen = mobileSheetAtPath === path && !mdUp;
  const searchOpen = searchAtPath === path;

  const {
    visibleModules,
    activeModule: activeMod,
    coreItems,
    rosterActive,
    settingsActive,
    sidebarItems,
    mobileTabs,
    overflowTabs,
    otherAttention,
  } = useMemo(
    () =>
      shellNav(modules, {
        shell,
        path,
        roster,
        settings,
        isAdmin: session.isAdmin,
        grants: session.grants,
        counts: session.counts,
        unread: session.unread,
        pendingUsers: session.pendingUsers,
      }),
    [modules, shell, path, roster, settings, session.isAdmin, session.grants, session.counts, session.unread, session.pendingUsers],
  );

  // The area the guide is showing, named above its rows: a Module, the Roster or Settings.
  const area = activeMod
    ? { name: activeMod.name, icon: activeMod.icon }
    : rosterActive && roster
      ? { name: roster.name, icon: roster.icon }
      : settingsActive
        ? { name: "nav.settings" as const, icon: CORE_ICONS.settings }
        : null;

  const closeSwitcher = useCallback(() => setSwitcherAtPath(null), []);
  const closeMobileSheet = useCallback(() => setMobileSheetAtPath(null), []);
  const closeOverlays = useCallback(() => {
    closeSwitcher();
    closeMobileSheet();
  }, [closeSwitcher, closeMobileSheet]);

  const iconBtn =
    "relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-ink transition-colors hover:bg-sunken [&_svg]:size-5";

  const onSearchTarget = Boolean(searchHref && path === searchHref);

  // A Student account's switcher has no apps: its flat drawer lists every page (ADR 0012), and
  // the mobile sheet only holds what the dock has no room for.
  const hasApps = visibleModules.length + coreItems.length > 0;

  /** Minimal Google Workspace-style 3-column app grid (Modules, then Core apps) shared by desktop popover and mobile sheet. */
  const appGridContent = (
    <div className="flex flex-col gap-3">
      {hasApps && (
        <div className="grid grid-cols-3 gap-1.5">
          {visibleModules.map(({ module: mod, firstHref, active, badge }) => (
            <AppTile
              key={mod.id}
              href={firstHref}
              icon={mod.icon}
              label={t(mod.name)}
              active={active}
              badge={badge}
              onNavigate={closeOverlays}
            />
          ))}
          {coreItems.map((item) => (
            <AppTile
              key={item.key}
              href={item.href}
              icon={navItemIcon(item)}
              label={t(item.label)}
              active={item.current}
              badge={resolveBadge(item.count, t)}
              onNavigate={closeOverlays}
            />
          ))}
        </div>
      )}

      {/* Overflow sections of the active area on mobile */}
      {overflowTabs.length > 0 && (
        <div className={`md:hidden ${hasApps ? "border-t border-line pt-2.5" : ""}`}>
          <div className="flex flex-wrap gap-1.5">
            {overflowTabs.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                onClick={closeMobileSheet}
                className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition-colors ${
                  item.current ? "bg-ink-strong text-surface" : "bg-sunken text-ink hover:bg-sunken-hover"
                }`}
              >
                <NavIcon icon={navItemIcon(item)} current={item.current} size="sm" className={item.current ? "!text-surface" : "text-mute"} />
                <span>{t(item.label)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  /** The guide: the active area's name, its pages and the legal links. Docked at xl, in a drawer below. */
  const guide = (
    <ScrollArea className="flex-1" contentClassName="flex min-h-full flex-col px-3 pt-3 pb-4">
      {area && (
        <div className="mb-2 flex items-center gap-2 px-3 text-xs font-bold text-mute">
          <NavIcon icon={area.icon} current size="sm" />
          <span className="truncate">{t(area.name)}</span>
        </div>
      )}
      <ul className="flex flex-col gap-0.5">
        {sidebarItems.map((item) => {
          const badge = resolveBadge(item.count, t);
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={item.current ? "page" : undefined}
                className={`flex h-10 items-center gap-3 rounded-[0.625rem] px-3 text-sm transition-colors ${
                  item.current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-ink hover:bg-sunken"
                }`}
              >
                <NavIcon icon={navItemIcon(item)} current={item.current} className={item.current ? "" : "text-mute"} />
                <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
                {badge && <CountPill n={badge.n} label={badge.label} />}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto pt-4">
        <div className="border-t border-line pt-3">{footer}</div>
      </div>
    </ScrollArea>
  );

  return (
    <>
      {/* Top Bar */}
      <header
        className={`sticky top-0 z-30 flex h-14 items-center gap-2 bg-chrome/92 px-3 backdrop-blur-md transition-shadow duration-200 sm:px-4 ${
          scrolled ? "shadow-[var(--shadow-bar)]" : ""
        }`}
      >
        {searchHref && searchOpen ? (
          <div className="flex flex-1 items-center gap-2">
            <Button onClick={() => setSearchAtPath(null)} aria-label={t("common.close")} className={iconBtn}>
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
            </Button>
            <SearchField
              targetHref={searchHref}
              students={session.students ?? NO_STUDENTS}
              autoFocus
              onDone={() => setSearchAtPath(null)}
              className="w-full max-w-[34rem]"
            />
          </div>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-1.5">
              {/* Desktop/tablet sidebar toggle (phones use the floating dock) */}
              <Button
                onClick={() => {
                  if (matchesMedia(WIDE)) collapsedStore.write(!collapsed);
                  else setDrawerAtPath((prev) => (prev === path ? null : path));
                }}
                aria-expanded={wide ? !collapsed : drawerOpen}
                aria-label={t("nav.menu")}
                className={`${iconBtn} hidden md:grid`}
              >
                <Menu aria-hidden />
              </Button>
              <Wordmark href={landing} />
            </div>

            {searchHref && (
              <div data-tour="search-top" className="mx-auto hidden min-w-0 flex-1 justify-center md:flex">
                <SearchField
                  targetHref={searchHref}
                  students={session.students ?? NO_STUDENTS}
                  compact={!onSearchTarget}
                  className={onSearchTarget ? "w-full max-w-[32rem]" : "w-full max-w-xs"}
                />
              </div>
            )}

            {/* End cluster: mobile search + Bell + Desktop 9-dot App Switcher + Account Avatar */}
            <div className="ms-auto flex shrink-0 items-center gap-1">
              {searchHref && (
                <Button
                  onClick={() => setSearchAtPath(path)}
                  aria-label={t("nav.searchLabel")}
                  data-tour="search-icon"
                  className={`${iconBtn} md:hidden`}
                >
                  <Search aria-hidden />
                </Button>
              )}
              <span data-tour="bell" className="inline-flex">
                {bell}
              </span>

              {/* Desktop top-right 9-dot App Switcher */}
              {hasApps && (
                <div data-tour="apps-top" className="hidden md:block">
                  <Popover open={switcherOpen} onOpenChange={(open) => setSwitcherAtPath(open ? path : null)}>
                    <Tip label={t("nav.main")}>
                      <PopoverTrigger
                        aria-label={t("nav.main")}
                        className={`${iconBtn} ${switcherOpen ? "bg-sunken text-ink-strong" : ""}`}
                      >
                        <Grip aria-hidden />
                        {otherAttention > 0 && !switcherOpen && (
                          <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warn ring-2 ring-chrome" />
                        )}
                      </PopoverTrigger>
                    </Tip>
                    <PopoverContent aria-label={t("nav.main")} align="end" sideOffset={8} className="w-72">
                      {appGridContent}
                    </PopoverContent>
                  </Popover>
                </div>
              )}

              <span data-tour="account" className="inline-flex">
                {account}
              </span>
            </div>
          </>
        )}
      </header>

      {/* Desktop/Tablet Mini Rail (md..xl, or collapsed xl) */}
      <nav
        aria-label={t("nav.main")}
        data-tour="nav-rail"
        className="fixed start-0 top-14 bottom-0 z-20 hidden w-[4.75rem] flex-col bg-chrome md:flex xl:group-data-[guide=expanded]/shell:hidden"
      >
        <ScrollArea className="flex-1" contentClassName="flex flex-col items-center gap-1 px-1.5 pt-3 pb-4">
        {sidebarItems.map((item) => {
          const label = t(item.label);
          return (
            <Tip key={item.key} label={label} truncated>
              <Link
                href={item.href}
                aria-current={item.current ? "page" : undefined}
                className={`flex w-full flex-col items-center gap-0.5 rounded-[0.625rem] px-0.5 py-2 text-[0.6875rem] leading-tight transition-colors ${
                  item.current ? "font-bold text-ink-strong" : "font-semibold text-mute hover:bg-sunken hover:text-ink"
                }`}
              >
                <span
                  className={`relative inline-flex h-8 w-11 items-center justify-center rounded-full ${
                    item.current ? "bg-sunken" : ""
                  }`}
                >
                  <NavIcon icon={navItemIcon(item)} current={item.current} />
                  {item.count && (
                    <span className="absolute -top-0.5 end-0.5 rounded-full bg-warn-soft px-1 text-[0.625rem] leading-3.5 font-bold text-warn ring-2 ring-chrome">
                      {item.count.n}
                    </span>
                  )}
                </span>
                {/* A few short lines rather than a cut-off label: the rail has the height, not the width. */}
                <span className="line-clamp-3 max-w-full text-center break-words">{label}</span>
              </Link>
            </Tip>
          );
        })}
      </ScrollArea>
      </nav>

      {/* Desktop Focused Current-Module Sidebar, docked beside the content (xl+, unless folded) */}
      <aside
        aria-label={t("nav.main")}
        data-tour="nav-sidebar"
        className="fixed start-0 top-14 bottom-0 z-20 hidden w-60 flex-col bg-chrome xl:group-data-[guide=expanded]/shell:flex"
      >
        {guide}
      </aside>

      {/* The same sidebar as a drawer over the page (md..xl) */}
      <Drawer side="start" open={drawerOpen} onOpenChange={(open) => setDrawerAtPath(open ? path : null)}>
        <DrawerBackdrop />
        <DrawerContent aria-label={t("nav.main")} className="max-w-60 !rounded-none">
          <div className="flex h-14 shrink-0 items-center gap-2 px-3">
            <DrawerClose aria-label={t("common.close")} className={iconBtn}>
              <Menu aria-hidden />
            </DrawerClose>
            <Wordmark href={landing} />
          </div>
          {guide}
        </DrawerContent>
      </Drawer>

      <Drawer open={mobileSheetOpen} onOpenChange={(open) => setMobileSheetAtPath(open ? path : null)}>
        {/* Mobile Floating Capsule Dock (< md): always pinned to the viewport bottom independently of content height */}
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <nav
            aria-label={t("nav.main")}
            data-tour="nav-phone"
            className="pointer-events-auto mx-auto flex h-14 max-w-md items-center gap-1 rounded-full bg-surface/95 p-1.5 shadow-[var(--shadow-lift)] backdrop-blur-md"
          >
            <div className="flex min-w-0 flex-1 items-center justify-around gap-0.5">
              {mobileTabs.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={item.current ? "page" : undefined}
                  className={`relative flex h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1.5 text-[0.6875rem] leading-none transition-colors ${
                    item.current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-mute"
                  }`}
                >
                  <span className="relative inline-flex">
                    <NavIcon icon={navItemIcon(item)} current={item.current} size="sm" />
                    {item.count && (
                      <span className="absolute -end-2 -top-1.5 min-w-4 rounded-full bg-warn-soft px-1 text-center text-[0.5625rem] leading-3.5 font-bold text-warn ring-1 ring-surface">
                        {item.count.n}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate">{t(item.label)}</span>
                </Link>
              ))}
            </div>

            {/* Rightmost circular 9-dot App Switcher button */}
            <DrawerTrigger
              data-tour="apps-dock"
              aria-label={t("nav.main")}
              className={`relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full transition-colors [&_svg]:size-5 ${
                mobileSheetOpen ? "bg-ink-strong text-surface" : "bg-sunken text-ink hover:bg-sunken-hover"
              }`}
            >
              <Grip aria-hidden />
              {otherAttention > 0 && !mobileSheetOpen && (
                <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warn ring-2 ring-sunken" />
              )}
            </DrawerTrigger>
          </nav>
        </div>

        {/* Mobile Minimal 9-dot Bottom Sheet */}
        <DrawerBackdrop />
        <DrawerContent aria-label={t("nav.main")}>
          <ScrollArea className="flex-1" contentClassName="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" aria-hidden />
            {appGridContent}
            <div className="mt-3 border-t border-line pt-3">{footer}</div>
          </ScrollArea>
        </DrawerContent>
      </Drawer>
    </>
  );
}

/** One app in the 9-dot switcher's grid    </>
  );
}

/** One app in the 9-dot switcher's grid: a Module, or a Core app such as History or Admin. */
function AppTile({
  href,
  icon,
  label,
  active,
  badge,
  onNavigate,
}: {
  href: string;
  icon: ManifestIcon;
  label: string;
  active: boolean;
  badge: { n: number; label: string } | null;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "true" : undefined}
      className={`group flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center transition-colors ${
        active ? "bg-pine-soft text-pine" : "text-ink hover:bg-surface-hover"
      }`}
    >
      <span
        className={`relative grid size-12 place-items-center rounded-2xl transition-colors ${
          active ? "bg-pine text-on-pine" : "bg-sunken text-ink group-hover:bg-sunken-hover"
        }`}
      >
        <NavIcon icon={icon} size="lg" className={active ? "text-on-pine" : ""} />
        {badge && (
          <Tip label={badge.label} describe>
            <span
              className="absolute -end-1 -top-1 min-w-5 rounded-full bg-warn-soft px-1 text-[0.6875rem] leading-4 font-bold text-warn ring-2 ring-surface"
            >
              {badge.n}
            </span>
          </Tip>
        )}
      </span>
      <span className="max-w-full truncate text-xs font-bold">{label}</span>
    </Link>
  );
}

/** How many students the search suggests at most. */
const SUGGESTION_LIMIT = 6;

/**
 * The top-bar search pill. Typing filters the target page live and suggests the likely students
 * below, the highlighted one's name continuing faintly in the field: the arrows move the highlight,
 * Tab fills its name in and Enter (or a click) opens the student. With nothing highlighted, Enter
 * runs the target page's registered submit handler, or takes the query to `targetHref` from any
 * other page.
 */
function SearchField({
  targetHref,
  students,
  autoFocus,
  onDone,
  compact = false,
  className = "",
}: {
  targetHref: string;
  students: readonly SearchStudent[];
  autoFocus?: boolean;
  onDone?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { query, setQuery, onSubmit } = useShellSearch();
  const inputRef = useRef<HTMLInputElement>(null);
  // The suggestions hang from the whole pill, not from the input inside it.
  const [pill, setPill] = useState<HTMLFormElement | null>(null);
  // Typing or focusing the field asks for the suggestions; Escape, leaving it or opening one hides them.
  const [listWanted, setListWanted] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);

  const suggestions = useMemo(() => rankSuggestions(students, query, SUGGESTION_LIMIT), [students, query]);
  const listOpen = listWanted && suggestions.length > 0;
  const current = listOpen ? suggestions.find((s) => String(s.id) === highlighted) : undefined;
  const hint = current ? completionHint(query, current.name) : null;

  const submit = () => {
    if (onSubmit.current) onSubmit.current();
    else if (query.trim()) router.push(targetHref);
    else inputRef.current?.focus();
  };

  const openStudent = (publicId: string) => {
    setListWanted(false);
    router.push(studentHref(publicId));
    onDone?.();
  };

  return (
    <form
      ref={setPill}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={`relative flex items-center rounded-full transition-shadow focus-within:shadow-[0_0_0_2px_var(--pine)] ${
        compact
          ? "h-9 bg-sunken focus-within:bg-surface"
          : "h-10 bg-surface shadow-[var(--shadow-card)]"
      } ${className}`}
    >
      <Autocomplete
        value={query}
        onValueChange={(next, details) => {
          // Choosing a suggestion opens that student (below); the text stays what was typed.
          if (details.reason === "item-press") details.cancel();
          else setQuery(next);
        }}
        open={listOpen}
        onOpenChange={setListWanted}
        onHighlight={setHighlighted}
        // The students are ranked by `rankSuggestions`, which folds case, accents and the Turkish i.
        filter={false}
        autoHighlight
        openOnFocus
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
            autoFocus={autoFocus}
            placeholder={t("nav.searchPlaceholder")}
            aria-label={t("nav.searchLabel")}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              // Not through `onValueChange`: a name Tab filled in is chosen without a change of text.
              if (e.key === "Enter" && current) {
                openStudent(current.publicId);
                return;
              }
              // Tab fills the highlighted name in; once it is filled, Tab moves on as usual.
              if (e.key === "Tab" && current && foldForSearch(current.name) !== foldForSearch(query)) {
                e.preventDefault();
                setQuery(current.name);
                return;
              }
              // The first Escape closes the suggestions, the next clears the field, the last leaves it.
              if (e.key !== "Escape" || listOpen) return;
              e.preventDefault();
              if (query) setQuery("");
              else onDone?.();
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
          <AutocompleteList>
            {suggestions.map((s) => (
              <AutocompleteItem key={s.id} value={String(s.id)} label={s.name} onClick={() => openStudent(s.publicId)}>
                {s.name}
              </AutocompleteItem>
            ))}
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>
    </form>
  );
}
