"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Suspense,
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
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
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { studentHref } from "@/lib/routes";
import { completionHint, foldForSearch, rankSuggestions, searchKey } from "@/lib/search";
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
    <span
      title={label}
      className="inline-flex min-w-5 items-center justify-center rounded-full bg-warn-soft px-1.5 py-px text-[0.6875rem] leading-4 font-bold text-warn"
    >
      {n}
      <span className="sr-only"> · {label}</span>
    </span>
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

function useDismiss(
  open: boolean,
  close: () => void,
  containerRef?: React.RefObject<HTMLElement | null>,
  lockScroll = false,
) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef?.current && !containerRef.current.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    if (containerRef) document.addEventListener("pointerdown", onPointerDown);
    const prevOverflow = lockScroll ? document.documentElement.style.overflow : "";
    if (lockScroll) document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      if (containerRef) document.removeEventListener("pointerdown", onPointerDown);
      if (lockScroll) document.documentElement.style.overflow = prevOverflow;
    };
  }, [open, close, containerRef, lockScroll]);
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

  const switcherRef = useRef<HTMLDivElement>(null);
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
  const closeDrawer = useCallback(() => setDrawerAtPath(null), []);
  const closeOverlays = useCallback(() => {
    closeSwitcher();
    closeMobileSheet();
  }, [closeSwitcher, closeMobileSheet]);

  useDismiss(switcherOpen, closeSwitcher, switcherRef);
  const mobileSheet = useRef<HTMLDialogElement>(null);
  // A native modal <dialog>: the page behind goes inert, focus stays inside and goes back to the
  // App Switcher button on closing, and the browser handles Escape and the back gesture.
  useEffect(() => {
    const sheet = mobileSheet.current;
    if (!sheet || sheet.open === mobileSheetOpen) return;
    if (mobileSheetOpen) sheet.showModal();
    else sheet.close();
  }, [mobileSheetOpen]);
  useDismiss(drawerOpen, closeDrawer, undefined, true);

  const iconBtn =
    "relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-ink transition-colors hover:bg-sunken [&_svg]:size-5";

  const onSearchTarget = Boolean(searchHref && path === searchHref);
  const docked = wide && !collapsed;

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
            <button
              type="button"
              onClick={() => setSearchAtPath(null)}
              aria-label={t("common.close")}
              className={iconBtn}
            >
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
            </button>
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
              <button
                type="button"
                onClick={() => {
                  if (matchesMedia(WIDE)) collapsedStore.write(!collapsed);
                  else setDrawerAtPath((prev) => (prev === path ? null : path));
                }}
                aria-expanded={wide ? !collapsed : drawerOpen}
                aria-label={t("nav.menu")}
                className={`${iconBtn} hidden md:grid`}
              >
                <Menu aria-hidden />
              </button>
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
                <button
                  type="button"
                  onClick={() => setSearchAtPath(path)}
                  aria-label={t("nav.searchLabel")}
                  data-tour="search-icon"
                  className={`${iconBtn} md:hidden`}
                >
                  <Search aria-hidden />
                </button>
              )}
              <span data-tour="bell" className="inline-flex">
                {bell}
              </span>

              {/* Desktop top-right 9-dot App Switcher */}
              {hasApps && (
                <div ref={switcherRef} data-tour="apps-top" className="relative hidden md:block">
                  <button
                    type="button"
                    onClick={() => setSwitcherAtPath((prev) => (prev === path ? null : path))}
                    aria-expanded={switcherOpen}
                    aria-haspopup="dialog"
                    aria-label={t("nav.main")}
                    title={t("nav.main")}
                    className={`${iconBtn} ${switcherOpen ? "bg-sunken text-ink-strong" : ""}`}
                  >
                    <Grip aria-hidden />
                    {otherAttention > 0 && !switcherOpen && (
                      <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warn ring-2 ring-chrome" />
                    )}
                  </button>

                  {switcherOpen && (
                    <div
                      role="dialog"
                      aria-label={t("nav.main")}
                      className="absolute end-0 top-full z-40 mt-2 w-72 rounded-[1.25rem] bg-surface p-3 shadow-[var(--shadow-lift)]"
                    >
                      {appGridContent}
                    </div>
                  )}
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
        className="fixed start-0 top-14 bottom-0 z-20 hidden w-[4.75rem] flex-col items-center gap-1 overflow-y-auto bg-chrome px-1.5 pt-3 pb-4 md:flex xl:group-data-[guide=expanded]/shell:hidden"
      >
        {sidebarItems.map((item) => {
          const label = t(item.label);
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              title={label}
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
          );
        })}
      </nav>

      {/* Tablet drawer scrim (md..xl) */}
      <div
        aria-hidden
        onClick={closeDrawer}
        className={`fixed inset-0 z-40 bg-scrim transition-opacity duration-200 max-md:hidden xl:hidden ${
          drawerOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      {/* Desktop Focused Current-Module Sidebar (xl+ docked, md..xl drawer) */}
      <aside
        aria-label={t("nav.main")}
        data-tour="nav-sidebar"
        inert={!docked && !drawerOpen}
        aria-modal={drawerOpen || undefined}
        role={drawerOpen ? "dialog" : undefined}
        className={`fixed inset-y-0 start-0 z-50 hidden w-60 flex-col bg-surface shadow-[var(--shadow-lift)] transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none md:flex ${
          drawerOpen ? "visible translate-x-0" : "invisible -translate-x-full rtl:translate-x-full"
        } xl:group-data-[guide=expanded]/shell:visible xl:group-data-[guide=expanded]/shell:top-14 xl:group-data-[guide=expanded]/shell:z-20 xl:group-data-[guide=expanded]/shell:translate-x-0 xl:group-data-[guide=expanded]/shell:bg-chrome xl:group-data-[guide=expanded]/shell:shadow-none xl:group-data-[guide=expanded]/shell:transition-none`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2 px-3 xl:group-data-[guide=expanded]/shell:hidden">
          <button type="button" onClick={closeDrawer} aria-label={t("common.close")} className={iconBtn}>
            <Menu aria-hidden />
          </button>
          <Wordmark href={landing} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-3 pb-4">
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
        </div>
      </aside>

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
          <button
            type="button"
            onClick={() => setMobileSheetAtPath((prev) => (prev === path ? null : path))}
            data-tour="apps-dock"
            aria-expanded={mobileSheetOpen}
            aria-haspopup="dialog"
            aria-label={t("nav.main")}
            className={`relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full transition-colors [&_svg]:size-5 ${
              mobileSheetOpen ? "bg-ink-strong text-surface" : "bg-sunken text-ink hover:bg-sunken-hover"
            }`}
          >
            <Grip aria-hidden />
            {otherAttention > 0 && !mobileSheetOpen && (
              <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warn ring-2 ring-sunken" />
            )}
          </button>
        </nav>
      </div>

      {/* Mobile Minimal 9-dot Bottom Sheet. Kept mounted, so it slides out as well as in. */}
      <dialog
        ref={mobileSheet}
        aria-label={t("nav.main")}
        // Escape: let the state close it, so it stays the one source of truth.
        onCancel={(e) => {
          e.preventDefault();
          closeMobileSheet();
        }}
        // A close the browser did on its own (Android back, a repeated Escape): follow it.
        onClose={(e) => {
          if (!e.currentTarget.open) closeMobileSheet();
        }}
        // The content fills the dialog box, so a click on the dialog itself is one on the backdrop.
        onClick={(e) => e.target === e.currentTarget && closeMobileSheet()}
        className="inset-x-0 top-auto bottom-0 m-0 max-h-[82dvh] w-full max-w-none translate-y-full overflow-y-auto overscroll-contain rounded-t-[var(--radius-room)] border-0 bg-surface p-0 text-ink shadow-[var(--shadow-lift)] transition-[translate,display,overlay] transition-discrete duration-200 ease-out backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-scrim backdrop:opacity-0 backdrop:transition-[opacity,display,overlay] backdrop:transition-discrete backdrop:duration-200 open:translate-y-0 open:backdrop:opacity-100 motion-reduce:transition-none motion-reduce:backdrop:transition-none starting:open:translate-y-full starting:open:backdrop:opacity-0 md:hidden"
      >
        <div className="px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" aria-hidden />
          {appGridContent}
          <div className="mt-3 border-t border-line pt-3">{footer}</div>
        </div>
      </dialog>
    </>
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
          <span
            title={badge.label}
            className="absolute -end-1 -top-1 min-w-5 rounded-full bg-warn-soft px-1 text-[0.6875rem] leading-4 font-bold text-warn ring-2 ring-surface"
          >
            {badge.n}
          </span>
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
 * Tab fills its name in and Enter (or a click) opens the student. With nothing suggested, Enter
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
  const listId = useId();
  // Typing or focusing the field shows the suggestions; Escape, leaving it or opening one hides them.
  const [listOpen, setListOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const suggestions = useMemo(() => rankSuggestions(students, query, SUGGESTION_LIMIT), [students, query]);
  const shown = listOpen ? suggestions : [];
  const active = highlight < shown.length ? highlight : 0;
  const current = shown[active];
  const hint = current ? completionHint(query, current.name) : null;

  const submit = () => {
    if (onSubmit.current) onSubmit.current();
    else if (query.trim()) router.push(targetHref);
    else inputRef.current?.focus();
  };

  const openStudent = (publicId: string) => {
    setListOpen(false);
    router.push(studentHref(publicId));
    onDone?.();
  };

  return (
    <form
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
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={shown.length > 0}
          aria-controls={listId}
          aria-autocomplete="both"
          aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder={t("nav.searchPlaceholder")}
          aria-label={t("nav.searchLabel")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlight(0);
            setListOpen(true);
          }}
          onFocus={() => setListOpen(true)}
          onBlur={() => setListOpen(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const filled = current !== undefined && foldForSearch(current.name) === foldForSearch(query);
            const action = searchKey(e.key, { highlight: active, count: shown.length, filled });
            if (action) {
              e.preventDefault();
              if (action.type === "move") setHighlight(action.highlight);
              else if (action.type === "fill") setQuery(shown[action.index].name);
              else if (action.type === "open") openStudent(shown[action.index].publicId);
              else setListOpen(false);
              return;
            }
            if (e.key !== "Escape") return;
            e.preventDefault();
            if (query) setQuery("");
            else onDone?.();
          }}
          enterKeyHint="search"
          className="relative min-w-0 flex-1 bg-transparent px-2.5 text-sm text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
          aria-label={t("nav.clearSearch")}
          className="me-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-mute transition-colors hover:bg-sunken hover:text-ink [&_svg]:size-3.5"
        >
          <X aria-hidden />
        </button>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-label={t("nav.searchLabel")}
        hidden={shown.length === 0}
        className="absolute inset-x-0 top-full z-40 mt-1.5 flex flex-col gap-0.5 rounded-2xl bg-surface p-1.5 shadow-[var(--shadow-card)]"
      >
        {shown.map((s, i) => (
          <li
            key={s.id}
            id={`${listId}-${s.id}`}
            role="option"
            aria-selected={i === active}
            // Keep focus in the field, so the list stays open until the click opens the student.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setHighlight(i)}
            onClick={() => openStudent(s.publicId)}
            className={`cursor-pointer truncate rounded-xl px-3 py-1.5 text-sm text-ink transition-colors ${
              i === active ? "bg-pine-soft/70" : ""
            }`}
          >
            {s.name}
          </li>
        ))}
      </ul>
    </form>
  );
}
