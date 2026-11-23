import { describe, expect, it } from "vitest";
import { groupFilter, isGroupKind, kindSections } from "@/lib/group-kind";

const STUDY = { id: 1, name: "Study hall", kind: "group" as const };
const FOOTBALL = { id: 2, name: "Football", kind: "club" as const };
const CHESS = { id: 3, name: "Chess", kind: "club" as const };

describe("kindSections", () => {
  it("splits Groups and Clubs into labelled sections, Groups first, keeping the given order", () => {
    expect(kindSections([FOOTBALL, STUDY, CHESS])).toEqual([
      { kind: "group", label: "groups.title", items: [STUDY] },
      { kind: "club", label: "clubs.title", items: [FOOTBALL, CHESS] },
    ]);
  });

  it("keeps a kind with no items as an empty section", () => {
    expect(kindSections([STUDY])).toEqual([
      { kind: "group", label: "groups.title", items: [STUDY] },
      { kind: "club", label: "clubs.title", items: [] },
    ]);
  });
});

describe("isGroupKind", () => {
  it("accepts the two kinds and nothing else", () => {
    expect(["group", "club", "Group", "toString", "", null, 1].map(isGroupKind)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("groupFilter", () => {
  const groups = [STUDY, FOOTBALL];

  it("is the Group or Club the URL's `group` names", () => {
    expect(groupFilter("1", groups)).toBe(1);
    expect(groupFilter(["2", "1"], groups)).toBe(2);
  });

  it("is none for a missing or malformed id, or one that no longer exists (an old bookmark)", () => {
    for (const value of [undefined, "", "x", "0", "-1", "1.5", [], "3"]) expect(groupFilter(value, groups), String(value)).toBeNull();
  });
});
