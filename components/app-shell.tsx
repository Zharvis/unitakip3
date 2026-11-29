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
import { useI18n } from "@/lib/i18n/client";
import { useAppPath } from "@/components/app-nav";
import { BREAKPOINT, matchesMedia, storedBoolean, useMediaQuery, useStoredBoolean } from "@/lib/device";
import {
  currentSection,
  findModule,
  isCurrent,
  type GuideCounts,
  type GuideSection,
  type ManifestIcon,
  type ModuleManifest,
  type Shell,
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
 * The top-bar search, shared with whatever page uses it. The board filters live as it changes;
 * elsewhere, submitting goes to the board with the query kept.
 */
export function useShellSearch() {
  const ctx = use(SearchContext);
  if (!ctx) throw new Error("useShellSearch() needs an <AppShell search> above it.");
  return ctx;
}

export type ShellSessionData = {
  counts: Record<string, GuideCounts>;
  isAdmin: boolean;
  pendingUsers: number;
  unread: number;
};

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
export function ShellSessionSync({ counts, isAdmin, pendingUsers, unread }: ShellSessionData) {
  const { setData } = use(ShellSessionContext);
  useEffect(() => {
    setData({ counts, isAdmin, pendingUsers, unread });
  }, [counts, isAdmin, pendingUsers, unread, setData]);
  return null;
}

type NavItem = {
  key: string;
  href: string;
  label: string;
  icon: ManifestIcon;
  current: boolean;
  count?: { n: number; label: string } | null;
};

export type AppShellProps = {
  shell: Shell;
  /** Viewer's Home route (`/home` for staff, `/me` for students). */
  home: string;
  /** Where the wordmark goes: the shell's landing page (Live board, My week). */
  landing: string;
  /** Show the top-bar search (staff only). */
  search?: boolean;
  inboxHref: "/inbox" | "/me/inbox";
  modules: readonly ModuleManifest[];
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
 *   (`Grip`) app switcher popover (3-column Module icon grid + Core links), and account avatar;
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

  const onNavigate = useCallback((path: string) => {
    // Leaving the board drops the search; arriving at it (from a submit elsewhere) keeps it.
    if (path !== "/board") setQuery("");
  }, []);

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
      <main className="flex min-w-0 flex-1 flex-col md:ps-[4.75rem] xl:group-data-[guide=expanded]/shell:ps-60">
        <div className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-7">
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
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 bg-ground/92 px-3 backdrop-blur-md sm:px-4">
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
        current ? "text-pine [&_svg]:stroke-[2.35]" : "[&_svg]:stroke-[1.9]"
      } ${className}`}
    >
      {icon}
    </span>
  );
}

function Wordmark({ href }: { href: string }) {
  return (
    <Link href={href} className="rounded-sm px-1 text-xl font-bold tracking-[-0.01em] text-pine">
      unitakip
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

function moduleTotalCount(
  mod: ModuleManifest,
  counts: Record<string, GuideCounts>,
): { n: number; label: string } | null {
  const modCounts = counts[mod.id];
  if (!modCounts) return null;
  let total = 0;
  const labels: string[] = [];
  for (const entry of Object.values(modCounts)) {
    if (entry.n > 0) {
      total += entry.n;
      labels.push(entry.label);
    }
  }
  return total > 0 ? { n: total, label: labels.join(" · ") } : null;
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
  home,
  landing,
  search = false,
  inboxHref,
  modules,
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

  // Scope overlay states to the pathname so any navigation dismisses them without an effect.
  const [drawerAtPath, setDrawerAtPath] = useState<string | null>(null);
  const [switcherAtPath, setSwitcherAtPath] = useState<string | null>(null);
  const [mobileSheetAtPath, setMobileSheetAtPath] = useState<string | null>(null);
  const [searchAtPath, setSearchAtPath] = useState<string | null>(null);

  const switcherRef = useRef<HTMLDivElement>(null);
  const drawerOpen = drawerAtPath === path && !wide;
  const switcherOpen = switcherAtPath === path;
  const mobileSheetOpen = mobileSheetAtPath === path;
  const searchOpen = searchAtPath === path;

  const visibleModules = useMemo(
    () => modules.filter((m) => m.sections[shell].length > 0),
    [modules, shell],
  );
  const activeMod = useMemo(() => findModule(visibleModules, path), [visibleModules, path]);

  const coreItems = useMemo<NavItem[]>(() => {
    if (shell === "student") {
      return [
        {
          key: "inbox",
          href: inboxHref,
          label: t("inbox.title"),
          icon: <Inbox />,
          current: isCurrent(path, { href: inboxHref }),
          count:
            session.unread > 0
              ? { n: session.unread, label: t("inbox.bellUnread", { count: session.unread }) }
              : null,
        },
      ];
    }
    return [
      {
        key: "history",
        href: "/history",
        label: t("nav.history"),
        icon: <History />,
        current: isCurrent(path, { href: "/history" }),
      },
      {
        key: "settings",
        href: "/settings",
        label: t("nav.settings"),
        icon: <Settings />,
        current: isCurrent(path, { href: "/settings" }),
      },
      ...(session.isAdmin
        ? [
            {
              key: "admin",
              href: "/admin",
              label: t("nav.admin"),
              icon: <ShieldCheck />,
              current: isCurrent(path, { href: "/admin" }),
              count:
                session.pendingUsers > 0
                  ? { n: session.pendingUsers, label: t("nav.pendingUsers", { count: session.pendingUsers }) }
                  : null,
            },
          ]
        : []),
    ];
  }, [shell, inboxHref, path, session.unread, session.isAdmin, session.pendingUsers, t]);

  const moduleItems = useMemo<NavItem[]>(() => {
    if (!activeMod) return [];
    const secs = activeMod.sections[shell];
    const cur = currentSection(path, secs);
    return secs.map((s: GuideSection) => ({
      key: `${activeMod.id}:${s.href}`,
      href: s.href,
      label: t(s.label),
      icon: s.icon,
      current: cur === s.href,
      count: session.counts[activeMod.id]?.[s.href] ?? null,
    }));
  }, [activeMod, shell, path, session.counts, t]);

  // On Core pages (Inbox, History, Settings, Admin, Home), the focused sidebar and dock show Core tabs.
  const coreBarItems = useMemo<NavItem[]>(() => {
    if (shell === "staff") {
      return [
        {
          key: "inbox",
          href: inboxHref,
          label: t("inbox.title"),
          icon: <Inbox />,
          current: isCurrent(path, { href: inboxHref }),
          count:
            session.unread > 0
              ? { n: session.unread, label: t("inbox.bellUnread", { count: session.unread }) }
              : null,
        },
        ...coreItems,
      ];
    }
    return [
      {
        key: "home",
        href: home,
        label: t("nav.home"),
        icon: <House />,
        current: path === home,
      },
      ...coreItems,
    ];
  }, [shell, inboxHref, path, session.unread, coreItems, home, t]);

  const sidebarItems = activeMod ? moduleItems : coreBarItems;

  // Cap mobile floating dock at 4 section tabs (+ rightmost circular 9-dot button = 5 targets).
  // If the current page is in the overflow (> 3, e.g. Clubs in Schedules), promote it into slot 4.
  const { mobileTabs, overflowTabs } = useMemo(() => {
    const MAX_TABS = 4;
    if (sidebarItems.length <= MAX_TABS) {
      return { mobileTabs: sidebarItems, overflowTabs: [] as NavItem[] };
    }
    const activeIdx = sidebarItems.findIndex((i) => i.current);
    if (activeIdx >= MAX_TABS) {
      return {
        mobileTabs: [...sidebarItems.slice(0, MAX_TABS - 1), sidebarItems[activeIdx]],
        overflowTabs: sidebarItems.filter((_, idx) => idx >= MAX_TABS - 1 && idx !== activeIdx),
      };
    }
    return {
      mobileTabs: sidebarItems.slice(0, MAX_TABS),
      overflowTabs: sidebarItems.slice(MAX_TABS),
    };
  }, [sidebarItems]);

  // Attention badge dot on the 9-dot switcher whenever another Module or Admin has pending items.
  const otherAttention = useMemo(() => {
    let total = 0;
    for (const mod of visibleModules) {
      if (mod.id === activeMod?.id) continue;
      total += moduleTotalCount(mod, session.counts)?.n ?? 0;
    }
    if (session.isAdmin && !isCurrent(path, { href: "/admin" })) total += session.pendingUsers;
    return total;
  }, [visibleModules, activeMod, session.counts, session.isAdmin, session.pendingUsers, path]);

  const closeSwitcher = useCallback(() => setSwitcherAtPath(null), []);
  const closeMobileSheet = useCallback(() => setMobileSheetAtPath(null), []);
  const closeDrawer = useCallback(() => setDrawerAtPath(null), []);

  useDismiss(switcherOpen, closeSwitcher, switcherRef);
  useDismiss(mobileSheetOpen, closeMobileSheet, undefined, true);
  useDismiss(drawerOpen, closeDrawer, undefined, true);

  const iconBtn =
    "relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-ink transition-colors hover:bg-sunken [&_svg]:size-5";

  const onBoard = path === "/board";
  const docked = wide && !collapsed;

  /** Minimal Google Workspace-style 3-column Module grid shared by desktop popover and mobile sheet. */
  const appGridContent = (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-1.5">
        {visibleModules.map((mod) => {
          const first = mod.sections[shell][0];
          const active = activeMod?.id === mod.id;
          const badge = moduleTotalCount(mod, session.counts);
          return (
            <Link
              key={mod.id}
              href={first.href}
              onClick={() => {
                closeSwitcher();
                closeMobileSheet();
              }}
              aria-current={active ? "true" : undefined}
              className={`group flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center transition-colors ${
                active ? "bg-pine-soft/75 text-pine" : "text-ink hover:bg-sunken"
              }`}
            >
              <span
                className={`relative grid size-12 place-items-center rounded-2xl transition-colors ${
                  active
                    ? "bg-pine text-on-pine"
                    : "bg-pine-soft text-pine group-hover:bg-pine group-hover:text-on-pine"
                }`}
              >
                <NavIcon icon={mod.icon} size="lg" className={active ? "text-on-pine" : ""} />
                {badge && (
                  <span
                    title={badge.label}
                    className="absolute -end-1 -top-1 min-w-5 rounded-full bg-warn-soft px-1 text-[0.6875rem] leading-4 font-bold text-warn ring-2 ring-surface"
                  >
                    {badge.n}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate text-xs font-bold">{t(mod.name)}</span>
            </Link>
          );
        })}
      </div>

      {/* Overflow sections of the active module on mobile (e.g. Clubs when in Schedules) */}
      {overflowTabs.length > 0 && (
        <div className="border-t border-line pt-2.5 md:hidden">
          <div className="flex flex-wrap gap-1.5">
            {overflowTabs.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                onClick={closeMobileSheet}
                className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition-colors ${
                  item.current ? "bg-pine-soft text-pine" : "bg-sunken text-ink hover:bg-line-strong"
                }`}
              >
                <NavIcon icon={item.icon} current={item.current} size="sm" className={item.current ? "" : "text-mute"} />
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Compact Core utilities row */}
      <div className="border-t border-line pt-2">
        <div className="grid grid-cols-2 gap-1">
          <Link
            href={home}
            onClick={() => {
              closeSwitcher();
              closeMobileSheet();
            }}
            className={`flex h-9 items-center gap-2 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
              path === home ? "bg-pine-soft font-bold text-pine" : "text-mute hover:bg-sunken hover:text-ink"
            }`}
          >
            <NavIcon icon={<House />} current={path === home} size="sm" />
            <span className="truncate">{t("nav.home")}</span>
          </Link>
          {coreItems.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => {
                closeSwitcher();
                closeMobileSheet();
              }}
              className={`flex h-9 items-center gap-2 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                item.current ? "bg-pine-soft font-bold text-pine" : "text-mute hover:bg-sunken hover:text-ink"
              }`}
            >
              <NavIcon icon={item.icon} current={item.current} size="sm" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.count && <CountPill n={item.count.n} label={item.count.label} />}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Top Bar */}
      <header
        className={`sticky top-0 z-30 flex h-14 items-center gap-2 bg-ground/92 px-3 backdrop-blur-md transition-shadow duration-200 sm:px-4 ${
          scrolled ? "shadow-[var(--shadow-bar)]" : ""
        }`}
      >
        {search && searchOpen ? (
          <div className="flex flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchAtPath(null)}
              aria-label={t("common.close")}
              className={iconBtn}
            >
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
            </button>
            <SearchField autoFocus onDone={() => setSearchAtPath(null)} className="w-full max-w-[34rem]" />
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
              {activeMod && (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-mute">
                  <span aria-hidden className="text-line-strong">
                    /
                  </span>
                  <span className="truncate text-ink">{t(activeMod.name)}</span>
                </span>
              )}
            </div>

            {search && (
              <div className="mx-auto hidden min-w-0 flex-1 justify-center md:flex">
                <SearchField compact={!onBoard} className={onBoard ? "w-full max-w-[32rem]" : "w-full max-w-xs"} />
              </div>
            )}

            {/* End cluster: mobile search + Bell + Desktop 9-dot App Switcher + Account Avatar */}
            <div className="ms-auto flex shrink-0 items-center gap-1 md:ms-0">
              {search && (
                <button
                  type="button"
                  onClick={() => setSearchAtPath(path)}
                  aria-label={t("board.searchLabel")}
                  className={`${iconBtn} md:hidden`}
                >
                  <Search aria-hidden />
                </button>
              )}
              {bell}

              {/* Desktop top-right 9-dot App Switcher */}
              <div ref={switcherRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => setSwitcherAtPath((prev) => (prev === path ? null : path))}
                  aria-expanded={switcherOpen}
                  aria-haspopup="dialog"
                  aria-label={t("nav.main")}
                  title={t("nav.main")}
                  className={`${iconBtn} ${switcherOpen ? "bg-pine-soft text-pine" : ""}`}
                >
                  <Grip aria-hidden />
                  {otherAttention > 0 && !switcherOpen && (
                    <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warn ring-2 ring-ground" />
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

              {account}
            </div>
          </>
        )}
      </header>

      {/* Desktop/Tablet Mini Rail (md..xl, or collapsed xl) */}
      <nav
        aria-label={t("nav.main")}
        className="fixed start-0 top-14 bottom-0 z-20 hidden w-[4.75rem] flex-col items-center gap-1 overflow-y-auto bg-ground px-1.5 pt-3 pb-4 md:flex xl:group-data-[guide=expanded]/shell:hidden"
      >
        {sidebarItems.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            aria-current={item.current ? "page" : undefined}
            title={item.label}
            className={`flex w-full flex-col items-center gap-0.5 rounded-[0.625rem] px-0.5 py-2 text-[0.6875rem] leading-tight transition-colors ${
              item.current ? "font-bold text-pine" : "font-semibold text-mute hover:bg-sunken hover:text-ink"
            }`}
          >
            <span
              className={`relative inline-flex h-8 w-11 items-center justify-center rounded-full ${
                item.current ? "bg-pine-soft" : ""
              }`}
            >
              <NavIcon icon={item.icon} current={item.current} />
              {item.count && (
                <span className="absolute -top-0.5 end-0.5 rounded-full bg-warn-soft px-1 text-[0.625rem] leading-3.5 font-bold text-warn ring-2 ring-ground">
                  {item.count.n}
                </span>
              )}
            </span>
            <span className="max-w-full truncate">{item.label}</span>
          </Link>
        ))}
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
        inert={!docked && !drawerOpen}
        aria-modal={drawerOpen || undefined}
        role={drawerOpen ? "dialog" : undefined}
        className={`fixed inset-y-0 start-0 z-50 hidden w-60 flex-col bg-surface shadow-[var(--shadow-lift)] transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none md:flex ${
          drawerOpen ? "visible translate-x-0" : "invisible -translate-x-full rtl:translate-x-full"
        } xl:group-data-[guide=expanded]/shell:visible xl:group-data-[guide=expanded]/shell:top-14 xl:group-data-[guide=expanded]/shell:z-20 xl:group-data-[guide=expanded]/shell:translate-x-0 xl:group-data-[guide=expanded]/shell:bg-ground xl:group-data-[guide=expanded]/shell:shadow-none xl:group-data-[guide=expanded]/shell:transition-none`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2 px-3 xl:group-data-[guide=expanded]/shell:hidden">
          <button type="button" onClick={closeDrawer} aria-label={t("common.close")} className={iconBtn}>
            <Menu aria-hidden />
          </button>
          <Wordmark href={landing} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-3 pb-4">
          {activeMod && (
            <div className="mb-2 flex items-center gap-2 px-3 text-xs font-bold text-mute">
              <NavIcon icon={activeMod.icon} current size="sm" />
              <span className="truncate">{t(activeMod.name)}</span>
            </div>
          )}
          <ul className="flex flex-col gap-0.5">
            {sidebarItems.map((item) => (
              <li key={item.key}>
                <Link
                  href={item.href}
                  aria-current={item.current ? "page" : undefined}
                  className={`flex h-10 items-center gap-3 rounded-[0.625rem] px-3 text-sm transition-colors ${
                    item.current ? "bg-pine-soft font-bold text-pine" : "font-semibold text-ink hover:bg-sunken"
                  }`}
                >
                  <NavIcon icon={item.icon} current={item.current} className={item.current ? "" : "text-mute"} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.count && <CountPill n={item.count.n} label={item.count.label} />}
                </Link>
              </li>
            ))}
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
          className="pointer-events-auto mx-auto flex h-14 max-w-md items-center gap-1 rounded-full bg-surface/95 p-1.5 shadow-[var(--shadow-lift)] backdrop-blur-md"
        >
          <div className="flex min-w-0 flex-1 items-center justify-around gap-0.5">
            {mobileTabs.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                aria-current={item.current ? "page" : undefined}
                className={`relative flex h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1.5 text-[0.6875rem] leading-none transition-colors ${
                  item.current ? "bg-pine-soft font-bold text-pine" : "font-semibold text-mute"
                }`}
              >
                <span className="relative inline-flex">
                  <NavIcon icon={item.icon} current={item.current} size="sm" />
                  {item.count && (
                    <span className="absolute -end-2 -top-1.5 min-w-4 rounded-full bg-warn-soft px-1 text-center text-[0.5625rem] leading-3.5 font-bold text-warn ring-1 ring-surface">
                      {item.count.n}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            ))}
          </div>

          {/* Rightmost circular 9-dot App Switcher button */}
          <button
            type="button"
            onClick={() => setMobileSheetAtPath((prev) => (prev === path ? null : path))}
            aria-expanded={mobileSheetOpen}
            aria-haspopup="dialog"
            aria-label={t("nav.main")}
            className={`relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full transition-colors [&_svg]:size-5 ${
              mobileSheetOpen ? "bg-pine text-on-pine" : "bg-sunken text-ink hover:bg-line-strong"
            }`}
          >
            <Grip aria-hidden />
            {otherAttention > 0 && !mobileSheetOpen && (
              <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-warn ring-2 ring-sunken" />
            )}
          </button>
        </nav>
      </div>

      {/* Mobile Minimal 9-dot Bottom Sheet */}
      <div
        aria-hidden
        onClick={closeMobileSheet}
        className={`fixed inset-0 z-40 bg-scrim transition-opacity duration-200 md:hidden ${
          mobileSheetOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <div
        role="dialog"
        aria-modal={mobileSheetOpen || undefined}
        aria-label={t("nav.main")}
        inert={!mobileSheetOpen}
        className={`fixed inset-x-0 bottom-0 z-50 max-h-[82dvh] overflow-y-auto overscroll-contain rounded-t-[var(--radius-room)] bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-lift)] transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none md:hidden ${
          mobileSheetOpen ? "visible translate-y-0" : "invisible translate-y-full"
        }`}
      >
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line-strong" aria-hidden />
        {appGridContent}
        <div className="mt-3 border-t border-line pt-3">{footer}</div>
      </div>
    </>
  );
}

/**
 * The top-bar search pill. Typing filters the board live; Enter opens the one matching student
 * there, or takes the query to the board from any other page.
 */
function SearchField({
  autoFocus,
  onDone,
  compact = false,
  className = "",
}: {
  autoFocus?: boolean;
  onDone?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { query, setQuery, onSubmit } = useShellSearch();
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = () => {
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
      className={`flex items-center rounded-full transition-shadow focus-within:shadow-[0_0_0_2px_var(--pine)] ${
        compact
          ? "h-9 bg-sunken/85 focus-within:bg-surface"
          : "h-10 bg-surface shadow-[var(--shadow-card)]"
      } ${className}`}
    >
      <Search aria-hidden className="ms-3.5 size-4 shrink-0 text-faint" />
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
        className="min-w-0 flex-1 bg-transparent px-2.5 text-sm text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
          aria-label={t("board.clearSearch")}
          className="me-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-mute transition-colors hover:bg-sunken hover:text-ink [&_svg]:size-3.5"
        >
          <X aria-hidden />
        </button>
      )}
    </form>
  );
}
