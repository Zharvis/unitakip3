import { describe, expect, it } from "vitest";
import { groupOf } from "@/lib/groups";

describe("groupOf", () => {
  it.each([
    [
      [
        { group_id: 4, group_kind: "club" },
        { group_id: 7, group_kind: "group" },
        { group_id: 9, group_kind: "club" },
      ],
      7,
    ],
    [[{ group_id: 4, group_kind: "club" }], null],
    [[], null],
  ] as const)("of %j is %j: the Group, whatever Clubs come before it", (memberships, group) => {
    expect(groupOf(memberships)).toBe(group);
  });
});
