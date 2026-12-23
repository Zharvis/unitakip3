// The Module registry's contract (ADR 0004), against the real registry and manifests: which Module
// a page belongs to, what the guide lists there, and which Modules have a Settings section.
// Inbox copy and the Modules' badges and summaries are covered end to end in their .int.test.ts
// files; the Notification catalog's mechanics in lib/notifications.test.ts.
import { Square } from "lucide-react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import {
  attentionByModule,
  groupPanels,
  landingPath,
  manifests,
  firstModuleValue,
  mergeModuleItems,
  moduleAt,
  navCounts,
  notifications,
  administrationCategories,
  registry,
  settingsSections,
  studentPanels,
} from "@/modules/registry";
import { shellNav, type ModuleManifest, type Shell } from "@/lib/module-manifest";
import { roster } from "@/lib/roster";

const nav = (
  shell: Shell,
  path: string,
  opts: Partial<Parameters<typeof shellNav>[1]> = {},
) => shellNav(manifests, { shell, path, roster, ...opts });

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

describe("landingPath", () => {
  it("opens /system for system_admin, Home for active staff/Student accounts, and /waiting otherwise", () => {
    const users = {
      systemAdmin: { role: "system_admin", studentId: null, facilityActive: false, moduleAccess: [] },
      staff: { role: "staff", studentId: null, facilityActive: true, moduleAccess: [] },
      facilityAdmin: { role: "facility_admin", studentId: null, facilityActive: true, moduleAccess: [] },
      linkedStudent: { role: "student", studentId: 7, facilityActive: true, moduleAccess: [] },
      unlinkedStudent: { role: "student", studentId: null, facilityActive: true, moduleAccess: [] },
      pending: { role: "pending", studentId: null, facilityActive: true, moduleAccess: [] },
      inactiveStaff: { role: "staff", studentId: null, facilityActive: false, moduleAccess: [] },
      inactiveStudent: { role: "student", studentId: 7, facilityActive: false, moduleAccess: [] },
    } as const;
    expect(Object.fromEntries(Object.entries(users).map(([name, user]) => [name, landingPath(user)]))).toEqual({
      systemAdmin: "/system",
      staff: "/home",
      facilityAdmin: "/home",
      linkedStudent: "/me",
      unlinkedStudent: "/waiting",
      pending: "/waiting",
      inactiveStaff: "/waiting",
      inactiveStudent: "/waiting",
    });
  });

  it("opens a Guest on their first Module in registry order, else in the waiting room", () => {
    const icon = createElement(Square);
    const made = (id: string, guest: boolean): ModuleManifest => ({
      id,
      name: "nav.schedules",
      icon,
      prefixes: [`/guest/${id}`],
      sections: { staff: [], student: [], guest: guest ? [{ href: `/guest/${id}`, label: "nav.board", icon }] : [] },
    });
    const modules = [made("rooms", true), made("laundry", true), made("duties", false)];
    const landing = (moduleAccess: string[], facilityActive = true) =>
      landingPath({ role: "guest", studentId: null, facilityActive, moduleAccess }, modules);

    expect(landing(["laundry", "rooms"])).toBe("/guest/rooms");
    expect(landing(["laundry"])).toBe("/guest/laundry");
    expect(landing([])).toBe("/waiting");
    expect(landing(["laundry"], false)).toBe("/waiting");
    // Access to a Module that has no Guest pages (yet) opens nothing.
    expect(landing(["duties", "unknown"])).toBe("/waiting");
  });
});

describe("moduleAt", () => {
  it("finds each Module on its pages and below them", () => {
    const pages = {
      schedules: ["/board", "/exceptions", "/submissions/k9x2m8", "/me/week", "/me/week/uni-plan", "/me/week/uni-plan/edit"],
      attendance: ["/attendance", "/attendance/new", "/attendance/12", "/attendance/students/4", "/attendance/report", "/me/attendance"],
      duties: ["/duties", "/duties/draft", "/duties/planned", "/duties/archive", "/duties/d7x2m8", "/me/duties"],
    };
    const found = Object.fromEntries(
      Object.entries(pages).map(([id, paths]) => [id, paths.map((path) => moduleAt(path)?.id ?? null)]),
    );
    expect(found).toEqual(Object.fromEntries(Object.entries(pages).map(([id, paths]) => [id, paths.map(() => id)])));
  });

  it("finds no Module on a Core page or the Roster's pages, the plan editors included (ADR 0011)", () => {
    const core = ["/", "/home", "/me", "/inbox", "/me/inbox", "/settings", "/administration", "/administration/schedules", "/administration/users", "/waiting", "/login"];
    for (const path of [...core, ...ROSTER_PAGES.map(([p]) => p)]) expect(moduleAt(path), path).toBeNull();
  });

  it.each(["/boards", "/students-old", "/me/weekly", "/administration/board", "/attendances", "/duties-old", "/me/duties-old"])(
    "does not match %s: a prefix is a whole path segment",
    (path) => {
      expect(moduleAt(path)).toBeNull();
    },
  );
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
    ["/duties/planned", "duties.name", "/duties"],
    ["/duties/archive", "duties.name", "/duties/archive"],
    ["/students", "nav.roster", "/students"],
    ["/students/12", "nav.roster", "/students"],
    ["/students/12/plan", "nav.roster", "/students"],
    ["/groups/3/plan", "nav.roster", "/groups"],
    ["/clubs", "nav.roster", "/clubs"],
    ["/inbox", null, null],
    ["/administration/schedules", null, null],
    ["/administration/users", null, null],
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
    ["/settings", [], null],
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

    expect(administration("staff", { pendingUsers: 3 })).toMatchObject({ href: "/administration", count: null, current: false });
    expect(administration("staff", { isAdmin: true, pendingUsers: 3 })).toMatchObject({
      href: "/administration",
      count: { n: 3, labelKey: "nav.pendingUsers" },
    });
    expect(administration("staff", { isAdmin: true })?.count).toBeNull();
    expect(administration("student", { isAdmin: true, pendingUsers: 3 })).toBeNull();

    // Every Administration page highlights it; the Live board doesn't.
    for (const path of ["/administration", "/administration/duties", "/administration/users"]) {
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
    expect(nav("student", "/me/inbox", { unread: 0 }).navigation.bottom.bell).toMatchObject({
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

describe("The phone's tab bar (ADR 0016)", () => {
  const tabs = (state: ReturnType<typeof nav>) => state.tabBar.map((t) => [t.label, t.href]);

  const STAFF_TABS = [
    ["nav.home", "/home"],
    ["nav.board", "/board"],
    ["attendance.nav.rollCalls", "/attendance"],
    ["nav.students", "/students"],
    ["nav.account", null],
  ];
  const STUDENT_TABS = [
    ["nav.home", "/me"],
    ["nav.myWeek", "/me/week"],
    ["duties.nav.myDuties", "/me/duties"],
    ["attendance.nav.myAttendance", "/me/attendance"],
    ["nav.account", null],
  ];

  // [path, the one current tab's href]
  const STAFF_PATHS = [
    ["/home", "/home"],
    ["/board", "/board"],
    ["/submissions", "/board"],
    ["/attendance/12", "/attendance"],
    ["/attendance/report", "/attendance"],
    ["/duties", null],
    ["/duties/draft", null],
    ["/duties/archive", null],
    ["/students", "/students"],
    ["/students/12", "/students"],
    ["/students/12/plan", "/students"],
    ["/groups", "/students"],
    ["/clubs/3", "/students"],
    ["/inbox", null],
    ["/admin", null],
  ] as const;

  it.each(STAFF_PATHS)("shows the same five staff tabs on %s, with %s current", (path, current) => {
    const state = nav("staff", path, { grants: ["rollCallTaker"], isAdmin: path === "/admin" });
    expect(tabs(state)).toEqual(STAFF_TABS);
    expect(state.tabBar.filter((t) => t.current).map((t) => t.href)).toEqual(current ? [current] : []);
  });

  it.each([
    ["/me", [], "/me"],
    ["/me/week", [], "/me/week"],
    ["/me/week/uni-plan", [], "/me/week"],
    ["/me/duties", [], "/me/duties"],
    ["/me/attendance", [], "/me/attendance"],
    ["/me/inbox", [], null],
    ["/attendance/12", ["rollCallTaker"], null],
    ["/me/week", ["rollCallTaker"], "/me/week"],
  ] as const)("shows the same five student tabs on %s with grants %j, %s current", (path, grants, current) => {
    const state = nav("student", path, { grants: [...grants] });
    expect(tabs(state)).toEqual(STUDENT_TABS);
    expect(state.tabBar.filter((t) => t.current).map((t) => t.href)).toEqual(current ? [current] : []);
  });

  it("dots Home when anything is unread, and an area's tab when the area has a non-zero badge", () => {
    const dots = (state: ReturnType<typeof nav>) => state.tabBar.filter((t) => t.dot).map((t) => t.key);
    expect(dots(nav("staff", "/board"))).toEqual([]);
    expect(dots(nav("staff", "/board", { unread: 2 }))).toEqual(["home"]);

    const counts = {
      schedules: { "/submissions": { n: 2, label: "2 pending" }, "/exceptions": { n: 0, label: "ignored" } },
      attendance: { "/attendance": { n: 1, label: "1 open" } },
      duties: { "/duties": { n: 3, label: "3 unassigned" } },
    };
    // Duties has no tab: its gaps wait on Home's needs-attention row.
    expect(dots(nav("staff", "/students", { counts, unread: 1 }))).toEqual(["home", "board", "attendance"]);
    expect(dots(nav("staff", "/students", { counts: { schedules: {} } }))).toEqual([]);
    expect(dots(nav("student", "/me", { counts: { duties: { "/me/duties": { n: 1, label: "1 change" } } } }))).toEqual(["duties"]);
  });

  it("names every tab and gives each an icon", () => {
    for (const state of [nav("staff", "/home"), nav("student", "/me")]) {
      for (const t of state.tabBar) expect(t.coreIcon ?? t.icon, t.key).toBeTruthy();
    }
  });
});

describe("Area tab rows", () => {
  const row = (shell: Shell, path: string) => nav(shell, path).areaTabs?.items.map((i) => [i.href, i.current]) ?? null;

  it("gives staff no tab row on any page: an area's pages link onward through summary cards", () => {
    for (const path of ["/home", "/board", "/exceptions", "/attendance/report", "/duties/draft", "/clubs", "/students/12"]) {
      expect(nav("staff", path).areaTabs, path).toBeNull();
    }
  });

  it("makes the Uni plan a tab of My week for a Student account", () => {
    expect(row("student", "/me/week")).toEqual([["/me/week", true], ["/me/week/uni-plan", false]]);
    expect(row("student", "/me/week/uni-plan")).toEqual([["/me/week", false], ["/me/week/uni-plan", true]]);
    expect(row("student", "/me/week/uni-plan/edit")).toBeNull();
    for (const path of ["/me", "/me/duties", "/me/attendance"]) expect(row("student", path), path).toBeNull();
  });
});


describe("registry composition", () => {
  it("collects each optional contribution from the Modules that have it, in registry order", () => {
    const ids = (entries: readonly { module: { id: string } }[]) => entries.map((e) => e.module.id);
    const having = (hook: "studentBadges" | "groupSummaries" | "groupNextSessions" | "attention") => registry.filter((e) => e[hook]).map((e) => e.manifest.id);
    expect({
      settingsSections: ids(settingsSections),
      groupPanels: ids(groupPanels),
      studentPanels: ids(studentPanels),
      studentBadges: having("studentBadges"),
      groupSummaries: having("groupSummaries"),
      groupNextSessions: having("groupNextSessions"),
      attention: having("attention"),
    }).toEqual({
      settingsSections: ["schedules", "attendance", "duties"],
      groupPanels: ["schedules"],
      studentPanels: ["schedules", "attendance", "duties"],
      studentBadges: ["schedules"],
      groupSummaries: ["schedules"],
      groupNextSessions: ["schedules"],
      attention: ["schedules", "attendance", "duties"],
    });
  });

  it("lets Modules add searchable pages: Administration's sections and other names for a page", () => {
    expect(manifests.flatMap((m) => (m.searchPages ?? []).map((p) => [m.id, p.href, p.label]))).toEqual([
      ["schedules", "/administration/schedules#holidays", "settings.holidays"],
      ["schedules", "/administration/schedules#locations", "nav.locations"],
      ["duties", "/duties", "duties.nav.dutyPlan"],
      ["duties", "/administration/duties#types", "duties.settings.types"],
    ]);
  });

  it("lists Administration's categories: General, one per Module with settings in registry order, Users for admins only", () => {
    const general = [
      ["general", "settings.general"],
      ["schedules", "nav.schedules"],
      ["attendance", "attendance.name"],
      ["duties", "duties.name"],
    ];
    const rows = (isAdmin: boolean) => administrationCategories(isAdmin).map((c) => [c.id, c.label]);
    expect(rows(false)).toEqual(general);
    expect(rows(true)).toEqual([...general, ["users", "admin.title"]]);
  });
});

describe("attention", () => {
  const item = (id: string, href: string, count: number) => ({ id, label: `${count} ${id}`, href, count });
  const i18n = createI18n(localeSettings("en"), en);
  const supabase = {} as Parameters<typeof attentionByModule>[1];

  it("reads each Module's items in Module order, logging and leaving out a Module that throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const entries = [
        { manifest: manifests[0], attention: async () => [item("waiting", "/submissions", 2)] },
        { manifest: manifests[1], attention: async () => Promise.reject(new Error("db down")) },
        { manifest: manifests[2] },
      ];

      expect(await attentionByModule(entries, supabase, i18n)).toEqual([
        [manifests[0].id, [item("waiting", "/submissions", 2)]],
        [manifests[1].id, []],
        [manifests[2].id, []],
      ]);
      expect(errSpy).toHaveBeenCalledOnce();
    } finally {
      errSpy.mockRestore();
    }
  });

  it("turns the items into navigation badges: per Module, keyed by href, zero counts left out", () => {
    expect(
      navCounts([
        ["schedules", [item("waiting", "/submissions", 2), item("idle", "/exceptions", 0)]],
        ["attendance", [item("open", "/attendance", 0)]],
        ["duties", [item("gaps", "/duties", 3)]],
      ]),
    ).toEqual({
      schedules: { "/submissions": { n: 2, label: "2 waiting" } },
      duties: { "/duties": { n: 3, label: "3 gaps" } },
    });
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

describe("firstModuleValue", () => {
  it("keeps each id's value from the first Module that has one, past a failing Module", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const entries = [
        {
          manifest: manifests[0],
          read: async (): Promise<Map<number, string>> => {
            throw new Error("db down");
          },
        },
        { manifest: manifests[1], read: async () => new Map([[1, "Mon 18:00"]]) },
        {
          manifest: manifests[2],
          read: async () =>
            new Map([
              [1, "Tue 09:00"],
              [2, "Wed 10:00"],
            ]),
        },
      ];

      const first = await firstModuleValue(entries, "Group next sessions", [1, 2], (e) => e.read());

      expect(first).toEqual(
        new Map([
          [1, "Mon 18:00"],
          [2, "Wed 10:00"],
        ]),
      );
      expect(errSpy).toHaveBeenCalledOnce();
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe("notifications", () => {
  it("registers Core's and each Module's kinds per shell, push on by default, grouped in registry order", () => {
    const kinds = (shell: Shell) => notifications.forShell(shell).map((k) => [`${k.module}:${k.id}`, k.pushEnabled]);
    const groups = (shell: Shell, facilityAdmin = false) =>
      notifications.byModule(shell, { facilityAdmin }).map((g) => [g.id, g.label, g.kinds.map((k) => k.id)]);

    expect({ staff: kinds("staff"), student: kinds("student") }).toEqual({
      staff: [
        ["core:announcement_posted", true],
        ["core:user_waiting", true],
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
    expect({ admin: groups("staff", true), staff: groups("staff"), student: groups("student") }).toEqual({
      admin: [
        ["core", "inbox.coreModule", ["announcement_posted", "user_waiting"]],
        ["schedules", "nav.schedules", ["uni_plan_submission_waiting"]],
      ],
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
