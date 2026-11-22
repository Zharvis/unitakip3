import { describe, expect, it } from "vitest";
import { isGroupKind, kindSections } from "@/lib/group-kind";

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
