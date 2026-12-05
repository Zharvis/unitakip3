import { describe, expect, it } from "vitest";
import { countRosterFlags, rosterFlagFilter, rosterFlags, type RosterFlagStudent } from "@/lib/roster-attention";

/** An active Student with nothing missing: a Group and a Student account. */
const complete: RosterFlagStudent = { isActive: true, groupKinds: ["group"], hasAccount: true };

const flags = (s: Partial<RosterFlagStudent>) => [...rosterFlags({ ...complete, ...s })].sort();

describe("rosterFlags", () => {
  it("flags nothing for an active Student with a Group and a Student account", () => {
    expect(flags({})).toEqual([]);
  });

  it("flags a Student in no Group, even when they are in Clubs", () => {
    expect(flags({ groupKinds: [] })).toEqual(["noGroup"]);
    expect(flags({ groupKinds: ["club", "club"] })).toEqual(["noGroup"]);
    expect(flags({ groupKinds: ["club", "group"] })).toEqual([]);
  });

  it("flags a Student without a linked Student account", () => {
    expect(flags({ hasAccount: false })).toEqual(["noAccount"]);
  });

  it("combines both flags", () => {
    expect(flags({ groupKinds: [], hasAccount: false })).toEqual(["noAccount", "noGroup"]);
  });

  it("flags nothing for an inactive Student, whatever is missing", () => {
    expect(flags({ isActive: false, groupKinds: [], hasAccount: false })).toEqual([]);
  });
});

describe("countRosterFlags", () => {
  it("counts the Students with each flag, zero for a flag nobody has", () => {
    const students = [
      { ...complete, groupKinds: [] },
      { ...complete, groupKinds: ["club" as const] },
      { ...complete, isActive: false, groupKinds: [], hasAccount: false },
      complete,
    ];
    expect(countRosterFlags(students.map(rosterFlags))).toEqual({ noGroup: 2, noAccount: 0 });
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
