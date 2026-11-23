// The membership module (lib/membership.ts) through its interface, against the local stack, signed
// in as staff and as a Student account. The kind rules themselves are covered by the SQL tests
// (supabase/tests/one_group.test.sql, clubs.test.sql); these cover what the module adds: counts,
// the translated errors, and that a failure changes nothing.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import * as membership from "@/lib/membership";

const fx = setupFixtures();

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

/** The ids of the student's Groups and Clubs, sorted. */
async function membershipsOf(studentId: number) {
  const { data } = await fx.db.from("group_members").select("group_id").eq("student_id", studentId);
  return (data ?? []).map((m) => m.group_id).sort((a, b) => a - b);
}

const sorted = (...ids: number[]) => [...ids].sort((a, b) => a - b);

/** Rejects with the UserError for `key`. */
const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

describe("join", () => {
  test("joining a Group moves the students out of their old one and keeps their Clubs", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const hallA = await fx.group("Study hall A", [ada.id]);
    const hallB = await fx.group("Study hall B");
    const chess = await fx.club("Chess", [ada.id]);

    expect(await membership.join(staff, hallB, [ada.id, ben.id])).toBe(2);
    expect(await membership.join(staff, hallB, [ada.id, ben.id])).toBe(0);

    expect(await membershipsOf(ada.id)).toEqual(sorted(hallB.id, chess.id));
    expect(await membershipsOf(ben.id)).toEqual([hallB.id]);
    expect(await membershipsOf(ada.id)).not.toContain(hallA.id);
  });

  test("a failed move into a Group moves nobody", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hallA = await fx.group("Study hall A", [ada.id]);
    const hallB = await fx.group("Study hall B");
    const gone = await fx.student({ firstName: "Gone" });
    await fx.db.from("students").delete().eq("id", gone.id);

    await expect(membership.join(staff, hallB, [ada.id, gone.id])).rejects.toEqual(failsWith("errors.invalidSelection"));

    expect(await membershipsOf(ada.id)).toEqual([hallA.id]);
  });

  test("joining a Club adds to the student's Clubs and leaves their Group", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.group("Study hall", [ada.id]);
    const chess = await fx.club("Chess", [ada.id]);
    const choir = await fx.club("Choir");

    expect(await membership.join(staff, choir, [ada.id])).toBe(1);
    expect(await membership.join(staff, chess, [ada.id])).toBe(0);

    expect(await membershipsOf(ada.id)).toEqual(sorted(hall.id, chess.id, choir.id));
  });
});

describe("leave", () => {
  test("removes the members and counts only those who were in it", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const chess = await fx.club("Chess", [ada.id]);

    expect(await membership.leave(staff, chess.id, [ada.id, ben.id])).toBe(1);

    expect(await membershipsOf(ada.id)).toEqual([]);
  });
});

describe("setGroup", () => {
  test("moves the student, then clears their Group, leaving their Clubs", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hallA = await fx.group("Study hall A", [ada.id]);
    const hallB = await fx.group("Study hall B");
    const chess = await fx.club("Chess", [ada.id]);

    expect(await membership.setGroup(staff, ada.id, hallB.id)).toBe(1);
    expect(await membership.setGroup(staff, ada.id, hallB.id)).toBe(0);
    expect(await membershipsOf(ada.id)).toEqual(sorted(hallB.id, chess.id));
    expect(await membershipsOf(ada.id)).not.toContain(hallA.id);

    expect(await membership.setGroup(staff, ada.id, null)).toBe(1);
    expect(await membershipsOf(ada.id)).toEqual([chess.id]);
  });

  test("a Club isn't a Group", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const chess = await fx.club("Chess");

    await expect(membership.setGroup(staff, ada.id, chess.id)).rejects.toEqual(failsWith("errors.invalidGroup"));
  });
});

describe("setClubs", () => {
  test("sets exactly the Clubs and leaves the Group", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.group("Study hall", [ada.id]);
    const chess = await fx.club("Chess", [ada.id]);
    const choir = await fx.club("Choir");

    expect(await membership.setClubs(staff, ada.id, [choir.id])).toBe(1);
    expect(await membership.setClubs(staff, ada.id, [choir.id])).toBe(0);

    expect(await membershipsOf(ada.id)).toEqual(sorted(hall.id, choir.id));
    expect(await membershipsOf(ada.id)).not.toContain(chess.id);
  });

  test("a Group isn't a Club, and nothing changes", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.group("Study hall");
    const chess = await fx.club("Chess", [ada.id]);
    const choir = await fx.club("Choir");

    await expect(membership.setClubs(staff, ada.id, [choir.id, hall.id])).rejects.toEqual(failsWith("errors.invalidClub"));

    expect(await membershipsOf(ada.id)).toEqual([chess.id]);
  });
});

describe("a Student account", () => {
  let ada: Awaited<ReturnType<typeof fx.student>>;
  let student: UserClient;

  beforeAll(async () => {
    ada = await fx.student({ firstName: "Ada" });
    student = await signIn(await fx.studentAccount(ada.id));
  });

  test("can't set its Group or Clubs, or join a Club", async () => {
    const hall = await fx.group("Study hall");
    const chess = await fx.club("Chess");

    await expect(membership.setGroup(student, ada.id, hall.id)).rejects.toEqual(failsWith("errors.forbidden"));
    await expect(membership.setClubs(student, ada.id, [chess.id])).rejects.toEqual(failsWith("errors.forbidden"));
    await expect(membership.join(student, chess, [ada.id])).rejects.toEqual(failsWith("errors.forbidden"));

    expect(await membershipsOf(ada.id)).toEqual([]);
  });
});
