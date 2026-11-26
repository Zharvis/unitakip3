// The Module registry's contract (ADR 0004), against the real registry and manifests: which Module
// a page belongs to, what the guide lists there, and which Modules have a Settings section.
import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { guideSections, landingPath, manifests, moduleAt, notifications, settingsSections } from "@/modules/registry";
import { currentSection, shortcuts } from "@/lib/module-manifest";

const hrefs = (shell: "staff" | "student", path: string) => guideSections(shell, path).map((s) => s.href);

describe("landingPath", () => {
  it("opens the Live board for staff and admins", () => {
    expect(landingPath({ role: "staff", studentId: null })).toBe("/board");
    expect(landingPath({ role: "admin", studentId: null })).toBe("/board");
  });

  it("opens My week for a linked Student account", () => {
    expect(landingPath({ role: "student", studentId: 7 })).toBe("/me/week");
  });

  it("keeps everyone else in the waiting room", () => {
    expect(landingPath({ role: "pending", studentId: null })).toBe("/waiting");
    expect(landingPath({ role: "student", studentId: null })).toBe("/waiting");
  });
});

describe("moduleAt", () => {
  it("finds Schedules on its pages and below them", () => {
    for (const path of ["/board", "/students", "/students/12", "/students/12/plan", "/groups/3/plan", "/clubs/4", "/exceptions", "/locations", "/submissions/9", "/me/week", "/me/week/uni-plan", "/me/week/uni-plan/edit"]) {
      expect(moduleAt(path)?.id, path).toBe("schedules");
    }
  });

  it("finds Attendance on its pages and below them", () => {
    for (const path of ["/attendance", "/attendance/new", "/attendance/12", "/attendance/students/4", "/attendance/report"]) {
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

describe("guideSections", () => {
  it("lists Schedules' daily sections for staff inside Schedules", () => {
    expect(hrefs("staff", "/board")).toEqual(["/board", "/exceptions", "/students", "/groups", "/clubs"]);
    expect(hrefs("staff", "/students/12/plan")).toEqual(["/board", "/exceptions", "/students", "/groups", "/clubs"]);
  });

  it("lists Attendance's Roll calls and Report for staff inside Attendance", () => {
    expect(hrefs("staff", "/attendance")).toEqual(["/attendance", "/attendance/report"]);
    expect(hrefs("staff", "/attendance/12")).toEqual(["/attendance", "/attendance/report"]);
    expect(hrefs("staff", "/attendance/report")).toEqual(["/attendance", "/attendance/report"]);
  });

  describe("the current row: the one whose href is the longest prefix of the page", () => {
    const current = (shell: "staff" | "student", path: string) => currentSection(path, guideSections(shell, path));

    it("is the Report on the report, and Roll calls on every other Attendance page", () => {
      expect(current("staff", "/attendance/report")).toBe("/attendance/report");
      for (const path of ["/attendance", "/attendance/new", "/attendance/12", "/attendance/students/5"]) {
        expect(current("staff", path), path).toBe("/attendance");
      }
    });

    it("is Schedules' section at it or below it", () => {
      expect(current("staff", "/board")).toBe("/board");
      expect(current("staff", "/students/12/plan")).toBe("/students");
      expect(current("staff", "/groups/3")).toBe("/groups");
      expect(current("student", "/me/week")).toBe("/me/week");
      expect(current("student", "/me/week/uni-plan")).toBe("/me/week/uni-plan");
      expect(current("student", "/me/week/uni-plan/edit")).toBe("/me/week/uni-plan");
    });

    it("is Archive on /duties/archive, and Duties on every other Duties page", () => {
      expect(current("staff", "/duties/archive")).toBe("/duties/archive");
      for (const path of ["/duties", "/duties/draft", "/duties/12"]) {
        expect(current("staff", path), path).toBe("/duties");
      }
    });

    it("is none on a Core page, a prefix of a segment, or before the path is known", () => {
      expect(current("staff", "/history")).toBeNull();
      expect(currentSection("/boards", guideSections("staff", "/board"))).toBeNull();
      expect(currentSection(undefined, guideSections("staff", "/board"))).toBeNull();
    });
  });

  it("lists Duties and Archive for staff inside Duties", () => {
    expect(hrefs("staff", "/duties")).toEqual(["/duties", "/duties/archive"]);
    expect(hrefs("staff", "/duties/draft")).toEqual(["/duties", "/duties/archive"]);
    expect(hrefs("staff", "/duties/archive")).toEqual(["/duties", "/duties/archive"]);
    expect(hrefs("staff", "/duties/12")).toEqual(["/duties", "/duties/archive"]);
  });

  it("lists one link per Module, to its first section, on a Core page", () => {
    expect(guideSections("staff", "/history")).toEqual([
      expect.objectContaining({ href: "/board", label: "nav.schedules", module: "schedules" }),
      expect.objectContaining({ href: "/attendance", label: "attendance.name", module: "attendance" }),
      expect.objectContaining({ href: "/duties", label: "duties.name", module: "duties" }),
    ]);
  });

  it("lists My week and the Uni plan for a Student account", () => {
    expect(hrefs("student", "/me/week")).toEqual(["/me/week", "/me/week/uni-plan"]);
    expect(hrefs("student", "/me/week/uni-plan/edit")).toEqual(["/me/week", "/me/week/uni-plan"]);
  });

  it("lists My duties for a Student account inside Duties", () => {
    expect(hrefs("student", "/me/duties")).toEqual(["/me/duties"]);
    expect(currentSection("/me/duties", guideSections("student", "/me/duties"))).toBe("/me/duties");
  });

  it("lists one link per Module on a Student account's Home, and none to Attendance", () => {
    expect(guideSections("student", "/me")).toEqual([
      expect.objectContaining({ href: "/me/week", label: "nav.schedules", module: "schedules" }),
      expect.objectContaining({ href: "/me/duties", label: "duties.name", module: "duties" }),
    ]);
  });
});

describe("shortcuts", () => {
  const schedules = manifests.find((m) => m.id === "schedules")!;
  const of = (shell: "staff" | "student") => shortcuts(schedules, shell).map((s) => s.href);

  it("puts the Board, Exceptions and Students on staff Home's Schedules tile", () => {
    expect(of("staff")).toEqual(["/board", "/exceptions", "/students"]);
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
