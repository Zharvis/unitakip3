// The Module registry's contract (ADR 0004), against the real registry and manifests: which Module
// a page belongs to, what the guide lists there, and which Modules have a Settings section.
import { describe, expect, it } from "vitest";
import { guideSections, moduleAt, settingsSections } from "@/modules/registry";

const hrefs = (shell: "staff" | "student", path: string) => guideSections(shell, path).map((s) => s.href);

describe("moduleAt", () => {
  it("finds Schedules on its pages and below them", () => {
    for (const path of ["/board", "/students", "/students/12", "/students/12/plan", "/groups/3/plan", "/clubs/4", "/exceptions", "/locations", "/submissions/9", "/my-week", "/my-week/uni-plan"]) {
      expect(moduleAt(path)?.id, path).toBe("schedules");
    }
  });

  it("finds no Module on a Core page", () => {
    for (const path of ["/", "/history", "/settings", "/admin", "/waiting", "/login"]) {
      expect(moduleAt(path), path).toBeNull();
    }
  });

  it("matches a prefix as a whole path segment", () => {
    expect(moduleAt("/boards")).toBeNull();
    expect(moduleAt("/students-old")).toBeNull();
    expect(moduleAt("/my-weekly")).toBeNull();
    expect(moduleAt("/history/board")).toBeNull();
  });
});

describe("guideSections", () => {
  it("lists Schedules' daily sections for staff inside Schedules", () => {
    expect(hrefs("staff", "/board")).toEqual(["/board", "/exceptions", "/students", "/groups", "/clubs"]);
    expect(hrefs("staff", "/students/12/plan")).toEqual(["/board", "/exceptions", "/students", "/groups", "/clubs"]);
  });

  it("lists one link per Module, to its first section, on a Core page", () => {
    expect(guideSections("staff", "/history")).toEqual([
      expect.objectContaining({ href: "/board", label: "nav.schedules", module: "schedules" }),
    ]);
  });

  it("lists My week and the Uni plan for a Student account", () => {
    expect(hrefs("student", "/my-week")).toEqual(["/my-week", "/my-week/uni-plan"]);
    expect(hrefs("student", "/my-week/uni-plan/edit")).toEqual(["/my-week", "/my-week/uni-plan"]);
  });
});

describe("settingsSections", () => {
  it("gives Settings one section per Module that has settings, in registry order", () => {
    expect(settingsSections.map((s) => s.module)).toEqual([
      expect.objectContaining({ id: "schedules", name: "nav.schedules" }),
    ]);
  });
});
