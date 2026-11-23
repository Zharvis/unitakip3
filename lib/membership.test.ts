import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import { groupOf, membershipChange } from "@/lib/membership";

// The student page saves its Clubs section as a set of checkboxes (its Group is a separate single
// picker). The section offers only Clubs, so saving it must leave the student's Group alone.
describe("membershipChange", () => {
  it("adds what was checked and removes what was unchecked", () => {
    expect(membershipChange({ offered: [1, 2, 3], have: [1, 2], wanted: [2, 3] })).toEqual({ add: [3], remove: [1] });
  });

  it("keeps memberships the section doesn't offer", () => {
    // 7 is the student's Group; the Clubs section offers 1 and 2.
    expect(membershipChange({ offered: [1, 2], have: [1, 7], wanted: [] })).toEqual({ add: [], remove: [1] });
  });

  it("rejects an id the section doesn't offer as an invalid Club", () => {
    const attempt = () => membershipChange({ offered: [1, 2], have: [], wanted: [7] });
    expect(attempt).toThrow(UserError);
    expect(attempt).toThrow(expect.objectContaining({ key: "errors.invalidClub" }));
  });

  it("changes nothing when the checked set is unchanged", () => {
    expect(membershipChange({ offered: [1, 2], have: [2, 9], wanted: [2] })).toEqual({ add: [], remove: [] });
  });
});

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
