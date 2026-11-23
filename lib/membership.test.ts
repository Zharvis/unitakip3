import { describe, expect, it } from "vitest";
import { groupOf } from "@/lib/membership";

describe("groupOf", () => {
  it("is the student's Group, whatever Clubs come before it", () => {
    expect(
      groupOf([
        { group_id: 4, group_kind: "club" },
        { group_id: 7, group_kind: "group" },
        { group_id: 9, group_kind: "club" },
      ]),
    ).toBe(7);
  });

  it("is null when the student is only in Clubs, or in nothing", () => {
    expect(groupOf([{ group_id: 4, group_kind: "club" }])).toBeNull();
    expect(groupOf([])).toBeNull();
  });
});
