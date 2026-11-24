// The Module registry's contract (ADR 0004), against the real registry and manifests: which Module
// a page belongs to, what the guide lists there, and which Modules have a Settings section.
import { describe, expect, it } from "vitest";
import { guideSections, landingPath, manifests, moduleAt, settingsSections } from "@/modules/registry";
import { isCurrent, shortcuts } from "@/lib/module-manifest";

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

  it("finds no Module on a Core page", () => {
    for (const path of ["/", "/home", "/me", "/history", "/settings", "/admin", "/waiting", "/login"]) {
      expect(moduleAt(path), path).toBeNull();
    }
  });

  it("matches a prefix as a whole path segment", () => {
    expect(moduleAt("/boards")).toBeNull();
    expect(moduleAt("/students-old")).toBeNull();
    expect(moduleAt("/me/weekly")).toBeNull();
    expect(moduleAt("/history/board")).toBeNull();
    expect(moduleAt("/attendances")).toBeNull();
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

  it("marks only the Report as current on the report, and Roll calls on the overview", () => {
    const current = (path: string) => guideSections("staff", path).filter((s) => isCurrent(path, s)).map((s) => s.href);
    expect(current("/attendance/report")).toEqual(["/attendance/report"]);
    expect(current("/attendance")).toEqual(["/attendance"]);
  });

  it("lists one link per Module, to its first section, on a Core page", () => {
    expect(guideSections("staff", "/history")).toEqual([
      expect.objectContaining({ href: "/board", label: "nav.schedules", module: "schedules" }),
      expect.objectContaining({ href: "/attendance", label: "attendance.name", module: "attendance" }),
    ]);
  });

  it("lists My week and the Uni plan for a Student account", () => {
    expect(hrefs("student", "/me/week")).toEqual(["/me/week", "/me/week/uni-plan"]);
    expect(hrefs("student", "/me/week/uni-plan/edit")).toEqual(["/me/week", "/me/week/uni-plan"]);
  });

  it("lists one link per Module on a Student account's Home, and none to Attendance", () => {
    expect(guideSections("student", "/me")).toEqual([
      expect.objectContaining({ href: "/me/week", label: "nav.schedules", module: "schedules" }),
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

describe("settingsSections", () => {
  it("gives Settings one section per Module that has settings, in registry order", () => {
    expect(settingsSections.map((s) => s.module)).toEqual([
      expect.objectContaining({ id: "schedules", name: "nav.schedules" }),
      expect.objectContaining({ id: "attendance", name: "attendance.name" }),
    ]);
  });
});
