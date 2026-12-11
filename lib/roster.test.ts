// The Roster's client-safe parts (lib/roster.ts): its shortcuts on Home, and what its pages read
// from the URL.
import { describe, expect, it, test } from "vitest";
import { shortcuts } from "@/lib/module-manifest";
import { roster, rosterFlagFilter, studentTab } from "@/lib/roster";
import { studentHref, studentsHref } from "@/lib/routes";

describe("the Roster's shortcuts", () => {
  it("puts Students and Groups on staff Home's Roster tile", () => {
    expect(shortcuts(roster, "staff").map((s) => s.href)).toEqual(["/students", "/groups"]);
  });

  it("has none for a Student account, which has no Roster", () => {
    expect(shortcuts(roster, "student")).toEqual([]);
  });
});

describe("rosterFlagFilter", () => {
  it("reads a roster flag from the URL", () => {
    expect(rosterFlagFilter("noGroup")).toBe("noGroup");
    expect(rosterFlagFilter("noAccount")).toBe("noAccount");
  });

  it("reads anything else as no filter, also a schedule flag from an old link", () => {
    expect(rosterFlagFilter(undefined)).toBeNull();
    expect(rosterFlagFilter("")).toBeNull();
    expect(rosterFlagFilter("toString")).toBeNull();
    expect(rosterFlagFilter("paused")).toBeNull();
    expect(rosterFlagFilter(["noGroup", "noAccount"])).toBeNull();
  });
});

describe("studentTab", () => {
  const panels = ["schedules", "attendance"];

  it("without a tab opens the first Module's tab", () => {
    expect(studentTab(undefined, panels)).toBe("schedules");
  });

  it("opens each known tab: Overview and every Module offering a Student panel", () => {
    expect(studentTab("overview", panels)).toBe("overview");
    expect(studentTab("schedules", panels)).toBe("schedules");
    expect(studentTab("attendance", panels)).toBe("attendance");
  });

  it("opens the default tab for an unknown one", () => {
    expect(studentTab("duties", panels)).toBe("schedules");
    expect(studentTab("", panels)).toBe("schedules");
  });

  it("reads a tab given twice as its first value", () => {
    expect(studentTab(["overview", "attendance"], panels)).toBe("overview");
  });

  it("has only Overview with no Student panels", () => {
    expect(studentTab(undefined, [])).toBe("overview");
    expect(studentTab("schedules", [])).toBe("overview");
  });

  it("can be named in a link to the Student page", () => {
    expect(studentHref("k9x2m8")).toBe("/students/k9x2m8");
    expect(studentHref("k9x2m8", { tab: "schedules" })).toBe("/students/k9x2m8?tab=schedules");
  });
});

describe("studentsHref", () => {
  test.each([
    [{ group: null, attention: null }, "/students"],
    [{ group: "g7x2m8", attention: null }, "/students?group=g7x2m8"],
    [{ group: null, attention: "noGroup" }, "/students?attention=noGroup"],
    [{ group: "g7x2m8", attention: "noAccount" }, "/students?group=g7x2m8&attention=noAccount"],
  ])("builds %j -> %s", (input, expected) => {
    expect(studentsHref(input)).toBe(expected);
  });
});
