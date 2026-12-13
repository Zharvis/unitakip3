// The shape a Module's manifest takes (ADR 0004), and how the shell resolves manifests into
// navigation: active Module, sidebar/dock tabs, mobile overflow promotion, and attention counts.
// Client-safe and Module-agnostic: the Module registry (modules/registry.ts) hands the Core the
// real manifests.
import type { ReactElement } from "react";
import type { LucideProps } from "lucide-react";
import type { MessageKey } from "@/lib/i18n/core";

/** The two shells: the staff app and the Student account's. */
export type Shell = "staff" | "student";

/**
 * A grant a User may hold on top of their role (ADR 0008): a section that names one appears only
 * for Users holding it. Today the only one is Roll call taker, on a Student account.
 */
export type Grant = "rollCallTaker";

/** An icon as an element (`<Users />`), so a manifest can pass from a Server to a Client Component. */
export type ManifestIcon = ReactElement<LucideProps>;

/** One section of a Module in the sidebar, mini rail, and mobile dock. */
export type GuideSection = {
  href: string;
  label: MessageKey;
  icon: ManifestIcon;
  /** Also a shortcut on the Module's tile on Home. */
  shortcut?: boolean;
  /** Shown only to Users holding this grant (e.g. Roll calls for Roll call takers). */
  grant?: Grant;
  /**
   * Where a Student account's flat drawer lists it among the sections without a grant: lower
   * first, 0 by default, ties in Module order (e.g. My attendance after Duties).
   */
  drawerOrder?: number;
  /**
   * A page inside another section's page (the Uni plan, a tab in My week), not an area of its own
   * in the fixed Navigation's sidebar.
   */
  nested?: boolean;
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
  /**
   * What the staff sidebar calls the Module's area: named after its main page, never after the
   * Module (ADR 0016). Defaults to the first section's label.
   */
  areaLabel?: MessageKey;
  /** The URL prefixes the Module owns; a page belongs to it at a prefix or below it. */
  prefixes: readonly string[];
  /**
   * Its sections per shell, in order; none for a shell the Module doesn't appear in. A section
   * with a `grant` is there only for Users holding it.
   */
  sections: Record<Shell, readonly GuideSection[]>;
  /** Notification kinds this Module sends, in display order; empty/omitted if none. */
  notifications?: readonly NotificationKindMeta[];
};

/**
 * The Roster (ADR 0011) as the shell sees it: described like a Module, but a Core area, so it is
 * handed to `shellNav` beside the manifests and never found by `findModule`. Defined in lib/roster.ts.
 */
export type RosterArea = Pick<ModuleManifest, "id" | "name" | "icon" | "prefixes" | "sections">;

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

/**
 * One category of Settings (`/settings/<id>`): General with the settings icon, then one per Module
 * that has settings, with the Module's icon. On Settings pages the shell's guide lists these.
 */
export type SettingsCategory = { id: string; label: MessageKey } & (
  | { coreIcon: CoreNavIcon; icon?: never }
  | { icon: ManifestIcon; coreIcon?: never }
);

/** Where Settings lives; its categories are the pages below it. */
export const SETTINGS_HREF = "/settings";

/** The page of the Settings category `id`. */
export const settingsHref = (id: string) => `${SETTINGS_HREF}/${id}`;

/** One area of the fixed sidebar: its main page, the pages under it (none for a flat entry) and their badge total. */
export type NavArea = ShellNavItem & { id: string; pages: ShellNavItem[] };

/**
 * The fixed Navigation on a computer (ADR 0016): the same sidebar tree on every page, of which
 * only the `current` flags depend on the path, and the items at the bottom of the sidebar.
 */
export type FixedNavigation = {
  areas: NavArea[];
  bottom: {
    /** Staff only; with the pending-Users badge for admins. */
    administration: ShellNavItem | null;
    bell: ShellNavItem;
  };
};

export type ShellNavInput = {
  shell: Shell;
  path: string;
  /** The Roster, where the shell has one (staff); its sections are the guide on its pages. */
  roster?: RosterArea;
  /** Settings' categories, in order (staff only); the guide shows them on Settings pages. */
  settings?: readonly SettingsCategory[];
  isAdmin?: boolean;
  /** The grants the User holds, which add sections to the shell (see GuideSection.grant). */
  grants?: readonly Grant[];
  counts?: Record<string, GuideCounts>;
  unread?: number;
  pendingUsers?: number;
};

export type ShellNavState<M extends ModuleManifest = ModuleManifest> = {
  visibleModules: ShellModuleItem<M>[];
  activeModule: M | null;
  home: { href: string; current: boolean };
  /** Core apps shown as tiles after the Modules in the 9-dot switcher: the Roster first (staff), no Home or Settings, Admin only for admins. */
  coreItems: ShellNavItem[];
  /** Whether the page is in the Roster (a plan editor under its URLs included), whose sections the guide then shows. */
  rosterActive: boolean;
  /** Whether the page is in Settings, whose categories the guide then shows. */
  settingsActive: boolean;
  /**
   * Focused sidebar and mini-rail items. Staff: the active Module's sections, the Roster's on its
   * pages, Settings' categories on Settings pages, or Core tabs on other Core pages. A Student
   * account: one flat list on every page (ADR 0012).
   */
  sidebarItems: ShellNavItem[];
  /** Up to 4 section tabs in the mobile floating dock (active overflow section promoted to slot 4). */
  mobileTabs: ShellNavItem[];
  /** Tabs pushed out of the mobile dock into the mobile switcher sheet (a Student account's drawer, which has more than 4). */
  overflowTabs: ShellNavItem[];
  /** Total pending count across non-active Modules and Admin (when not already on `/admin`). */
  otherAttention: number;
  /** The fixed Navigation of a computer's sidebar. */
  navigation: FixedNavigation;
};

const MOBILE_DOCK_MAX_TABS = 4;

/** The current path under one of `prefix`'s whole segments: "/board" owns "/board/x", not "/boards". */
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The Module whose page `path` (without a locale prefix) is, or null on a Core page. */
export function findModule<M extends Pick<ModuleManifest, "prefixes">>(modules: readonly M[], path: string): M | null {
  return modules.find((m) => m.prefixes.some((p) => under(path, p))) ?? null;
}

/** A Module's sections in `shell` for a User holding `grants`: those without a grant, and those whose grant they hold. */
export function sectionsFor(
  module: Pick<ModuleManifest, "sections">,
  shell: Shell,
  grants: readonly Grant[] = [],
): readonly GuideSection[] {
  return module.sections[shell].filter((s) => !s.grant || grants.includes(s.grant));
}

/** The shortcuts on a Module's (or the Roster's) tile on Home for `shell` and `grants`: its sections marked `shortcut`, in order. */
export function shortcuts(module: Pick<ModuleManifest, "sections">, shell: Shell, grants: readonly Grant[] = []): readonly GuideSection[] {
  return sectionsFor(module, shell, grants).filter((s) => s.shortcut);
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
  { shell, path, roster, settings = [], isAdmin = false, grants = [], counts = {}, unread = 0, pendingUsers = 0 }: ShellNavInput,
): ShellNavState<M> {
  const sectionsOf = (m: M) => sectionsFor(m, shell, grants);
  // A Student account sees no Modules (ADR 0012): its drawer lists every page it may open, flat.
  const student = shell === "student";
  const visible = student ? [] : modules.filter((m) => sectionsOf(m).length > 0);
  // The Roster is an area of its own, like an active Module: its guide lists its sections. It is
  // found by its own prefixes and never among the Modules, so a Module's page under one of its
  // URLs (a plan editor) shows as the Roster.
  const rosterSections = roster ? sectionsFor(roster, shell, grants) : [];
  const rosterActive = rosterSections.length > 0 && findModule([roster!], path) !== null;
  const activeModule = rosterActive ? null : findModule(visible, path);

  const visibleModules: ShellModuleItem<M>[] = visible.map((mod) => ({
    module: mod,
    firstHref: sectionsOf(mod)[0].href,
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

  const settingsItem: ShellNavItem = {
    key: "settings",
    href: SETTINGS_HREF,
    label: "nav.settings",
    coreIcon: "settings",
    current: isCurrent(path, { href: SETTINGS_HREF }),
    count: null,
  };

  const historyItem: ShellNavItem = {
    key: "history",
    href: "/history",
    label: "nav.history",
    coreIcon: "history",
    current: isCurrent(path, { href: "/history" }),
    count: null,
  };

  const adminItems: ShellNavItem[] = isAdmin
    ? [
        {
          key: "admin",
          href: "/admin",
          label: "nav.admin",
          coreIcon: "admin",
          current: isCurrent(path, { href: "/admin" }),
          count: pendingUsers > 0 ? { n: pendingUsers, labelKey: "nav.pendingUsers" } : null,
        },
      ]
    : [];

  const rosterEntry: ShellNavItem[] =
    roster && rosterSections.length > 0
      ? [
          {
            key: roster.id,
            href: rosterSections[0].href,
            label: roster.name,
            icon: roster.icon,
            current: rosterActive,
            count: null,
          },
        ]
      : [];
  const rosterCurrent = rosterActive ? currentSection(path, rosterSections) : null;
  const rosterItems: ShellNavItem[] = rosterActive
    ? rosterSections.map((s) => ({
        key: `${roster!.id}:${s.href}`,
        href: s.href,
        label: s.label,
        icon: s.icon,
        current: rosterCurrent === s.href,
        count: null,
      }))
    : [];

  const coreItems: ShellNavItem[] = student ? [] : [...rosterEntry, historyItem, ...adminItems];

  const moduleItems: ShellNavItem[] = activeModule
    ? (() => {
        const secs = sectionsOf(activeModule);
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

  const coreBarItems: ShellNavItem[] = student
    ? studentDrawer(modules, sectionsOf, path, counts, home, inboxItem)
    : [inboxItem, historyItem, settingsItem, ...adminItems];

  // Settings is an area of its own: its guide lists the categories, like a Module's sections.
  const settingsActive = shell === "staff" && settings.length > 0 && isCurrent(path, { href: SETTINGS_HREF });
  const settingsItems: ShellNavItem[] = settingsActive
    ? settings.map(({ id, label, icon, coreIcon }) => {
        const href = settingsHref(id);
        const base = { key: `settings:${id}`, href, label, current: isCurrent(path, { href }), count: null };
        return coreIcon ? { ...base, coreIcon } : { ...base, icon: icon! };
      })
    : [];

  const sidebarItems = student ? coreBarItems : activeModule ? moduleItems : rosterActive ? rosterItems : settingsActive ? settingsItems : coreBarItems;

  // Cap mobile floating dock at 4 section tabs (+ rightmost circular 9-dot button = 5 targets).
  // If the current page is in the overflow (>= 4), promote it into slot 4.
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
    rosterActive,
    settingsActive,
    sidebarItems,
    mobileTabs,
    overflowTabs,
    otherAttention,
    navigation: fixedNavigation({
      shell,
      path,
      modules,
      sectionsOf,
      roster,
      rosterSections,
      counts,
      home,
      inboxItem,
      isAdmin,
      pendingUsers,
    }),
  };
}

/** The Administration entry's path today: Settings, and for admins also the Users console. */
const administrationHref = (isAdmin: boolean) => (isAdmin ? "/admin" : SETTINGS_HREF);

/** The Pages Administration covers, which highlight its entry at the bottom of the sidebar. */
const ADMINISTRATION_PREFIXES = [SETTINGS_HREF, "/admin", "/history"];

/** The count badge of a page: a Module's own, when it is above zero. */
const pageBadge = (counts: GuideCounts | undefined, href: string): ShellNavBadge | null => {
  const entry = counts?.[href];
  return entry && entry.n > 0 ? entry : null;
};

/**
 * The fixed Navigation (ADR 0016) for `shell`: staff get Home, then each Module's area (labelled
 * after its main page) with its sections as pages, then the Roster; a Student account gets Home
 * and one flat entry per page (the Uni plan sits inside My week). Nothing in the tree depends on
 * `path` except which entries are current.
 */
function fixedNavigation<M extends ModuleManifest>({
  shell,
  path,
  modules,
  sectionsOf,
  roster,
  rosterSections,
  counts,
  home,
  inboxItem,
  isAdmin,
  pendingUsers,
}: {
  shell: Shell;
  path: string;
  modules: readonly M[];
  sectionsOf: (m: M) => readonly GuideSection[];
  roster?: RosterArea;
  rosterSections: readonly GuideSection[];
  counts: Record<string, GuideCounts>;
  home: { href: string; current: boolean };
  inboxItem: ShellNavItem;
  isAdmin: boolean;
  pendingUsers: number;
}): FixedNavigation {
  const homeArea: NavArea = {
    id: "home",
    key: "home",
    href: home.href,
    label: "nav.home",
    coreIcon: "home",
    current: home.current,
    count: null,
    pages: [],
  };
  const staff = shell === "staff";

  const pagesOf = (id: string, sections: readonly GuideSection[], own?: GuideCounts): ShellNavItem[] => {
    const cur = currentSection(path, sections);
    return sections.map((s) => ({
      key: `${id}:${s.href}`,
      href: s.href,
      label: s.label,
      icon: s.icon,
      current: cur === s.href,
      count: pageBadge(own, s.href),
    }));
  };
  const total = (pages: readonly ShellNavItem[]): ShellNavBadge | null => {
    const counted = pages.flatMap((p) => (p.count && "label" in p.count ? [p.count] : []));
    const n = counted.reduce((sum, c) => sum + c.n, 0);
    return n > 0 ? { n, label: counted.map((c) => c.label).join(" · ") } : null;
  };

  let areas: NavArea[];
  if (staff) {
    const moduleAreas = modules.flatMap((m): NavArea[] => {
      const sections = sectionsOf(m);
      if (sections.length === 0) return [];
      const pages = pagesOf(m.id, sections, counts[m.id]);
      return [
        {
          id: m.id,
          key: m.id,
          href: sections[0].href,
          label: m.areaLabel ?? sections[0].label,
          icon: m.icon,
          // A Roster page (a plan editor) is the Roster's, whichever Module's route it is.
          current: !findModule(roster ? [roster] : [], path) && findModule([m], path) !== null,
          count: total(pages),
          pages,
        },
      ];
    });
    const rosterArea: NavArea[] =
      roster && rosterSections.length > 0
        ? [
            {
              id: roster.id,
              key: roster.id,
              href: rosterSections[0].href,
              label: roster.name,
              icon: roster.icon,
              current: findModule([roster], path) !== null,
              count: null,
              pages: pagesOf(roster.id, rosterSections),
            },
          ]
        : [];
    areas = [homeArea, ...moduleAreas, ...rosterArea];
  } else {
    // Flat: every section a Student account may open, in the drawer's order (ADR 0012).
    const sections = modules.flatMap((m) => sectionsOf(m).map((section) => ({ id: m.id, section })));
    const ordered = [
      ...sections.filter((e) => !e.section.grant).toSorted((a, b) => (a.section.drawerOrder ?? 0) - (b.section.drawerOrder ?? 0)),
      ...sections.filter((e) => e.section.grant),
    ].filter((e) => !e.section.nested);
    // Home only on itself; elsewhere the longest matching href, the Uni plan counting for My week.
    const cur = currentSection(path, sections.map((e) => e.section));
    const flat = ordered.map(({ id, section }): NavArea => {
      const nestedUnder = sections.some((e) => e.section.nested && e.section.href === cur);
      const current = cur === section.href || (nestedUnder && section.href === "/me/week");
      return {
        id: `${id}:${section.href}`,
        key: `${id}:${section.href}`,
        href: section.href,
        label: section.label,
        icon: section.icon,
        current,
        count: pageBadge(counts[id], section.href),
        pages: [],
      };
    });
    areas = [homeArea, ...flat];
  }

  const bell: ShellNavItem = { ...inboxItem, key: "bell" };
  const administration: ShellNavItem | null = staff
    ? {
        key: "administration",
        href: administrationHref(isAdmin),
        label: "nav.administration",
        coreIcon: "admin",
        current: ADMINISTRATION_PREFIXES.some((p) => isCurrent(path, { href: p })),
        count: isAdmin && pendingUsers > 0 ? { n: pendingUsers, labelKey: "nav.pendingUsers" } : null,
      }
    : null;
  return { areas, bottom: { administration, bell } };
}

/**
 * A Student account's flat drawer (ADR 0012): Home, every Module's sections for it in Module
 * order (unless a section's `drawerOrder` moves it), the Inbox, then the sections a grant adds (Roll calls for a Roll call taker). Home is
 * current only on itself; elsewhere the longest matching href is.
 */
function studentDrawer<M extends ModuleManifest>(
  modules: readonly M[],
  sectionsOf: (m: M) => readonly GuideSection[],
  path: string,
  counts: Record<string, GuideCounts>,
  home: { href: string; current: boolean },
  inboxItem: ShellNavItem,
): ShellNavItem[] {
  const sections = modules.flatMap((m) => sectionsOf(m).map((s) => ({ module: m, section: s })));
  const ungranted = sections
    .filter((e) => !e.section.grant)
    .toSorted((a, b) => (a.section.drawerOrder ?? 0) - (b.section.drawerOrder ?? 0));
  const granted = sections.filter((e) => e.section.grant);
  const current = currentSection(path, [...sections.map((e) => e.section), inboxItem]);
  const sectionItem = (e: (typeof sections)[number]): ShellNavItem => ({
    key: `${e.module.id}:${e.section.href}`,
    href: e.section.href,
    label: e.section.label,
    icon: e.section.icon,
    current: current === e.section.href,
    count: counts[e.module.id]?.[e.section.href] ?? null,
  });
  return [
    { key: "home", href: home.href, label: "nav.home", coreIcon: "home", current: home.current, count: null },
    ...ungranted.map(sectionItem),
    { ...inboxItem, current: current === inboxItem.href },
    ...granted.map(sectionItem),
  ];
}
