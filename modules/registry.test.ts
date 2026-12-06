// The Module registry's contract (ADR 0004), against the real registry and manifests: which Module
// a page belongs to, what the guide lists there, and which Modules have a Settings section.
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
  it("opens the Live board for staff and admins", () => {
    expect(landingPath({ role: "staff", studentId: null })).toBe("/board");
    expect(landingPath({ role: "admin", studentId: null })).toBe("/board");
  });

  it("opens Home for a linked Student account", () => {
    expect(landingPath({ role: "student", studentId: 7 })).toBe("/me");
  });

  it("keeps everyone else in the waiting room", () => {
    expect(landingPath({ role: "pending", studentId: null })).toBe("/waiting");
    expect(landingPath({ role: "student", studentId: null })).toBe("/waiting");
  });
});

describe("moduleAt", () => {
  it("finds Schedules on its pages and below them", () => {
    for (const path of ["/board", "/exceptions", "/locations", "/submissions/9", "/me/week", "/me/week/uni-plan", "/me/week/uni-plan/edit"]) {
      expect(moduleAt(path)?.id, path).toBe("schedules");
    }
  });

  it("finds Attendance on its pages and below them", () => {
    for (const path of ["/attendance", "/attendance/new", "/attendance/12", "/attendance/students/4", "/attendance/report", "/me/attendance"]) {
      expect(moduleAt(path)?.id, path).toBe("attendance");
    }
  });

  it("finds Duties on its pages and below them", () => {
    for (const path of ["/duties", "/duties/draft", "/duties/archive", "/duties/12", "/me/duties"]) {
      expect(moduleAt(path)?.id, path).toBe("duties");
    }
  });

  it("finds no Module on a Core page", () => {
    for (const path of ["/", "/home", "/me", "/inbox", "/inbox/settings", "/me/inbox", "/me/inbox/settings", "/history", "/settings", "/admin", "/waiting", "/login"]) {
      expect(moduleAt(path), path).toBeNull();
    }
  });

  it("finds no Module on the Roster's pages, the plan editors included (ADR 0011)", () => {
    for (const [path] of ROSTER_PAGES) expect(moduleAt(path), path).toBeNull();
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
    const schedules = nav("staff", "/submissions/7");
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
      ["/duties/archive", true],
    ]);
    for (const path of ["/duties", "/duties/draft", "/duties/12"]) {
      expect(nav("staff", path).sidebarItems.find((i) => i.current)?.href, path).toBe("/duties");
    }

    expect(currentSection("/boards", manifests[0].sections.staff)).toBeNull();
    expect(currentSection(undefined, manifests[0].sections.staff)).toBeNull();
  });

  it("lists Core apps after the Modules in the 9-dot switcher, without Home or Settings, and Admin only for admins", () => {
    expect(nav("staff", "/home").coreItems.map((i) => i.href)).toEqual(["/students", "/history"]);
    expect(nav("staff", "/home", { isAdmin: true }).coreItems.map((i) => i.href)).toEqual(["/students", "/history", "/admin"]);
    // A Student account's drawer already lists everything it may open, so its switcher has no apps.
    expect(nav("student", "/me").coreItems).toEqual([]);
  });

  it("puts the Roster first among the staff switcher's Core apps, current on its pages, and never in a Student account's", () => {
    const first = (path: string) => nav("staff", path).coreItems[0];
    expect(first("/home")).toMatchObject({ key: "roster", href: "/students", label: "nav.roster", current: false, count: null });
    for (const [path] of ROSTER_PAGES) expect(first(path).current, path).toBe(true);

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
    expect(nav("student", "/students").sidebarItems.map((i) => i.href)).toEqual(STUDENT_DRAWER);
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
    expect(studentHome.sidebarItems.map((i) => [i.href, i.current])).toEqual(STUDENT_DRAWER.map((href) => [href, href === "/me"]));
    expect(studentHome.sidebarItems.find((i) => i.href === "/me/inbox")?.count).toEqual({ n: 1, labelKey: "inbox.bellUnread" });

    const studentInbox = nav("student", "/me/inbox/settings");
    expect(studentInbox.home.current).toBe(false);
    expect(studentInbox.sidebarItems.map((i) => [i.href, i.current])).toEqual(
      STUDENT_DRAWER.map((href) => [href, href === "/me/inbox"]),
    );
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
    expect(onSchedules.mobileTabs.map((i) => i.href)).toEqual(onSchedules.sidebarItems.map((i) => i.href));
    expect(onSchedules.overflowTabs).toEqual([]);

    // Elsewhere the categories don't show, and a path that merely starts with "settings" isn't Settings.
    expect(nav("staff", "/history", { settings: settingsCategories }).settingsActive).toBe(false);
    expect(nav("staff", "/settings-old", { settings: settingsCategories }).settingsActive).toBe(false);
    expect(nav("student", "/me/inbox/settings", { settings: settingsCategories }).settingsActive).toBe(false);
  });

  it("fits every Module's sections in the mobile dock, with no overflow", () => {
    const onBoard = nav("staff", "/board");
    expect(onBoard.mobileTabs.map((i) => i.href)).toEqual(["/board", "/exceptions", "/submissions"]);
    expect(onBoard.overflowTabs).toEqual([]);

    const onAttendance = nav("staff", "/attendance");
    expect(onAttendance.mobileTabs.map((i) => i.href)).toEqual(["/attendance", "/attendance/report"]);
    expect(onAttendance.overflowTabs).toEqual([]);
  });

  it("caps the mobile dock at 4 tabs and promotes a current overflow tab into slot 4", () => {
    // No area has more than four tabs today, so Settings stands in with six categories.
    const settings = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, label: "nav.settings", coreIcon: "settings" }) as const);
    const hrefs = (items: { href: string }[]) => items.map((i) => i.href);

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

describe("shortcuts", () => {
  const schedules = manifests.find((m) => m.id === "schedules")!;
  const of = (shell: "staff" | "student") => shortcuts(schedules, shell).map((s) => s.href);

  it("puts the Board, Exceptions and Uni plans on staff Home's Schedules tile", () => {
    expect(of("staff")).toEqual(["/board", "/exceptions", "/submissions"]);
  });

  it("puts My week and the Uni plan on a Student account's Schedules tile", () => {
    expect(of("student")).toEqual(["/me/week", "/me/week/uni-plan"]);
  });
});

describe("Attendance's shortcuts", () => {
  const attendance = manifests.find((m) => m.id === "attendance")!;

  it("puts Roll calls and the Report on staff Home's Attendance tile, and nothing on a Student account's", () => {
    expect(shortcuts(attendance, "staff").map((s) => s.href)).toEqual(["/attendance", "/attendance/report"]);
    expect(shortcuts(attendance, "student")).toEqual([]);
  });
});

describe("A Student account's drawer", () => {
  it("is one flat list on every page, without a Module's name over it", () => {
    for (const path of ["/me", "/me/week", "/me/week/uni-plan", "/me/duties", "/me/attendance", "/me/inbox", "/attendance"]) {
      const state = nav("student", path);
      expect(state.activeModule, path).toBeNull();
      expect(state.sidebarItems.map((i) => i.href), path).toEqual(STUDENT_DRAWER);
    }
  });

  it("marks the page it is on, Home only on Home and My week not on the Uni plan", () => {
    const current = (path: string) => nav("student", path).sidebarItems.filter((i) => i.current).map((i) => i.href);
    expect(current("/me")).toEqual(["/me"]);
    expect(current("/me/week")).toEqual(["/me/week"]);
    expect(current("/me/week/uni-plan/edit")).toEqual(["/me/week/uni-plan"]);
    expect(current("/me/duties")).toEqual(["/me/duties"]);
    expect(current("/me/attendance")).toEqual(["/me/attendance"]);
    expect(current("/me/inbox/settings")).toEqual(["/me/inbox"]);
  });

  it("puts the first four in the mobile dock and the rest in its overflow", () => {
    const state = nav("student", "/me");
    expect(state.mobileTabs.map((i) => i.href)).toEqual(STUDENT_DRAWER.slice(0, 4));
    expect(state.overflowTabs.map((i) => i.href)).toEqual(STUDENT_DRAWER.slice(4));
  });
});

describe("Roll call takers' navigation", () => {
  const attendance = manifests.find((m) => m.id === "attendance")!;

  it("adds Roll calls, not the Report, to the end of a taker's flat drawer", () => {
    const taker = nav("student", "/me/week", { grants: ["rollCallTaker"] });
    expect(taker.sidebarItems.map((i) => i.href)).toEqual([...STUDENT_DRAWER, "/attendance"]);
  });

  it("marks Roll calls on Attendance's pages in a taker's drawer", () => {
    for (const path of ["/attendance", "/attendance/12"]) {
      const taker = nav("student", path, { grants: ["rollCallTaker"] });
      expect(taker.activeModule).toBeNull();
      expect(taker.sidebarItems.filter((i) => i.current).map((i) => i.href)).toEqual(["/attendance"]);
    }
  });

  it("puts Roll calls, not the Report, on a taker's Attendance tile", () => {
    expect(shortcuts(attendance, "student", ["rollCallTaker"]).map((s) => s.href)).toEqual(["/attendance"]);
  });

  it("leaves Roll calls out of a non-taker's drawer", () => {
    expect(nav("student", "/me/week").sidebarItems.map((i) => i.href)).toEqual(STUDENT_DRAWER);
    expect(nav("student", "/me/week", { grants: [] }).sidebarItems.map((i) => i.href)).toEqual(STUDENT_DRAWER);
    expect(shortcuts(attendance, "student")).toEqual([]);
  });

  it("changes nothing for staff, who hold no grant", () => {
    expect(nav("staff", "/attendance", { grants: ["rollCallTaker"] }).sidebarItems.map((i) => i.href)).toEqual([
      "/attendance",
      "/attendance/report",
    ]);
  });
});

describe("Duties' shortcuts", () => {
  const duties = manifests.find((m) => m.id === "duties")!;

  it("puts Duties and Archive on staff Home and My duties on a Student account's Home", () => {
    expect(shortcuts(duties, "staff").map((s) => s.href)).toEqual(["/duties", "/duties/archive"]);
    expect(shortcuts(duties, "student").map((s) => s.href)).toEqual(["/me/duties"]);
  });
});

describe("settingsSections", () => {
  it("gives Settings one section per Module that has settings, in registry order", () => {
    expect(settingsSections.map((s) => s.module)).toEqual([
      expect.objectContaining({ id: "schedules", name: "nav.schedules" }),
      expect.objectContaining({ id: "attendance", name: "attendance.name" }),
      expect.objectContaining({ id: "duties", name: "duties.name" }),
    ]);
  });
});

describe("settingsCategories", () => {
  it("puts General first, then one category per Module with settings, in registry order", () => {
    expect(settingsCategories.map((c) => [c.id, c.label])).toEqual([
      ["general", "settings.general"],
      ["schedules", "nav.schedules"],
      ["attendance", "attendance.name"],
      ["duties", "duties.name"],
    ]);
  });
});

describe("Panels", () => {
  it("gives the Group and Club pages a Group panel from Schedules only, in Module order", () => {
    expect(groupPanels.map((p) => p.module.id)).toEqual(["schedules"]);
  });

  it("gives the Student page a Student panel from Schedules, Attendance and Duties, in Module order", () => {
    expect(studentPanels.map((p) => p.module.id)).toEqual(["schedules", "attendance", "duties"]);
  });
});

describe("Student badges", () => {
  it("come from Schedules only", () => {
    expect(registry.filter((e) => e.studentBadges).map((e) => e.manifest.id)).toEqual(["schedules"]);
  });
});

describe("Group summaries", () => {
  it("come from Schedules only", () => {
    expect(registry.filter((e) => e.groupSummaries).map((e) => e.manifest.id)).toEqual(["schedules"]);
  });

  it("merges summary parts in Module order and skips Modules without a hook", async () => {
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
  const i18n = createI18n(localeSettings("en"), en);

  it("registers Schedules' three Uni plan submission kinds, all with push on by default", () => {
    const schedulesKinds = notifications.all.filter((k) => k.module === "schedules");
    expect(schedulesKinds.map((k) => ({ id: k.id, shell: k.shell, pushEnabled: k.pushEnabled }))).toEqual([
      { id: "uni_plan_submission_waiting", shell: "staff", pushEnabled: true },
      { id: "uni_plan_submission_confirmed", shell: "student", pushEnabled: true },
      { id: "uni_plan_submission_rejected", shell: "student", pushEnabled: true },
    ]);
  });

  it("filters kinds by target shell and groups them by Module", () => {
    expect(notifications.forShell("staff").map((k) => `${k.module}:${k.id}`)).toContain(
      "schedules:uni_plan_submission_waiting",
    );
    expect(notifications.forShell("staff").map((k) => k.id)).not.toContain("uni_plan_submission_confirmed");
    expect(notifications.forShell("staff").map((k) => k.id)).not.toContain("uni_plan_submission_rejected");

    expect(notifications.forShell("student").map((k) => `${k.module}:${k.id}`)).toEqual(
      expect.arrayContaining([
        "schedules:uni_plan_submission_confirmed",
        "schedules:uni_plan_submission_rejected",
      ]),
    );
    expect(notifications.forShell("student").map((k) => k.id)).not.toContain("uni_plan_submission_waiting");

    expect(notifications.byModule("staff")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "schedules",
          label: "nav.schedules",
          kinds: [expect.objectContaining({ id: "uni_plan_submission_waiting" })],
        }),
      ]),
    );
    expect(notifications.byModule("student")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "schedules",
          label: "nav.schedules",
          kinds: [
            expect.objectContaining({ id: "uni_plan_submission_confirmed" }),
            expect.objectContaining({ id: "uni_plan_submission_rejected" }),
          ],
        }),
      ]),
    );
  });

  it("formats inbox copy with params and personal-data-free push copy for all Schedules kinds", () => {
    const waitingInbox = notifications.formatInbox(
      {
        module: "schedules",
        kind: "uni_plan_submission_waiting",
        params: { firstName: "Ada", lastName: "Lovelace" },
      },
      i18n,
    );
    expect(waitingInbox.title).toBeTruthy();
    expect(waitingInbox.body).toContain("Ada Lovelace");

    const waitingPush = notifications.formatPush("schedules", "uni_plan_submission_waiting", i18n);
    expect(waitingPush).not.toBeNull();
    expect(waitingPush!.title).toBeTruthy();
    expect(waitingPush!.body).toBeTruthy();
    expect(`${waitingPush!.title} ${waitingPush!.body}`).not.toContain("Ada");
    expect(`${waitingPush!.title} ${waitingPush!.body}`).not.toContain("Lovelace");

    const confirmedInbox = notifications.formatInbox(
      { module: "schedules", kind: "uni_plan_submission_confirmed", params: {} },
      i18n,
    );
    expect(confirmedInbox.title).toBeTruthy();
    expect(confirmedInbox.body).toBeTruthy();
    const confirmedPush = notifications.formatPush("schedules", "uni_plan_submission_confirmed", i18n);
    expect(confirmedPush?.title).toBeTruthy();
    expect(confirmedPush?.body).toBeTruthy();

    const rejectedWithReason = notifications.formatInbox(
      { module: "schedules", kind: "uni_plan_submission_rejected", params: { hasReason: true } },
      i18n,
    );
    const rejectedWithoutReason = notifications.formatInbox(
      { module: "schedules", kind: "uni_plan_submission_rejected", params: { hasReason: false } },
      i18n,
    );
    expect(rejectedWithReason.title).toBeTruthy();
    expect(rejectedWithReason.body).toBeTruthy();
    expect(rejectedWithoutReason.body).toBeTruthy();
    expect(rejectedWithReason.body).not.toBe(rejectedWithoutReason.body);

    const rejectedPush = notifications.formatPush("schedules", "uni_plan_submission_rejected", i18n);
    expect(rejectedPush?.title).toBeTruthy();
    expect(rejectedPush?.body).toBeTruthy();
  });

  it("registers Core's announcement_posted kind in both shells under General with push on by default", () => {
    expect(notifications.forShell("staff").map((k) => `${k.module}:${k.id}`)).toContain(
      "core:announcement_posted",
    );
    expect(notifications.forShell("student").map((k) => `${k.module}:${k.id}`)).toContain(
      "core:announcement_posted",
    );
    expect(notifications.byModule("staff")[0]).toMatchObject({
      id: "core",
      label: "inbox.coreModule",
      kinds: [expect.objectContaining({ id: "announcement_posted", pushEnabled: true })],
    });
    expect(notifications.byModule("student")[0]).toMatchObject({
      id: "core",
      label: "inbox.coreModule",
      kinds: [expect.objectContaining({ id: "announcement_posted", pushEnabled: true })],
    });

    const push = notifications.formatPush("core", "announcement_posted", i18n);
    expect(push).toEqual({
      title: "New announcement",
      body: "Open your inbox to read it.",
    });
  });

  it("registers Duties' two Student-shell kinds under Duties with push on by default, and hides them from Staff", () => {
    expect(notifications.forShell("staff").some((k) => k.module === "duties")).toBe(false);
    expect(notifications.byModule("staff").some((g) => g.id === "duties")).toBe(false);

    expect(notifications.forShell("student").map((k) => `${k.module}:${k.id}`)).toEqual(
      expect.arrayContaining(["duties:duties_updated", "duties:duties_cleared"]),
    );
    expect(notifications.byModule("student")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "duties",
          label: "duties.name",
          kinds: [
            expect.objectContaining({ id: "duties_updated", pushEnabled: true }),
            expect.objectContaining({ id: "duties_cleared", pushEnabled: true }),
          ],
        }),
      ]),
    );
  });
});
