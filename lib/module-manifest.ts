// The shape a Module's manifest takes (ADR 0004), and how the shell resolves manifests into
// navigation: the fixed sidebar tree (ADR 0016), the phone's tab bar and an area's tab row.
// Client-safe and Module-agnostic: the Module registry (modules/registry.ts) hands the Core the
// real manifests.
import type { ReactElement } from "react";
import type { LucideProps } from "lucide-react";
import type { MessageKey } from "@/lib/i18n/core";

/** The three shells: the staff app, the Student account's and the Guest's (ADR 0021). */
export type Shell = "staff" | "student" | "guest";

/**
 * A grant a User may hold on top of their role (ADR 0008): a section that names one appears only
 * for Users holding it. Today the only one is Roll call taker, on a Student account.
 */
export type Grant = "rollCallTaker";

/** Each shell's Home; Guests have none (ADR 0021). */
export const HOME_HREF = { staff: "/home", student: "/me", guest: null } as const satisfies Record<Shell, string | null>;

/** Each shell's inbox page. */
export const INBOX_HREF = { staff: "/inbox", student: "/me/inbox", guest: "/guest/inbox" } as const satisfies Record<Shell, string>;
export type InboxPath = (typeof INBOX_HREF)[Shell];

/** An icon as an element (`<Users />`), so a manifest can pass from a Server to a Client Component. */
export type ManifestIcon = ReactElement<LucideProps>;

/** One section of a Module in the sidebar, mini rail, and mobile dock. */
export type GuideSection = {
  href: string;
  label: MessageKey;
  icon: ManifestIcon;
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

/**
 * A page the search palette finds beyond the sidebar's: a place inside Administration (a section
 * of the Module's category) or another name for one of the Module's pages. A page already in the
 * Navigation at `href` keeps its own name and gains `label` as another word that finds it.
 */
export type SearchPage = { href: string; label: MessageKey };

/**
 * A shortcut the installed app offers on its icon (the web app manifest's `shortcuts`). The
 * manifest is the same for every installer, so the Core serves only those whose `shell` takes in
 * every shell (lib/web-manifest.ts).
 */
export type InstallShortcut = { href: string; label: MessageKey; shell: Shell | readonly Shell[] };

/** A Notification kind a Module (or Core) declares (client-safe metadata). */
export type NotificationKindMeta = {
  /** Unique within its Module (e.g. "uni_plan_submission_waiting"). */
  id: string;
  /** Which shell(s) see this kind in notification settings. */
  shell: Shell | readonly Shell[];
  /** Listed in notification settings only for Facility admins, the only staff it is sent to. */
  adminOnly?: true;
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
  /** Lower case; names its folder, migrations, SQL tests and messages. */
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
   * with a `grant` is there only for Users holding it. Declaring sections for the Guest shell is
   * what makes a Module support Guests (`supportsGuests`); leave `guest` out otherwise.
   */
  sections: Record<Exclude<Shell, "guest">, readonly GuideSection[]> & { guest?: readonly GuideSection[] };
  /** Pages the search palette finds besides its sections (no Core code names a Module's URLs, ADR 0003). */
  searchPages?: readonly SearchPage[];
  /** Shortcuts on the installed app's icon, in order; only shared ones are served (`InstallShortcut`). */
  installShortcuts?: readonly InstallShortcut[];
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
export type CoreNavIcon = "home" | "inbox" | "settings" | "admin" | "account";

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

/**
 * One category of Administration (`/administration/<id>`): General, one per Module that has
 * settings (the Module's id), and Users (admins only). Administration's own sub-navigation lists them.
 */
export type AdministrationCategory = { id: string; label: MessageKey; adminOnly?: true };

/** Where Administration lives; its categories are the pages below it. */
export const ADMINISTRATION_HREF = "/administration";

/** The page of the Administration category `id`. */
export const administrationCategoryHref = (id: string) => `${ADMINISTRATION_HREF}/${id}`;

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

/** One of the five fixed icon-only tabs of the phone's bar. Its `label` is the tab's accessible name. */
export type TabBarItem = {
  key: string;
  /** Where the tab goes; null for the account menu, which opens a popover instead. */
  href: string | null;
  label: MessageKey;
  current: boolean;
  /** A dot on the icon: unread Notifications on Home (a Guest's inbox), a non-zero badge on an area's tab. */
  dot: boolean;
} & ({ coreIcon: CoreNavIcon; icon?: never } | { icon: ManifestIcon; coreIcon?: never });

/** The pages of the current area as a row of tabs at the top of the page. */
export type AreaTabs = {
  /** The area's name, for the row's accessible name. */
  area: MessageKey;
  items: ShellNavItem[];
};

export type ShellNavInput = {
  shell: Shell;
  path: string;
  /** The Roster, where the shell has one (staff). */
  roster?: RosterArea;
  isAdmin?: boolean;
  /** The grants the User holds, which add sections to the shell (see GuideSection.grant). */
  grants?: readonly Grant[];
  /** The ids of the Modules a Guest has Module access to: the only ones in their shell. */
  moduleAccess?: readonly string[];
  counts?: Record<string, GuideCounts>;
  unread?: number;
  pendingUsers?: number;
};

export type ShellNavState = {
  /** The fixed Navigation of a computer's sidebar. */
  navigation: FixedNavigation;
  /** The phone's floating tab bar, the same on every page: five items, or for a Guest one per Module, the inbox and the account menu. */
  tabBar: TabBarItem[];
  /** The page's own tab row (a Student account's My week, which holds the Uni plan), or null where a page shows none. Staff have none (ADR 0016). */
  areaTabs: AreaTabs | null;
};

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
  return (module.sections[shell] ?? []).filter((s) => !s.grant || grants.includes(s.grant));
}

/** Whether a Module supports Guests (ADR 0021): exactly when it declares sections for their shell. */
export function supportsGuests(module: Pick<ModuleManifest, "sections">): boolean {
  return sectionsFor(module, "guest").length > 0;
}

/**
 * The page a Guest with `moduleAccess` opens the app on: the first page of the first Module, in
 * registry order, they have access to; null when there is none.
 */
export function guestLanding(modules: readonly ModuleManifest[], moduleAccess: readonly string[]): string | null {
  const first = modules.find((m) => moduleAccess.includes(m.id) && supportsGuests(m));
  return first ? sectionsFor(first, "guest")[0].href : null;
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

/**
 * Resolves the shell's navigation for `shell` at `path`: the sidebar's fixed tree, the phone's
 * tab bar and the current area's tab row. Only the `current` flags depend on the path.
 */
export function shellNav<M extends ModuleManifest>(
  allModules: readonly M[],
  { shell, path, roster, isAdmin = false, grants = [], moduleAccess = [], counts = {}, unread = 0, pendingUsers = 0 }: ShellNavInput,
): ShellNavState {
  const modules = shell === "guest" ? allModules.filter((m) => moduleAccess.includes(m.id)) : allModules;
  const sectionsOf = (m: M) => sectionsFor(m, shell, grants);
  const rosterSections = roster ? sectionsFor(roster, shell, grants) : [];

  const homeHref = HOME_HREF[shell];
  const home = homeHref === null ? null : { href: homeHref, current: path === homeHref };
  const inboxHref = INBOX_HREF[shell];
  const inboxItem: ShellNavItem = {
    key: "inbox",
    href: inboxHref,
    label: "inbox.title",
    coreIcon: "inbox",
    current: isCurrent(path, { href: inboxHref }),
    count: unread > 0 ? { n: unread, labelKey: "inbox.bellUnread" } : null,
  };

  const navigation = fixedNavigation({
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
  });
  return {
    navigation,
    tabBar: tabBarOf(shell, navigation.areas, inboxItem),
    areaTabs: areaTabsOf(shell, path, navigation.areas, modules.flatMap(sectionsOf)),
  };
}

/**
 * The areas the staff tab bar has a tab for, after Home; each tab goes to the area's first page.
 * The Roster's tab is Students, named for that page rather than the area (ADR 0019).
 */
const STAFF_TAB_AREAS = [
  { key: "board", area: "schedules", named: "area" },
  { key: "attendance", area: "attendance", named: "area" },
  { key: "students", area: "roster", named: "page" },
] as const;

/** The pages a Student account's tab bar has a tab for, after Home (Roll call takers get no more). */
const STUDENT_TAB_PAGES = [
  { key: "week", href: "/me/week" },
  { key: "duties", href: "/me/duties" },
  { key: "attendance", href: "/me/attendance" },
] as const;

const accountTab: TabBarItem = { key: "account", href: null, label: "nav.account", coreIcon: "account", current: false, dot: false };

/**
 * The phone's five fixed tabs (ADR 0016, ADR 0019): Home, then three areas, then the account menu;
 * staff reach Duties from Home. A Guest's bar has a tab per Module, then the inbox (they have no
 * Home, whose header holds the others' bell) and the account menu. A tab is dotted when its area has
 * a non-zero badge, Home or a Guest's inbox when anything is unread.
 */
function tabBarOf(shell: Shell, areas: readonly NavArea[], inbox: ShellNavItem): TabBarItem[] {
  const unread = inbox.count !== null;
  const tab = (
    key: string,
    area: NavArea | undefined,
    first: ShellNavItem | undefined = area,
    named: "area" | "page" = "area",
  ): TabBarItem[] =>
    area && first
      ? [
          {
            key,
            href: first.href,
            label: named === "page" ? first.label : area.label,
            current: area.current,
            dot: area.count !== null,
            ...(first.coreIcon ? { coreIcon: first.coreIcon } : { icon: first.icon! }),
          } as TabBarItem,
        ]
      : [];
  if (shell === "guest") {
    // The tab shows its main page's icon, like staff's.
    return [
      ...areas.flatMap((area) => tab(area.id, area, area.pages[0])),
      { key: inbox.key, href: inbox.href, label: inbox.label, coreIcon: "inbox", current: inbox.current, dot: unread },
      accountTab,
    ];
  }
  const home = areas[0];
  const homeTab: TabBarItem = { key: "home", href: home.href, label: "nav.home", coreIcon: "home", current: home.current, dot: unread };
  const rest =
    shell === "staff"
      ? STAFF_TAB_AREAS.flatMap(({ key, area, named }) => {
          const found = areas.find((a) => a.id === area);
          // The tab shows its main page's icon and is current on every page of its area.
          return tab(key, found, found?.pages[0], named);
        })
      : STUDENT_TAB_PAGES.flatMap(({ key, href }) => tab(key, areas.find((a) => a.href === href)));
  return [homeTab, ...rest, accountTab];
}

/**
 * The tab row of the page at `path`: only a Student account's My week has one, holding the Uni plan
 * (a nested section). Staff and Guests reach an area's other pages through summary cards on its pages (ADR 0016).
 */
function areaTabsOf(
  shell: Shell,
  path: string,
  areas: readonly NavArea[],
  sections: readonly GuideSection[],
): AreaTabs | null {
  if (shell !== "student") return null;
  const exact = (items: readonly ShellNavItem[]): ShellNavItem[] | null =>
    items.length > 1 && items.some((i) => i.href === path) ? items.map((i) => ({ ...i, current: i.href === path })) : null;
  // The nested sections of a page (the Uni plan in My week), as tabs beside it.
  const parent = areas
    .filter((a) => sections.some((s) => s.nested && under(s.href, a.href)))
    .toSorted((a, b) => b.href.length - a.href.length)[0];
  if (!parent) return null;
  const nested = sections.filter((s) => s.nested && under(s.href, parent.href));
  const items = exact([
    { key: parent.key, href: parent.href, label: parent.label, icon: parent.icon!, current: false, count: parent.count },
    ...nested.map((s): ShellNavItem => ({ key: s.href, href: s.href, label: s.label, icon: s.icon, current: false, count: null })),
  ]);
  return items ? { area: parent.label, items } : null;
}

/** The count badge of a page: a Module's own, when it is above zero. */
const pageBadge = (counts: GuideCounts | undefined, href: string): ShellNavBadge | null => {
  const entry = counts?.[href];
  return entry && entry.n > 0 ? entry : null;
};

/**
 * The fixed Navigation (ADR 0016) for `shell`: staff get Home, then each Module's area (labelled
 * after its main page) with its sections as pages, then the Roster; a Student account gets Home
 * and one flat entry per page (the Uni plan sits inside My week); a Guest gets their Modules' areas
 * without a Home, a Module with a single page as a flat entry. Nothing in the tree depends on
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
  home: { href: string; current: boolean } | null;
  inboxItem: ShellNavItem;
  isAdmin: boolean;
  pendingUsers: number;
}): FixedNavigation {
  const homeArea: NavArea[] = home
    ? [
        {
          id: "home",
          key: "home",
          href: home.href,
          label: "nav.home",
          coreIcon: "home",
          current: home.current,
          count: null,
          pages: [],
        },
      ]
    : [];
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
  if (shell === "guest") {
    areas = modules.flatMap((m): NavArea[] => {
      const sections = sectionsOf(m);
      if (sections.length === 0) return [];
      const pages = pagesOf(m.id, sections, counts[m.id]);
      const single = pages.length === 1;
      return [
        {
          id: m.id,
          key: m.id,
          href: sections[0].href,
          label: sections[0].label,
          icon: single ? sections[0].icon : m.icon,
          current: findModule([m], path) !== null,
          count: total(pages),
          pages: single ? [] : pages,
        },
      ];
    });
  } else if (staff) {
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
    areas = [...homeArea, ...moduleAreas, ...rosterArea];
  } else {
    // Flat: every section a Student account may open, in the drawer's order (ADR 0012).
    const sections = modules.flatMap((m) => sectionsOf(m).map((section) => ({ id: m.id, section })));
    const ordered = [
      ...sections.filter((e) => !e.section.grant).toSorted((a, b) => (a.section.drawerOrder ?? 0) - (b.section.drawerOrder ?? 0)),
      ...sections.filter((e) => e.section.grant),
    ].filter((e) => !e.section.nested);
    // Home only on itself; elsewhere the longest matching href, a nested page (the Uni plan)
    // counting for the entry it sits under (My week).
    const cur = currentSection(path, sections.map((e) => e.section));
    const curNested = sections.find((e) => e.section.nested && e.section.href === cur);
    const parentHref = curNested
      ? ordered
          .filter((e) => under(curNested.section.href, e.section.href))
          .toSorted((a, b) => b.section.href.length - a.section.href.length)[0]?.section.href
      : undefined;
    const flat = ordered.map(({ id, section }): NavArea => {
      const current = cur === section.href || parentHref === section.href;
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
    areas = [...homeArea, ...flat];
  }

  const bell: ShellNavItem = { ...inboxItem, key: "bell" };
  const administration: ShellNavItem | null = staff
    ? {
        key: "administration",
        href: ADMINISTRATION_HREF,
        label: "nav.administration",
        coreIcon: "admin",
        current: isCurrent(path, { href: ADMINISTRATION_HREF }),
        count: isAdmin && pendingUsers > 0 ? { n: pendingUsers, labelKey: "nav.pendingUsers" } : null,
      }
    : null;
  return { areas, bottom: { administration, bell } };
}
