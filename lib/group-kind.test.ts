import { describe, expect, it, test } from "vitest";
import { groupFilter, isGroupKind, kindSections } from "@/lib/group-kind";

const STUDY = { id: 1, publicId: "s7x2m8", name: "Study hall", kind: "group" as const };
const FOOTBALL = { id: 2, publicId: "f9p3k2", name: "Football", kind: "club" as const };
const CHESS = { id: 3, publicId: "c4q8n5", name: "Chess", kind: "club" as const };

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

  it("returns the matching Group or Club for the URL's `group` public_id", () => {
    expect(groupFilter(STUDY.publicId, groups)).toBe(STUDY);
    expect(groupFilter([FOOTBALL.publicId, STUDY.publicId], groups)).toBe(FOOTBALL);
  });

  test.each([
    ["undefined", undefined],
    ["empty string", ""],
    ["legacy numeric id", "1"],
    ["uppercase public_id", "S7X2M8"],
    ["disallowed Crockford letter", "i12345"],
    ["too short", "abc12"],
    ["empty array", []],
    ["unknown valid public_id", CHESS.publicId],
  ])("returns null for %s", (_, value) => {
    expect(groupFilter(value, groups)).toBeNull();
  });
});
