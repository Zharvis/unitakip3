import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import { MAX_ROLE_CHANGES, parseRoleChanges, suggestStudentLinks, type MatchAccount } from "@/lib/users";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const ACTOR = "33333333-3333-4333-8333-333333333333";

const students = [
  { id: 1, first: "Elif", last: "Kaya" },
  { id: 2, first: "Mehmet", last: "Kaya" },
  { id: 3, first: "Işık", last: "Yılmaz" },
  { id: 4, first: "Can", last: "Arslan" },
];
const account = (id: string, fullName: string | null, email: string): MatchAccount => ({ id, fullName, email });

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

describe("suggestStudentLinks", () => {
  it("matches a Google name to the Student, ignoring accents, case and word order", () => {
    const got = suggestStudentLinks([account("a", "ISIK YILMAZ", "x@gmail.com"), account("b", "Kaya Elif", "y@gmail.com")], students);
    expect(got.get("a")).toBe(3);
    expect(got.get("b")).toBe(1);
  });

  it("matches an email that spells first and last name, with digits and dots", () => {
    const got = suggestStudentLinks([account("a", null, "mehmet.kaya.2007@gmail.com"), account("b", "", "arslan_can@okul.edu.tr")], students);
    expect(got.get("a")).toBe(2);
    expect(got.get("b")).toBe(4);
  });

  it("does not guess from a surname alone", () => {
    expect(suggestStudentLinks([account("a", "Ahmet Kaya", "ahmet.kaya@gmail.com")], students).size).toBe(0);
  });

  it("drops a Student two accounts both match", () => {
    const got = suggestStudentLinks([account("a", "Elif Kaya", "e1@gmail.com"), account("b", null, "elifkaya@gmail.com")], students);
    expect(got.size).toBe(0);
  });

  it("drops an account that matches two Students", () => {
    const twins = [...students, { id: 5, first: "Elif", last: "Kaya" }];
    expect(suggestStudentLinks([account("a", "Elif Kaya", "x@gmail.com")], twins).size).toBe(0);
  });
});

describe("parseRoleChanges", () => {
  it("parses valid role changes and clears studentId for non-student roles", () => {
    expect(
      parseRoleChanges(
        [
          { id: U1, role: "staff", studentId: 99 },
          { id: U2, role: "student", studentId: 7 },
        ],
        ACTOR,
      ),
    ).toEqual([
      { id: U1, role: "staff", studentId: null },
      { id: U2, role: "student", studentId: 7 },
    ]);
  });

  it("rejects non-arrays, empty batches, and batches above MAX_ROLE_CHANGES", () => {
    expect(() => parseRoleChanges(null)).toThrow(failsWith("errors.invalidSelection"));
    expect(() => parseRoleChanges([])).toThrow(failsWith("errors.invalidSelection"));
    const tooMany = Array.from({ length: MAX_ROLE_CHANGES + 1 }, () => ({ id: U1, role: "staff", studentId: null }));
    expect(() => parseRoleChanges(tooMany)).toThrow(failsWith("errors.invalidSelection"));
  });

  it("rejects malformed entries, bad UUIDs, unknown roles, and system_admin", () => {
    expect(() => parseRoleChanges([null])).toThrow(failsWith("errors.invalidRole"));
    expect(() => parseRoleChanges([{ id: "not-a-uuid", role: "staff", studentId: null }])).toThrow(failsWith("errors.invalidRole"));
    expect(() => parseRoleChanges([{ id: U1, role: "owner", studentId: null }])).toThrow(failsWith("errors.invalidRole"));
    expect(() => parseRoleChanges([{ id: U1, role: "system_admin", studentId: null }])).toThrow(failsWith("errors.invalidRole"));
  });

  it("requires a valid positive integer studentId for the student role", () => {
    expect(() => parseRoleChanges([{ id: U1, role: "student", studentId: null }])).toThrow(failsWith("errors.pickStudent"));
    expect(() => parseRoleChanges([{ id: U1, role: "student", studentId: undefined }])).toThrow(failsWith("errors.pickStudent"));
    expect(() => parseRoleChanges([{ id: U1, role: "student", studentId: 0 }])).toThrow(failsWith("errors.invalidSelection"));
    expect(() => parseRoleChanges([{ id: U1, role: "student", studentId: "7" }])).toThrow(failsWith("errors.invalidSelection"));
  });

  it("takes a Guest's Modules, once each, from those that support Guests", () => {
    const guest = (modules: unknown) => [{ id: U1, role: "guest", studentId: 7, modules }];
    expect(parseRoleChanges(guest(["laundry", "laundry"]), ACTOR, ["laundry"])).toEqual([
      { id: U1, role: "guest", studentId: null, modules: ["laundry"] },
    ]);
    // Only an explicit `true` restores a Guest without Modules.
    expect(parseRoleChanges([{ ...guest([])[0], restore: true }], ACTOR, ["laundry"])).toEqual([
      { id: U1, role: "guest", studentId: null, modules: [], restore: true },
    ]);
    expect(parseRoleChanges([{ ...guest([])[0], restore: "yes" }], ACTOR, ["laundry"])).toEqual([
      { id: U1, role: "guest", studentId: null, modules: [] },
    ]);
    expect(() => parseRoleChanges(guest(["laundry"]), ACTOR)).toThrow(failsWith("errors.moduleNotForGuests"));
    expect(() => parseRoleChanges(guest(undefined), ACTOR, ["laundry"])).toThrow(failsWith("errors.pickGuestModule"));
  });

  it("blocks removing the actor's own admin role while allowing keeping facility_admin", () => {
    expect(() => parseRoleChanges([{ id: U1, role: "pending", studentId: null }], U1)).toThrow(failsWith("errors.ownAdminRole"));
    expect(parseRoleChanges([{ id: U1, role: "facility_admin", studentId: null }], U1)).toEqual([
      { id: U1, role: "facility_admin", studentId: null },
    ]);
  });
});
