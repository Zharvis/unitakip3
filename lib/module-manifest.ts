// The shape a Module's manifest takes (ADR 0004), and how the shell resolves manifests into
// navigation: active Module, sidebar/dock tabs, mobile overflow promotion, and attention counts.
// Client-safe and Module-agnostic: the Module registry (modules/registry.ts) hands the Core the
// real manifests.
import type { ReactElement } from "react";
import type { LucideProps } from "lucide-react";
import type { MessageKey } from "@/lib/i18n/core";

/** The two shells: the staff app and the Student account's. */
export type Shell = "staff" | "student";

/** An icon as an element (`<Users />`), so a manifest can pass from a Server to a Client Component. */
export type ManifestIcon = ReactElement<LucideProps>;

/** One section of a Module in the sidebar, mini rail, and mobile dock. */
export type GuideSection = {
  href: string;
  label: MessageKey;
  icon: ManifestIcon;
  /** Also a shortcut on the Module's tile on Home. */
  shortcut?: boolean;
};

/** A Notification kind a Module (or Core) declares (client-safe metadata). */
export type NotificationKindMeta = {
  /** Unique within its Module (e.g. "uni_plan_submission_waiting"). */
  id: string;
  /** Which shell(s) see this kind in notification settings. */
  shell: Shell | readonly Shell[];
  label: MessageKey;
  description: MessageKey;
  /** Whether Web Push is enabled by default for this kind before the User overrides it. */
  pushEnabled: boolean;
  /** Personal-data-free push notification title message key (rendered with no params). */
  pushTitle: MessageKey;
  /** Personal-data-free push notification body message key (rendered with no params). */
  pushBody: MessageKey;
};

/** Whether a Notification kind's target shell(s) include `shell`. */
export function kindMatchesShell(kindShell: Shell | readonly Shell[], shell: Shell): boolean {
  return Array.isArray(kindShell) ? kindShell.includes(shell) : kindShell === shell;
}

/** What a Module declares about itself for navigation and Home. Serialisable, so client-safe. */
export type ModuleManifest = {
  /** Lower case; names its folder, migrations, SQL tests, cache tags and messages. */
  id: string;
  name: MessageKey;
  icon: ManifestIcon;
  /** The URL prefixes the Module owns; a page belongs to it at a prefix or below it. */
  prefixes: readonly string[];
  /** Its sections per shell, in order; none for a shell the Module doesn't appear in. */
  sections: Record<Shell, readonly GuideSection[]>;
  /** Notification kinds this Module sends, in display order; empty/omitted if none. */
  notifications?: readonly NotificationKindMeta[];
};

/** What a Module adds to its navigation rows once the session is known, keyed by section href. */
export type GuideCounts = Record<string, { n: number; label: string }>;

/** Icon tokens for Core navigation items so `shellNav` stays JSX-free. */
export type CoreNavIcon = "home" | "inbox" | "history" | "settings" | "admin";

/** A badge count on a navigation item: server-formatted (Module) or count-keyed (Core). */
export type ShellNavBadge =
  | { n: number; label: string }
  | { n: number; labelKey: "inbox.bellUnread" | "nav.pendingUsers" };

/** One resolved navigation item for the sidebar, mini rail, mobile dock, or switcher utilities. */
export type ShellNavItem = {
  key: string;
  href: string;
  label: MessageKey;
  current: boolean;
  count: ShellNavBadge | null;
} & ({ coreIcon: CoreNavIcon; icon?: never } | { icon: ManifestIcon; coreIcon?: never });

/** One visible Module entry in the 9-dot app switcher. */
export type ShellModuleItem<M extends ModuleManifest = ModuleManifest> = {
  module: M;
  firstHref: string;
  active: boolean;
  badge: { n: number; label: string } | null;
};

export type ShellNavInput = {
  shell: Shell;
  path: string;
  isAdmin?: boolean;
  counts?: Record<string, GuideCounts>;
  unread?: number;
  pendingUsers?: number;
};

export type ShellNavState<M extends ModuleManifest = ModuleManifest> = {
  visibleModules: ShellModuleItem<M>[];
  activeModule: M | null;
  home: { href: string; current: boolean };
  /** Core utility links shown alongside Home in the 9-dot switcher. */
  coreItems: ShellNavItem[];
  /** Focused sidebar and mini-rail items: active Module's sections, or Core tabs on Core pages. */
  sidebarItems: ShellNavItem[];
  /** Up to 4 section tabs in the mobile floating dock (active overflow section promoted to slot 4). */
  mobileTabs: ShellNavItem[];
  /** Active Module sections pushed out of the mobile dock into the mobile switcher sheet. */
  overflowTabs: ShellNavItem[];
  /** Total pending count across non-active Modules and Admin (when not already on `/admin`). */
  otherAttention: number;
};

const MOBILE_DOCK_MAX_TABS = 4;

/** The current path under one of `prefix`'s whole segments: "/board" owns "/board/x", not "/boards". */
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The Module whose page `path` (without a locale prefix) is, or null on a Core page. */
export function findModule<M extends Pick<ModuleManifest, "prefixes">>(modules: readonly M[], path: string): M | null {
  return modules.find((m) => m.prefixes.some((p) => under(path, p))) ?? null;
}

/** The shortcuts on a Module's tile on Home for `shell`: its sections marked `shortcut`, in order. */
export function shortcuts(module: ModuleManifest, shell: Shell): readonly GuideSection[] {
  return module.sections[shell].filter((s) => s.shortcut);
}

/** Whether `path` is the page at `href` or below it. */
export function isCurrent(path: string | undefined, { href }: { href: string }) {
  return path !== undefined && under(path, href);
}

/**
 * The href of the current row among `rows` at `path`: the longest one `path` is at or below, so a
 * section whose sibling lives under it ("/attendance" and "/attendance/report") hands the
 * highlight to the sibling only there. Null when none matches or the path isn't known yet.
 */
export function currentSection(path: string | undefined, rows: readonly { href: string }[]): string | null {
  let best: string | null = null;
  for (const { href } of rows) {
    if (isCurrent(path, { href }) && (best === null || href.length > best.length)) best = href;
  }
  return best;
}

function moduleBadge(moduleId: string, counts: Record<string, GuideCounts>): { n: number; label: string } | null {
  const modCounts = counts[moduleId];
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

/**
 * Resolves the shell's full navigation state for `shell` at `path`: visible Modules in the 9-dot
 * switcher, active Module, focused sidebar/mini-rail tabs, mobile floating dock tabs + overflow
 * promotion, and the switcher's attention rollup.
 */
export function shellNav<M extends ModuleManifest>(
  modules: readonly M[],
  { shell, path, isAdmin = false, counts = {}, unread = 0, pendingUsers = 0 }: ShellNavInput,
): ShellNavState<M> {
  const visible = modules.filter((m) => m.sections[shell].length > 0);
  const activeModule = findModule(visible, path);

  const visibleModules: ShellModuleItem<M>[] = visible.map((mod) => ({
    module: mod,
    firstHref: mod.sections[shell][0].href,
    active: activeModule?.id === mod.id,
    badge: moduleBadge(mod.id, counts),
  }));

  const homeHref = shell === "staff" ? "/home" : "/me";
  const inboxHref = shell === "staff" ? "/inbox" : "/me/inbox";
  const home = { href: homeHref, current: path === homeHref };

  const inboxItem: ShellNavItem = {
    key: "inbox",
    href: inboxHref,
    label: "inbox.title",
    coreIcon: "inbox",
    current: isCurrent(path, { href: inboxHref }),
    count: unread > 0 ? { n: unread, labelKey: "inbox.bellUnread" } : null,
  };

  const coreItems: ShellNavItem[] =
    shell === "student"
      ? [inboxItem]
      : [
          {
            key: "history",
            href: "/history",
            label: "nav.history",
            coreIcon: "history",
            current: isCurrent(path, { href: "/history" }),
            count: null,
          },
          {
            key: "settings",
            href: "/settings",
            label: "nav.settings",
            coreIcon: "settings",
            current: isCurrent(path, { href: "/settings" }),
            count: null,
          },
          ...(isAdmin
            ? [
                {
                  key: "admin",
                  href: "/admin",
                  label: "nav.admin" as const,
                  coreIcon: "admin" as const,
                  current: isCurrent(path, { href: "/admin" }),
                  count: pendingUsers > 0 ? { n: pendingUsers, labelKey: "nav.pendingUsers" as const } : null,
                },
              ]
            : []),
        ];

  const moduleItems: ShellNavItem[] = activeModule
    ? (() => {
        const secs = activeModule.sections[shell];
        const cur = currentSection(path, secs);
        return secs.map((s) => ({
          key: `${activeModule.id}:${s.href}`,
          href: s.href,
          label: s.label,
          icon: s.icon,
          current: cur === s.href,
          count: counts[activeModule.id]?.[s.href] ?? null,
        }));
      })()
    : [];

  const coreBarItems: ShellNavItem[] =
    shell === "staff"
      ? [inboxItem, ...coreItems]
      : [
          {
            key: "home",
            href: homeHref,
            label: "nav.home",
            coreIcon: "home",
            current: home.current,
            count: null,
          },
          ...coreItems,
        ];

  const sidebarItems = activeModule ? moduleItems : coreBarItems;

  // Cap mobile floating dock at 4 section tabs (+ rightmost circular 9-dot button = 5 targets).
  // If the current page is in the overflow (>= 4, e.g. Clubs in Schedules), promote it into slot 4.
  let mobileTabs: ShellNavItem[];
  let overflowTabs: ShellNavItem[];
  if (sidebarItems.length <= MOBILE_DOCK_MAX_TABS) {
    mobileTabs = sidebarItems;
    overflowTabs = [];
  } else {
    const activeIdx = sidebarItems.findIndex((item) => item.current);
    if (activeIdx >= MOBILE_DOCK_MAX_TABS) {
      mobileTabs = [...sidebarItems.slice(0, MOBILE_DOCK_MAX_TABS - 1), sidebarItems[activeIdx]];
      overflowTabs = sidebarItems.filter((_, idx) => idx >= MOBILE_DOCK_MAX_TABS - 1 && idx !== activeIdx);
    } else {
      mobileTabs = sidebarItems.slice(0, MOBILE_DOCK_MAX_TABS);
      overflowTabs = sidebarItems.slice(MOBILE_DOCK_MAX_TABS);
    }
  }

  let otherAttention = 0;
  for (const entry of visibleModules) {
    if (!entry.active) otherAttention += entry.badge?.n ?? 0;
  }
  if (shell === "staff" && isAdmin && !isCurrent(path, { href: "/admin" })) {
    otherAttention += pendingUsers;
  }

  return {
    visibleModules,
    activeModule,
    home,
    coreItems,
    sidebarItems,
    mobileTabs,
    overflowTabs,
    otherAttention,
  };
}
