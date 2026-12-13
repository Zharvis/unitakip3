// The Module registry's contract (ADR 0004), against the real registry and manifests: which Module
// a page belongs to, what the guide lists there, and which Modules have a Settings section.
// Inbox copy and the Modules' badges and summaries are covered end to end in their .int.test.ts
// files; the Notification catalog's mechanics in lib/notifications.test.ts.
import { describe, expect, it, vi } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import {
  groupPanels,
  landingPath,
  manifests,
  mergeModuleItems,
  moduleAt,
  notifications,
  settingsCategories,
  registry,
  settingsSections,
  studentPanels,
} from "@/modules/registry";
import { currentSection, shellNav, shortcuts, type Shell } from "@/lib/module-manifest";
import { roster } from "@/lib/roster";

const nav = (
  shell: Shell,
  path: string,
  opts: Partial<Parameters<typeof shellNav>[1]> = {},
) => shellNav(manifests, { shell, path, roster, ...opts });

const hrefs = (items: readonly { href: string }[]) => items.map((i) => i.href);

/** The Roster's pages: the lists, one Student's, Group's or Club's page, and the plan editors. */
const ROSTER_PAGES = [
  ["/students", "/students"],
  ["/students/12", "/students"],
  ["/students/12/plan", "/students"],
  ["/groups", "/groups"],
  ["/groups/3", "/groups"],
  ["/groups/3/plan", "/groups"],
  ["/clubs", "/clubs"],
  ["/clubs/4", "/clubs"],
  ["/clubs/4/plan", "/clubs"],
] as const;

/** A Student account's flat drawer: Home, then every Module's sections for it, then the Inbox. */
const STUDENT_DRAWER = ["/me", "/me/week", "/me/week/uni-plan", "/me/duties", "/me/attendance", "/me/inbox"];

describe("landingPath", () => {
  it("opens the Live board for staff, Home for a linked Student account, and the waiting room otherwise", () => {
    const users = {
      staff: { role: "staff", studentId: null },
      admin: { role: "admin", studentId: null },
      linkedStudent: { role: "student", studentId: 7 },
      unlinkedStudent: { role: "student", studentId: null },
      pending: { role: "pending", studentId: null },
    } as const;
    expect(Object.fromEntries(Object.entries(users).map(([name, user]) => [name, landingPath(user)]))).toEqual({
      staff: "/board",
      admin: "/board",
      linkedStudent: "/me",
      unlinkedStudent: "/waiting",
      pending: "/waiting",
    });
  });
});

describe("moduleAt", () => {
  it("finds each Module on its pages and below them", () => {
    const pages = {
      schedules: ["/board", "/exceptions", "/locations", "/submissions/k9x2m8", "/me/week", "/me/week/uni-plan", "/me/week/uni-plan/edit"],
      attendance: ["/attendance", "/attendance/new", "/attendance/12", "/attendance/students/4", "/attendance/report", "/me/attendance"],
      duties: ["/duties", "/duties/draft", "/duties/archive", "/duties/d7x2m8", "/me/duties"],
    };
    const found = Object.fromEntries(
      Object.entries(pages).map(([id, paths]) => [id, paths.map((path) => moduleAt(path)?.id ?? null)]),
    );
    expect(found).toEqual(Object.fromEntries(Object.entries(pages).map(([id, paths]) => [id, paths.map(() => id)])));
  });

  it("finds no Module on a Core page or the Roster's pages, the plan editors included (ADR 0011)", () => {
    const core = ["/", "/home", "/me", "/inbox", "/inbox/settings", "/me/inbox", "/me/inbox/settings", "/history", "/settings", "/admin", "/waiting", "/login"];
    for (const path of [...core, ...ROSTER_PAGES.map(([p]) => p)]) expect(moduleAt(path), path).toBeNull();
  });

  it("matches a prefix as a whole path segment", () => {
    expect(moduleAt("/boards")).toBeNull();
    expect(moduleAt("/students-old")).toBeNull();
    expect(moduleAt("/me/weekly")).toBeNull();
    expect(moduleAt("/history/board")).toBeNull();
    expect(moduleAt("/attendances")).toBeNull();
    expect(moduleAt("/duties-old")).toBeNull();
    expect(moduleAt("/me/duties-old")).toBeNull();
  });
});

describe("shellNav", () => {
  it("lists visible Modules in registry order, and none to a Student account", () => {
    expect(nav("staff", "/board").visibleModules.map((m) => ({ id: m.module.id, firstHref: m.firstHref, active: m.active }))).toEqual([
      { id: "schedules", firstHref: "/board", active: true },
      { id: "attendance", firstHref: "/attendance", active: false },
      { id: "duties", firstHref: "/duties", active: false },
    ]);

    for (const grants of [[], ["rollCallTaker"]] as const) {
      expect(nav("student", "/me/week", { grants }).visibleModules).toEqual([]);
    }
  });

  it("shows the active Module's sections in the sidebar with longest-prefix current highlighting", () => {
    // Schedules' sections are the Live board, Exceptions and Uni plans, which keeps its place on
    // the page of one submission.
    const schedules = nav("staff", "/submissions/m8n7p6");
    expect(schedules.activeModule?.id).toBe("schedules");
    expect(schedules.rosterActive).toBe(false);
    expect(schedules.sidebarItems.map((i) => [i.href, i.current])).toEqual([
      ["/board", false],
      ["/exceptions", false],
      ["/submissions", true],
    ]);

    const attendanceReport = nav("staff", "/attendance/report");
    expect(attendanceReport.sidebarItems.map((i) => [i.href, i.current])).toEqual([
      ["/attendance", false],
      ["/attendance/report", true],
    ]);

    for (const path of ["/attendance", "/attendance/new", "/attendance/12", "/attendance/students/5"]) {
      const state = nav("staff", path);
      expect(state.sidebarItems.find((i) => i.current)?.href, path).toBe("/attendance");
    }

    expect(nav("staff", "/duties/archive").sidebarItems.map((i) => [i.href, i.current])).toEqual([
      ["/duties", false],
      ["/duties/draft", false],
      ["/duties/archive", true],
    ]);
    for (const path of ["/duties", "/duties/d7x2m8"]) {
      expect(nav("staff", path).sidebarItems.find((i) => i.current)?.href, path).toBe("/duties");
    }

    expect(currentSection("/boards", manifests[0].sections.staff)).toBeNull();
    expect(currentSection(undefined, manifests[0].sections.staff)).toBeNull();
  });

  it("lists the Roster first among the staff switcher's Core apps, Admin only for admins, and none to a Student account", () => {
    expect(hrefs(nav("staff", "/home").coreItems)).toEqual(["/students", "/history"]);
    expect(hrefs(nav("staff", "/home", { isAdmin: true }).coreItems)).toEqual(["/students", "/history", "/admin"]);

    const first = (path: string) => nav("staff", path).coreItems[0];
    expect(first("/home")).toMatchObject({ key: "roster", href: "/students", label: "nav.roster", current: false, count: null });
    for (const [path] of ROSTER_PAGES) expect(first(path).current, path).toBe(true);

    // A Student account's drawer already lists everything it may open, so its switcher has no apps.
    for (const grants of [[], ["rollCallTaker"]] as const) {
      const student = nav("student", "/me", { grants });
      expect(student.coreItems).toEqual([]);
      expect(student.rosterActive).toBe(false);
    }
  });

  it("shows Students, Groups and Clubs in the sidebar and dock on the Roster's pages, with no overflow", () => {
    for (const [path, current] of ROSTER_PAGES) {
      const state = nav("staff", path);
      expect(state.activeModule, path).toBeNull();
      expect(state.rosterActive, path).toBe(true);
      expect(state.visibleModules.some((m) => m.active), path).toBe(false);
      expect(state.sidebarItems.map((i) => [i.href, i.label, i.current]), path).toEqual([
        ["/students", "nav.students", current === "/students"],
        ["/groups", "nav.groups", current === "/groups"],
        ["/clubs", "nav.clubs", current === "/clubs"],
      ]);
      expect(state.mobileTabs, path).toEqual(state.sidebarItems);
      expect(state.overflowTabs, path).toEqual([]);
    }
    // A path that merely starts like a Roster page isn't one, and a Student account has no Roster.
    expect(nav("staff", "/students-old").rosterActive).toBe(false);
    expect(nav("student", "/students").rosterActive).toBe(false);
  });

  it("shows Core tabs in the sidebar on Core pages and gates Admin to admins", () => {
    const staff = nav("staff", "/history", { isAdmin: false, unread: 3 });
    expect(staff.activeModule).toBeNull();
    expect(staff.home).toEqual({ href: "/home", current: false });
    expect(staff.sidebarItems.map((i) => [i.href, i.current])).toEqual([
      ["/inbox", false],
      ["/history", true],
      ["/settings", false],
    ]);
    expect(staff.sidebarItems[0].count).toEqual({ n: 3, labelKey: "inbox.bellUnread" });

    const admin = nav("staff", "/admin", { isAdmin: true, pendingUsers: 2 });
    expect(admin.sidebarItems.map((i) => [i.href, i.current])).toEqual([
      ["/inbox", false],
      ["/history", false],
      ["/settings", false],
      ["/admin", true],
    ]);
    expect(admin.sidebarItems[3].count).toEqual({ n: 2, labelKey: "nav.pendingUsers" });

    const studentHome = nav("student", "/me", { unread: 1 });
    expect(studentHome.home).toEqual({ href: "/me", current: true });
    expect(studentHome.sidebarItems.find((i) => i.href === "/me/inbox")?.count).toEqual({ n: 1, labelKey: "inbox.bellUnread" });
    expect(nav("student", "/me/inbox/settings").home.current).toBe(false);
  });

  it("shows the Settings categories in the sidebar and dock on Settings pages", () => {
    const onSchedules = nav("staff", "/settings/schedules", { settings: settingsCategories });
    expect(onSchedules.activeModule).toBeNull();
    expect(onSchedules.settingsActive).toBe(true);
    expect(onSchedules.sidebarItems.map((i) => [i.href, i.current])).toEqual([
      ["/settings/general", false],
      ["/settings/schedules", true],
      ["/settings/attendance", false],
      ["/settings/duties", false],
    ]);
    expect(onSchedules.sidebarItems[0].coreIcon).toBe("settings");
    expect(hrefs(onSchedules.mobileTabs)).toEqual(hrefs(onSchedules.sidebarItems));
    expect(onSchedules.overflowTabs).toEqual([]);

    // Elsewhere the categories don't show, and a path that merely starts with "settings" isn't Settings.
    expect(nav("staff", "/history", { settings: settingsCategories }).settingsActive).toBe(false);
    expect(nav("staff", "/settings-old", { settings: settingsCategories }).settingsActive).toBe(false);
    expect(nav("student", "/me/inbox/settings", { settings: settingsCategories }).settingsActive).toBe(false);
  });

  it("caps the mobile dock at 4 tabs and promotes a current overflow tab into slot 4", () => {
    // Every Module's sections fit the dock today, so Settings stands in with six categories.
    for (const m of manifests) expect(m.sections.staff.length, m.id).toBeLessThanOrEqual(4);
    expect(nav("staff", "/board").overflowTabs).toEqual([]);

    const settings = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, label: "nav.settings", coreIcon: "settings" }) as const);

    const onFirst = nav("staff", "/settings/a", { settings });
    expect(hrefs(onFirst.mobileTabs)).toEqual(["/settings/a", "/settings/b", "/settings/c", "/settings/d"]);
    expect(hrefs(onFirst.overflowTabs)).toEqual(["/settings/e", "/settings/f"]);

    const onLast = nav("staff", "/settings/f", { settings });
    expect(onLast.mobileTabs.map((i) => [i.href, i.current])).toEqual([
      ["/settings/a", false],
      ["/settings/b", false],
      ["/settings/c", false],
      ["/settings/f", true],
    ]);
    expect(hrefs(onLast.overflowTabs)).toEqual(["/settings/d", "/settings/e"]);
  });

  it("aggregates Module badges and counts attention outside the active Module and Admin page", () => {
    const counts = {
      schedules: {
        "/submissions": { n: 2, label: "2 pending" },
        "/exceptions": { n: 0, label: "ignored" },
      },
      attendance: { "/attendance": { n: 1, label: "1 open" } },
      duties: { "/duties": { n: 3, label: "3 unassigned" } },
    };

    const onBoard = nav("staff", "/board", { isAdmin: true, counts, pendingUsers: 4 });
    expect(onBoard.visibleModules.map((m) => [m.module.id, m.badge])).toEqual([
      ["schedules", { n: 2, label: "2 pending" }],
      ["attendance", { n: 1, label: "1 open" }],
      ["duties", { n: 3, label: "3 unassigned" }],
    ]);
    // Excludes active Module (schedules: 2); includes attendance (1) + duties (3) + pendingUsers (4).
    expect(onBoard.otherAttention).toBe(8);
    // The waiting Uni plan submissions sit on Uni plans, not on Students.
    expect(onBoard.sidebarItems.find((i) => i.href === "/submissions")?.count).toEqual({ n: 2, label: "2 pending" });

    // The Roster carries no count: neither its switcher entry nor its rows. On its pages no
    // Module is active, so Schedules' waiting submissions count as attention elsewhere.
    const onStudents = nav("staff", "/students", { isAdmin: true, counts, pendingUsers: 4 });
    expect(onStudents.coreItems.find((i) => i.key === "roster")?.count).toBeNull();
    expect(onStudents.sidebarItems.map((i) => i.count)).toEqual([null, null, null]);
    expect(onStudents.visibleModules.find((m) => m.module.id === "schedules")?.badge).toEqual({ n: 2, label: "2 pending" });
    expect(onStudents.otherAttention).toBe(10);

    // On /admin, pendingUsers is no longer "other" attention; all three Modules are.
    const onAdmin = nav("staff", "/admin", { isAdmin: true, counts, pendingUsers: 4 });
    expect(onAdmin.otherAttention).toBe(6);

    // Non-admins never include pendingUsers in otherAttention.
    const nonAdmin = nav("staff", "/board", { isAdmin: false, counts, pendingUsers: 4 });
    expect(nonAdmin.otherAttention).toBe(4);
  });
});

/** What the fixed Navigation lists, without any current flags: area label and its pages' hrefs. */
const treeOf = (state: ReturnType<typeof nav>) =>
  state.navigation.areas.map((a) => [a.label, a.href, a.pages.map((p) => [p.label, p.href])]);

const STAFF_TREE = [
  ["nav.home", "/home", []],
  [
    "nav.board",
    "/board",
    [
      ["nav.board", "/board"],
      ["nav.exceptions", "/exceptions"],
      ["nav.uniPlans", "/submissions"],
    ],
  ],
  [
    "attendance.nav.rollCalls",
    "/attendance",
    [
      ["attendance.nav.rollCalls", "/attendance"],
      ["attendance.nav.report", "/attendance/report"],
    ],
  ],
  [
    "duties.name",
    "/duties",
    [
      ["duties.nav.active", "/duties"],
      ["duties.nav.draft", "/duties/draft"],
      ["duties.nav.archive", "/duties/archive"],
    ],
  ],
  [
    "nav.roster",
    "/students",
    [
      ["nav.students", "/students"],
      ["nav.groups", "/groups"],
      ["nav.clubs", "/clubs"],
    ],
  ],
];

describe("The fixed Navigation (ADR 0016)", () => {
  // Every kind of staff page: the tree is the same everywhere; only what is current differs.
  // [path, the current area, the current page in it]
  const STAFF_PATHS = [
    ["/home", "nav.home", null],
    ["/board", "nav.board", "/board"],
    ["/exceptions", "nav.board", "/exceptions"],
    ["/submissions/m8n7p6", "nav.board", "/submissions"],
    ["/attendance", "attendance.nav.rollCalls", "/attendance"],
    ["/attendance/12", "attendance.nav.rollCalls", "/attendance"],
    ["/attendance/report", "attendance.nav.rollCalls", "/attendance/report"],
    ["/duties", "duties.name", "/duties"],
    ["/duties/draft", "duties.name", "/duties/draft"],
    ["/duties/archive", "duties.name", "/duties/archive"],
    ["/students", "nav.roster", "/students"],
    ["/students/12", "nav.roster", "/students"],
    ["/students/12/plan", "nav.roster", "/students"],
    ["/groups/3/plan", "nav.roster", "/groups"],
    ["/clubs", "nav.roster", "/clubs"],
    ["/inbox", null, null],
    ["/settings/schedules", null, null],
    ["/admin", null, null],
    ["/history", null, null],
  ] as const;

  it.each(STAFF_PATHS)("lists the same staff tree on %s, with %s and its page %s current", (path, area, page) => {
    const state = nav("staff", path);
    expect(treeOf(state)).toEqual(STAFF_TREE);
    expect(state.navigation.areas.filter((a) => a.current).map((a) => a.label)).toEqual(area ? [area] : []);
    expect(state.navigation.areas.flatMap((a) => a.pages.filter((p) => p.current).map((p) => p.href))).toEqual(page ? [page] : []);
  });

  it("labels no area after a Module's name", () => {
    // "Duties" is both the Module's name and its area's plain name, so only the others are checked.
    const labels = nav("staff", "/home").navigation.areas.map((a) => a.label);
    expect(labels).not.toContain("nav.schedules");
    expect(labels).not.toContain("attendance.name");
  });

  // [path, grants, the current area's href]
  const STUDENT_PATHS = [
    ["/me", [], "/me"],
    ["/me/week", [], "/me/week"],
    ["/me/week/uni-plan/edit", [], "/me/week"],
    ["/me/duties", [], "/me/duties"],
    ["/me/attendance", [], "/me/attendance"],
    ["/me/inbox", [], null],
    ["/me/inbox/settings", [], null],
    ["/me", ["rollCallTaker"], "/me"],
    ["/attendance/12", ["rollCallTaker"], "/attendance"],
    ["/me/inbox", ["rollCallTaker"], null],
  ] as const;

  it.each(STUDENT_PATHS)("lists a Student account's pages flat on %s with grants %j, %s current", (path, grants, current) => {
    const state = nav("student", path, { grants: [...grants] });
    const taker = grants.length > 0;
    expect(state.navigation.areas.map((a) => [a.label, a.href, a.pages])).toEqual([
      ["nav.home", "/me", []],
      ["nav.myWeek", "/me/week", []],
      ["duties.nav.myDuties", "/me/duties", []],
      ["attendance.nav.myAttendance", "/me/attendance", []],
      ...(taker ? [["attendance.nav.rollCalls", "/attendance", []]] : []),
    ]);
    expect(state.navigation.areas.filter((a) => a.current).map((a) => a.href)).toEqual(current ? [current] : []);
    expect(state.navigation.bottom.administration).toBeNull();
  });

  it("puts Administration at the bottom for staff only, with the pending Users badge for admins", () => {
    const administration = (shell: Shell, opts: Partial<Parameters<typeof nav>[2]>, path = "/home") =>
      nav(shell, path, opts).navigation.bottom.administration;

    expect(administration("staff", { pendingUsers: 3 })).toMatchObject({ href: "/settings", count: null, current: false });
    expect(administration("staff", { isAdmin: true, pendingUsers: 3 })).toMatchObject({
      href: "/admin",
      count: { n: 3, labelKey: "nav.pendingUsers" },
    });
    expect(administration("staff", { isAdmin: true })?.count).toBeNull();
    expect(administration("student", { isAdmin: true, pendingUsers: 3 })).toBeNull();

    // Settings, Administration and History pages highlight it; the Live board doesn't.
    for (const path of ["/settings/duties", "/admin", "/history"]) {
      expect(administration("staff", {}, path)?.current, path).toBe(true);
    }
    expect(administration("staff", {}, "/board")?.current).toBe(false);
  });

  it("puts the bell at the bottom with the unread count, current on the inbox", () => {
    expect(nav("staff", "/board", { unread: 4 }).navigation.bottom.bell).toMatchObject({
      href: "/inbox",
      current: false,
      count: { n: 4, labelKey: "inbox.bellUnread" },
    });
    expect(nav("staff", "/inbox").navigation.bottom.bell.current).toBe(true);
    expect(nav("student", "/me/inbox/settings", { unread: 0 }).navigation.bottom.bell).toMatchObject({
      href: "/me/inbox",
      current: true,
      count: null,
    });
  });

  it("keeps each page's badge, and shows the sum of its pages' badges on the area", () => {
    const counts = {
      schedules: {
        "/submissions": { n: 2, label: "2 pending" },
        "/exceptions": { n: 1, label: "1 running" },
        "/board": { n: 0, label: "ignored" },
      },
      attendance: { "/attendance": { n: 1, label: "1 open" } },
    };
    const { areas } = nav("staff", "/students", { counts }).navigation;
    const byLabel = Object.fromEntries(areas.map((a) => [a.label, a]));

    expect(byLabel["nav.board"].count).toEqual({ n: 3, label: "1 running · 2 pending" });
    expect(byLabel["nav.board"].pages.map((p) => [p.href, p.count?.n ?? null])).toEqual([
      ["/board", null],
      ["/exceptions", 1],
      ["/submissions", 2],
    ]);
    expect(byLabel["attendance.nav.rollCalls"].count).toEqual({ n: 1, label: "1 open" });
    expect(byLabel["duties.name"].count).toBeNull();
    expect(byLabel["nav.roster"].count).toBeNull();
  });
});

describe("shortcuts", () => {
  it("puts each Module's shortcuts on staff Home, a Student account's Home and a Roll call taker's", () => {
    expect(
      Object.fromEntries(
        manifests.map((m) => [
          m.id,
          {
            staff: hrefs(shortcuts(m, "staff")),
            student: hrefs(shortcuts(m, "student")),
            taker: hrefs(shortcuts(m, "student", ["rollCallTaker"])),
          },
        ]),
      ),
    ).toEqual({
      schedules: {
        staff: ["/board", "/exceptions", "/submissions"],
        student: ["/me/week", "/me/week/uni-plan"],
        taker: ["/me/week", "/me/week/uni-plan"],
      },
      // Roll calls, not the Report, and only for a taker.
      attendance: { staff: ["/attendance", "/attendance/report"], student: [], taker: ["/attendance"] },
      duties: { staff: ["/duties", "/duties/archive"], student: ["/me/duties"], taker: ["/me/duties"] },
    });
  });
});

describe("A Student account's drawer", () => {
  it("is one flat list on every page, without a Module's name over it, marking the page it is on", () => {
    // Home only on Home, and My week not on the Uni plan.
    const currentOn = {
      "/me": "/me",
      "/me/week": "/me/week",
      "/me/week/uni-plan/edit": "/me/week/uni-plan",
      "/me/duties": "/me/duties",
      "/me/attendance": "/me/attendance",
      "/me/inbox/settings": "/me/inbox",
      "/students": null,
      "/attendance": null,
    };
    for (const [path, current] of Object.entries(currentOn)) {
      const state = nav("student", path, { grants: [] });
      expect(state.activeModule, path).toBeNull();
      expect(state.sidebarItems.map((i) => [i.href, i.current]), path).toEqual(STUDENT_DRAWER.map((href) => [href, href === current]));
    }
  });

  it("puts the first four in the mobile dock and the rest in its overflow", () => {
    const state = nav("student", "/me");
    expect(hrefs(state.mobileTabs)).toEqual(STUDENT_DRAWER.slice(0, 4));
    expect(hrefs(state.overflowTabs)).toEqual(STUDENT_DRAWER.slice(4));
  });
});

describe("Roll call takers' navigation", () => {
  it("adds Roll calls, not the Report, to the end of a taker's drawer and marks it on Attendance's pages; staff are unaffected", () => {
    expect(hrefs(nav("student", "/me/week", { grants: ["rollCallTaker"] }).sidebarItems)).toEqual([...STUDENT_DRAWER, "/attendance"]);

    for (const path of ["/attendance", "/attendance/12"]) {
      const taker = nav("student", path, { grants: ["rollCallTaker"] });
      expect(taker.activeModule, path).toBeNull();
      expect(hrefs(taker.sidebarItems.filter((i) => i.current)), path).toEqual(["/attendance"]);
    }

    // Staff hold no grant, so passing one changes nothing.
    expect(hrefs(nav("staff", "/attendance", { grants: ["rollCallTaker"] }).sidebarItems)).toEqual(["/attendance", "/attendance/report"]);
  });
});

describe("registry composition", () => {
  it("collects each optional contribution from the Modules that have it, in registry order", () => {
    const ids = (entries: readonly { module: { id: string } }[]) => entries.map((e) => e.module.id);
    const having = (hook: "studentBadges" | "groupSummaries") => registry.filter((e) => e[hook]).map((e) => e.manifest.id);
    expect({
      settingsSections: ids(settingsSections),
      groupPanels: ids(groupPanels),
      studentPanels: ids(studentPanels),
      studentBadges: having("studentBadges"),
      groupSummaries: having("groupSummaries"),
    }).toEqual({
      settingsSections: ["schedules", "attendance", "duties"],
      groupPanels: ["schedules"],
      studentPanels: ["schedules", "attendance", "duties"],
      studentBadges: ["schedules"],
      groupSummaries: ["schedules"],
    });
  });

  it("puts General first in Settings' categories, then one per Module with settings, in registry order", () => {
    expect(settingsCategories.map((c) => [c.id, c.label])).toEqual([
      ["general", "settings.general"],
      ["schedules", "nav.schedules"],
      ["attendance", "attendance.name"],
      ["duties", "duties.name"],
    ]);
  });
});

describe("mergeModuleItems", () => {
  it("merges items in Module order and skips Modules without a hook", async () => {
    const entries = [
      {
        manifest: manifests[0],
        read: async () =>
          new Map([
            [1, ["2 entries", "1 archived plan"]],
            [2, ["No active plan"]],
          ]),
      },
      { manifest: manifests[1] },
      {
        manifest: manifests[2],
        read: async () =>
          new Map([
            [1, ["Active duty"]],
            [3, []],
          ]),
      },
    ];

    const merged = await mergeModuleItems(entries, "Group summaries", [1, 2, 3], (e) => e.read?.());

    expect(merged).toEqual(
      new Map([
        [1, ["2 entries", "1 archived plan", "Active duty"]],
        [2, ["No active plan"]],
      ]),
    );
  });

  it("isolates a failing Module so other Modules and Core cards still render", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const entries = [
        {
          manifest: manifests[0],
          read: async (): Promise<Map<number, string[]>> => {
            throw new Error("db down");
          },
        },
        {
          manifest: manifests[1],
          read: async () => new Map([[7, ["OK"]]]),
        },
      ];

      const merged = await mergeModuleItems(entries, "Group summaries", [7], (e) => e.read());

      expect(merged).toEqual(new Map([[7, ["OK"]]]));
      expect(errSpy).toHaveBeenCalledOnce();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("skips Module hooks and returns an empty map when given no ids", async () => {
    const hook = vi.fn(async () => new Map([[1, ["unreachable"]]]));
    const entries = [{ manifest: manifests[0], read: hook }];

    expect(await mergeModuleItems(entries, "Group summaries", [], (e) => e.read())).toEqual(new Map());
    expect(hook).not.toHaveBeenCalled();
  });
});

describe("notifications", () => {
  it("registers Core's and each Module's kinds per shell, push on by default, grouped in registry order", () => {
    const kinds = (shell: Shell) => notifications.forShell(shell).map((k) => [`${k.module}:${k.id}`, k.pushEnabled]);
    const groups = (shell: Shell) => notifications.byModule(shell).map((g) => [g.id, g.label, g.kinds.map((k) => k.id)]);

    expect({ staff: kinds("staff"), student: kinds("student") }).toEqual({
      staff: [
        ["core:announcement_posted", true],
        ["schedules:uni_plan_submission_waiting", true],
      ],
      student: [
        ["core:announcement_posted", true],
        ["schedules:uni_plan_submission_confirmed", true],
        ["schedules:uni_plan_submission_rejected", true],
        ["duties:duties_updated", true],
        ["duties:duties_cleared", true],
      ],
    });
    expect({ staff: groups("staff"), student: groups("student") }).toEqual({
      staff: [
        ["core", "inbox.coreModule", ["announcement_posted"]],
        ["schedules", "nav.schedules", ["uni_plan_submission_waiting"]],
      ],
      student: [
        ["core", "inbox.coreModule", ["announcement_posted"]],
        ["schedules", "nav.schedules", ["uni_plan_submission_confirmed", "uni_plan_submission_rejected"]],
        ["duties", "duties.name", ["duties_updated", "duties_cleared"]],
      ],
    });
  });

  it("has push copy with a title and body for every registered kind", () => {
    const i18n = createI18n(localeSettings("en"), en);
    for (const k of notifications.all) {
      const push = notifications.formatPush(k.module, k.id, i18n);
      expect(push?.title, `${k.module}:${k.id}`).toBeTruthy();
      expect(push?.body, `${k.module}:${k.id}`).toBeTruthy();
    }
    expect(notifications.formatPush("core", "announcement_posted", i18n)).toEqual({
      title: "New announcement",
      body: "Open your inbox to read it.",
    });
  });
});
