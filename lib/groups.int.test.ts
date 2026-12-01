// The Group, Club and Membership module (lib/groups.ts) through its interface, against the local
// stack, signed in as admin, staff, and a Student account so RLS applies. The SQL kind rules are
// also covered by supabase/tests/one_group.test.sql and clubs.test.sql; these cover Group/Club
// CRUD, validation, cross-kind isolation, Membership counts, translated errors, and RLS.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueName, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import * as groups from "@/lib/groups";

const fx = setupFixtures();
const madeGroupIds: number[] = [];

let admin: UserClient;
let staff: UserClient;

beforeAll(async () => {
  const [adminUser, staffUser] = await Promise.all([fx.admin(), fx.staff()]);
  [admin, staff] = await Promise.all([signIn(adminUser), signIn(staffUser)]);
});

afterAll(async () => {
  if (madeGroupIds.length > 0) {
    const { error } = await fx.db.from("groups").delete().in("id", madeGroupIds);
    if (error) throw new Error(`Failed to clean up groups: ${error.message}`);
  }
});

/** The ids of the student's Groups and Clubs, sorted. */
async function membershipsOf(studentId: number) {
  const { data } = await fx.db.from("group_members").select("group_id").eq("student_id", studentId);
  return (data ?? []).map((m) => m.group_id).sort((a, b) => a - b);
}

const sorted = (...ids: number[]) => [...ids].sort((a, b) => a - b);

/** Rejects with the UserError for `key`. */
const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

describe("Group and Club CRUD", () => {
  test("creates (trimming fields), lists, updates, and removes a Group and a Club", async () => {
    const groupName = uniqueName("Study hall");
    const renamedGroup = uniqueName("Study hall renamed");
    const clubName = uniqueName("Robotics");

    const groupId = await groups.create(admin, "group", {
      name: `  ${groupName}  `,
      color: " #2e76b4 ",
      description: "  East wing  ",
    });
    madeGroupIds.push(groupId);

    const clubId = await groups.create(admin, "club", {
      name: clubName,
      color: null,
      description: "   ",
    });
    madeGroupIds.push(clubId);

    const listed = await groups.getGroups(staff);
    expect(listed.find((g) => g.id === groupId)).toEqual({
      id: groupId,
      name: groupName,
      color: "#2e76b4",
      kind: "group",
    });
    expect(listed.find((g) => g.id === clubId)).toEqual({
      id: clubId,
      name: clubName,
      color: null,
      kind: "club",
    });

    await groups.update(admin, "group", groupId, {
      name: ` ${renamedGroup} `,
      color: "#4b853e",
      description: "   ",
    });
    const { data: updated } = await fx.db
      .from("groups")
      .select("name, color, description, kind")
      .eq("id", groupId)
      .single();
    expect(updated).toEqual({
      name: renamedGroup,
      color: "#4b853e",
      description: null,
      kind: "group",
    });

    await groups.remove(admin, "group", groupId);
    await groups.remove(admin, "club", clubId);
    const { data: remaining } = await fx.db.from("groups").select("id").in("id", [groupId, clubId]);
    expect(remaining).toEqual([]);

    // Removing an already-gone row rejects with the kind-specific error.
    await expect(groups.remove(admin, "group", groupId)).rejects.toEqual(failsWith("errors.invalidGroup"));
    await expect(groups.remove(admin, "club", clubId)).rejects.toEqual(failsWith("errors.invalidClub"));
  });

  test("enforces cross-kind isolation on update and remove", async () => {
    const hall = await fx.group("Hall");
    const chess = await fx.club("Chess");

    await expect(groups.update(admin, "club", hall.id, { name: uniqueName("Hijack") })).rejects.toEqual(
      failsWith("errors.invalidClub"),
    );
    await expect(groups.update(admin, "group", chess.id, { name: uniqueName("Hijack") })).rejects.toEqual(
      failsWith("errors.invalidGroup"),
    );
    await expect(groups.remove(admin, "club", hall.id)).rejects.toEqual(failsWith("errors.invalidClub"));
    await expect(groups.remove(admin, "group", chess.id)).rejects.toEqual(failsWith("errors.invalidGroup"));

    const { data: stillThere } = await fx.db.from("groups").select("id").in("id", [hall.id, chess.id]);
    expect(stillThere?.length).toBe(2);
  });

  test("validates name, colour, duplicate name, kind, and ids", async () => {
    const hall = await fx.group("Unique Hall");

    await expect(groups.create(admin, "group", { name: "   " })).rejects.toEqual(failsWith("errors.nameRequired"));
    await expect(groups.create(admin, "club", { name: uniqueName("BadColor"), color: "red" })).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
    await expect(groups.create(admin, "club", { name: uniqueName("ShortHex"), color: "#fff" })).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
    await expect(groups.create(admin, "group", { name: hall.name })).rejects.toEqual(failsWith("errors.exists"));
    await expect(groups.create(admin, "club", { name: hall.name })).rejects.toEqual(failsWith("errors.exists"));
    await expect(
      groups.create(admin, "team" as unknown as GroupKind, { name: uniqueName("BadKind") }),
    ).rejects.toEqual(failsWith("errors.invalidSelection"));

    await expect(groups.update(admin, "group", hall.id, { name: "" })).rejects.toEqual(
      failsWith("errors.nameRequired"),
    );
    await expect(groups.update(admin, "group", hall.id, { name: hall.name, color: "not-a-color" })).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
    await expect(groups.update(admin, "group", 0, { name: uniqueName("Zero") })).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
    await expect(groups.remove(admin, "club", -5)).rejects.toEqual(failsWith("errors.invalidSelection"));
  });
});

describe("join", () => {
  test("joining a Group moves the students out of their old one, keeps their Clubs, and returns summary", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const hallA = await fx.group("Study hall A", [ada.id]);
    const hallB = await fx.group("Study hall B");
    const chess = await fx.club("Chess", [ada.id]);

    expect(await groups.join(staff, hallB.id, [ada.id, ben.id, ada.id])).toEqual({
      count: 2,
      group: { id: hallB.id, name: hallB.name, kind: "group" },
    });
    expect(await groups.join(staff, hallB.id, [ada.id, ben.id])).toEqual({
      count: 0,
      group: { id: hallB.id, name: hallB.name, kind: "group" },
    });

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

    await expect(groups.join(staff, hallB.id, [ada.id, gone.id])).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );

    expect(await membershipsOf(ada.id)).toEqual([hallA.id]);
  });

  test("joining a Club adds to the student's Clubs and leaves their Group", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.group("Study hall", [ada.id]);
    const chess = await fx.club("Chess", [ada.id]);
    const choir = await fx.club("Choir");

    expect(await groups.join(staff, choir.id, [ada.id])).toEqual({
      count: 1,
      group: { id: choir.id, name: choir.name, kind: "club" },
    });
    expect(await groups.join(staff, chess.id, [ada.id])).toEqual({
      count: 0,
      group: { id: chess.id, name: chess.name, kind: "club" },
    });

    expect(await membershipsOf(ada.id)).toEqual(sorted(hall.id, chess.id, choir.id));
  });

  test("rejects an unknown Group or Club with UserError", async () => {
    const ada = await fx.student({ firstName: "Ada" });

    await expect(groups.join(staff, 2 ** 52, [ada.id])).rejects.toEqual(failsWith("errors.invalidSelection"));
  });
});

describe("leave", () => {
  test("removes the members, counts only those who were in it, and returns summary", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const chess = await fx.club("Chess", [ada.id]);

    expect(await groups.leave(staff, chess.id, [ada.id, ben.id])).toEqual({
      count: 1,
      group: { id: chess.id, name: chess.name, kind: "club" },
    });

    expect(await membershipsOf(ada.id)).toEqual([]);
  });

  test("rejects an unknown Group or Club with UserError", async () => {
    const ada = await fx.student({ firstName: "Ada" });

    await expect(groups.leave(staff, 2 ** 52, [ada.id])).rejects.toEqual(failsWith("errors.invalidSelection"));
  });
});

describe("setGroup", () => {
  test("moves the student, then clears their Group, leaving their Clubs", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hallA = await fx.group("Study hall A", [ada.id]);
    const hallB = await fx.group("Study hall B");
    const chess = await fx.club("Chess", [ada.id]);

    expect(await groups.setGroup(staff, ada.id, hallB.id)).toBe(1);
    expect(await groups.setGroup(staff, ada.id, hallB.id)).toBe(0);
    expect(await membershipsOf(ada.id)).toEqual(sorted(hallB.id, chess.id));
    expect(await membershipsOf(ada.id)).not.toContain(hallA.id);

    expect(await groups.setGroup(staff, ada.id, null)).toBe(1);
    expect(await membershipsOf(ada.id)).toEqual([chess.id]);
  });

  test("a Club isn't a Group", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const chess = await fx.club("Chess");

    await expect(groups.setGroup(staff, ada.id, chess.id)).rejects.toEqual(failsWith("errors.invalidGroup"));
  });
});

describe("setClubs", () => {
  test("sets exactly the Clubs and leaves the Group", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.group("Study hall", [ada.id]);
    const chess = await fx.club("Chess", [ada.id]);
    const choir = await fx.club("Choir");

    expect(await groups.setClubs(staff, ada.id, [choir.id])).toBe(1);
    expect(await groups.setClubs(staff, ada.id, [choir.id])).toBe(0);

    expect(await membershipsOf(ada.id)).toEqual(sorted(hall.id, choir.id));
    expect(await membershipsOf(ada.id)).not.toContain(chess.id);
  });

  test("a Group isn't a Club, and nothing changes", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const hall = await fx.group("Study hall");
    const chess = await fx.club("Chess", [ada.id]);
    const choir = await fx.club("Choir");

    await expect(groups.setClubs(staff, ada.id, [choir.id, hall.id])).rejects.toEqual(
      failsWith("errors.invalidClub"),
    );

    expect(await membershipsOf(ada.id)).toEqual([chess.id]);
  });
});

describe("RLS enforcement", () => {
  test("non-admin staff cannot create, update, or remove Groups or Clubs", async () => {
    const hall = await fx.group("Staff Read Only");

    await expect(groups.create(staff, "group", { name: uniqueName("Denied") })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(groups.update(staff, "group", hall.id, { name: uniqueName("Renamed") })).rejects.toEqual(
      failsWith("errors.invalidGroup"),
    );
    await expect(groups.remove(staff, "group", hall.id)).rejects.toEqual(failsWith("errors.invalidGroup"));

    const { data: unchanged } = await fx.db.from("groups").select("name").eq("id", hall.id).single();
    expect(unchanged?.name).toBe(hall.name);
  });

  test("a Student account sees only its own Groups/Clubs and cannot mutate them or Memberships", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const student = await signIn(await fx.studentAccount(ada.id));
    const ownHall = await fx.group("Own Hall", [ada.id]);
    const ownClub = await fx.club("Own Club", [ada.id]);
    const otherHall = await fx.group("Other Hall");
    const otherClub = await fx.club("Other Club");

    const visible = await groups.getGroups(student);
    expect(visible.map((g) => g.id).sort((a, b) => a - b)).toEqual(sorted(ownHall.id, ownClub.id));

    await expect(groups.create(student, "club", { name: uniqueName("StudentClub") })).rejects.toEqual(
      failsWith("errors.forbidden"),
    );
    await expect(groups.update(student, "group", ownHall.id, { name: uniqueName("Hack") })).rejects.toEqual(
      failsWith("errors.invalidGroup"),
    );
    await expect(groups.remove(student, "club", ownClub.id)).rejects.toEqual(failsWith("errors.invalidClub"));

    await expect(groups.setGroup(student, ada.id, otherHall.id)).rejects.toEqual(failsWith("errors.forbidden"));
    await expect(groups.setClubs(student, ada.id, [otherClub.id])).rejects.toEqual(failsWith("errors.forbidden"));
    // Hidden Club is rejected without leaking existence; visible Club hits group_members INSERT RLS.
    await expect(groups.join(student, otherClub.id, [ada.id])).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(groups.join(student, ownClub.id, [ada.id])).rejects.toEqual(failsWith("errors.forbidden"));
    expect((await groups.leave(student, ownClub.id, [ada.id])).count).toBe(0);

    expect(await membershipsOf(ada.id)).toEqual(sorted(ownHall.id, ownClub.id));
  });
});
