import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import { membershipChange } from "@/lib/membership";

// The student page saves Groups and Clubs in separate sections. Each section offers only its own
// kind, so saving one must leave the student's memberships of the other kind alone.
describe("membershipChange", () => {
  it("adds what was checked and removes what was unchecked", () => {
    expect(membershipChange({ offered: [1, 2, 3], have: [1, 2], wanted: [2, 3] })).toEqual({ add: [3], remove: [1] });
  });

  it("keeps memberships the section doesn't offer", () => {
    // 7 and 8 are Clubs; the Groups section offers 1 and 2.
    expect(membershipChange({ offered: [1, 2], have: [1, 7, 8], wanted: [] })).toEqual({ add: [], remove: [1] });
  });

  it("rejects an id the section doesn't offer", () => {
    expect(() => membershipChange({ offered: [1, 2], have: [], wanted: [7] })).toThrow(UserError);
  });

  it("changes nothing when the checked set is unchanged", () => {
    expect(membershipChange({ offered: [1, 2], have: [2, 9], wanted: [2] })).toEqual({ add: [], remove: [] });
  });
});
