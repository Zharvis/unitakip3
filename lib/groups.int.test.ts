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
  const [adminUser, staffUser] = await Promise.all([fx.facilityAdmin(), fx.staff()]);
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
    const listedGroup = listed.find((g) => g.id === groupId);
    const listedClub = listed.find((g) => g.id === clubId);
    expect(listedGroup).toEqual({
      id: groupId,
      publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/),
      name: groupName,
      color: "#2e76b4",
      kind: "group",
    });
    expect(listedClub).toEqual({
      id: clubId,
      publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/),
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

describe("list", () => {
  test("lists Groups or Clubs of the requested kind ordered by name with member counts", async () => {
    const [ada, ben] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Ben" })]);
    const betaName = uniqueName("B-ListHall");
    const alphaName = uniqueName("A-ListHall");
    const clubName = uniqueName("A-ListClub");

    const betaId = await groups.create(admin, "group", {
      name: betaName,
      color: "#2e76b4",
      description: "West wing",
    });
    const alphaId = await groups.create(admin, "group", {
      name: alphaName,
      color: null,
      description: null,
    });
    const clubId = await groups.create(admin, "club", {
      name: clubName,
      color: "#4b853e",
      description: "Fridays",
    });
    madeGroupIds.push(betaId, alphaId, clubId);

    await groups.join(staff, betaId, [ada.id, ben.id]);
    await groups.join(staff, clubId, [ada.id]);

    const listedGroups = await groups.list(staff, "group");
    const relevantGroups = listedGroups.filter((g) => g.id === alphaId || g.id === betaId);
    expect(relevantGroups).toEqual([
      { id: alphaId, publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/), name: alphaName, color: null, description: null, memberCount: 0 },
      { id: betaId, publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/), name: betaName, color: "#2e76b4", description: "West wing", memberCount: 2 },
    ]);
    expect(listedGroups.some((g) => g.id === clubId)).toBe(false);

    const listedClubs = await groups.list(staff, "club");
    expect(listedClubs.find((c) => c.id === clubId)).toEqual({
      id: clubId,
      publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/),
      name: clubName,
      color: "#4b853e",
      description: "Fridays",
      memberCount: 1,
    });
    expect(listedClubs.some((c) => c.id === betaId)).toBe(false);

    await expect(groups.list(staff, "team" as unknown as GroupKind)).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
  });
});

describe("detail", () => {
  test("loads a Group or Club with its members (and each Club member's Group id) and isolates kinds", async () => {
    const [ada, ben] = await Promise.all([
      fx.student({ firstName: "Ada", lastName: "Lovelace" }),
      fx.student({ firstName: "Ben", lastName: "Franklin" }),
    ]);
    const hallName = uniqueName("DetailHall");
    const clubName = uniqueName("DetailClub");
    const hallId = await groups.create(admin, "group", {
      name: hallName,
      color: "#2e76b4",
      description: "Main hall",
    });
    const clubId = await groups.create(admin, "club", {
      name: clubName,
      color: "#4b853e",
      description: null,
    });
    const otherClub = await fx.club("SideClub", [ben.id]);
    madeGroupIds.push(hallId, clubId);

    await groups.join(staff, hallId, [ada.id]);
    await groups.join(staff, clubId, [ada.id, ben.id]);

    const hallDetail = await groups.detail(staff, "group", hallId);
    expect(hallDetail).toEqual({
      id: hallId,
      publicId: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{6}$/),
      kind: "group",
      name: hallName,
      color: "#2e76b4",
      description: "Main hall",
      members: [{ id: ada.id, publicId: ada.public_id, firstName: ada.first_name, lastName: ada.last_name, groupId: hallId }],
    });

    const clubDetail = await groups.detail(staff, "club", clubId);
    expect(clubDetail?.id).toBe(clubId);
    expect(clubDetail?.publicId).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    expect(clubDetail?.kind).toBe("club");
    expect(clubDetail?.name).toBe(clubName);
    expect(clubDetail?.color).toBe("#4b853e");
    expect(clubDetail?.description).toBeNull();
    expect(clubDetail?.members.toSorted((a, b) => a.id - b.id)).toEqual(
      [
        { id: ada.id, publicId: ada.public_id, firstName: ada.first_name, lastName: ada.last_name, groupId: hallId },
        // Ben is in another Club only, so his Group id is null.
        { id: ben.id, publicId: ben.public_id, firstName: ben.first_name, lastName: ben.last_name, groupId: null },
      ].toSorted((a, b) => a.id - b.id),
    );
    expect(otherClub.id).toBeGreaterThan(0);

    // Cross-kind and missing ids return null; malformed kind/id reject.
    expect(await groups.detail(staff, "club", hallId)).toBeNull();
    expect(await groups.detail(staff, "group", clubId)).toBeNull();
    expect(await groups.detail(staff, "group", 2 ** 52)).toBeNull();
    await expect(groups.detail(staff, "group", 0)).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(groups.detail(staff, "team" as unknown as GroupKind, hallId)).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );

    // detailByPublicId resolves by public_id and enforces kind isolation.
    expect(await groups.detailByPublicId(staff, "group", hallDetail!.publicId)).toEqual(hallDetail);
    expect(await groups.detailByPublicId(staff, "club", clubDetail!.publicId)).toEqual(clubDetail);
    expect(await groups.detailByPublicId(staff, "club", hallDetail!.publicId)).toBeNull();
    expect(await groups.detailByPublicId(staff, "group", clubDetail!.publicId)).toBeNull();
    await expect(groups.detailByPublicId(staff, "team" as unknown as GroupKind, hallDetail!.publicId)).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
  });

  test.each([
    ["legacy numeric id", "42"],
    ["uppercase public_id", "K9X2M8"],
    ["disallowed Crockford letter", "i12345"],
    ["too short", "abc12"],
    ["unknown valid public_id", "000000"],
  ])("detailByPublicId returns null for %s (%s)", async (_, raw) => {
    expect(await groups.detailByPublicId(staff, "group", raw)).toBeNull();
    expect(await groups.detailByPublicId(staff, "club", raw)).toBeNull();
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
      group: { id: hallB.id, publicId: hallB.public_id, name: hallB.name, kind: "group" },
    });
    expect(await groups.join(staff, hallB.id, [ada.id, ben.id])).toEqual({
      count: 0,
      group: { id: hallB.id, publicId: hallB.public_id, name: hallB.name, kind: "group" },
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
      group: { id: choir.id, publicId: choir.public_id, name: choir.name, kind: "club" },
    });
    expect(await groups.join(staff, chess.id, [ada.id])).toEqual({
      count: 0,
      group: { id: chess.id, publicId: chess.public_id, name: chess.name, kind: "club" },
    });

    expect(await membershipsOf(ada.id)).toEqual(sorted(hall.id, chess.id, choir.id));
  });

  test("rejects an unknown Group or Club with UserError", async () => {
    const ada = await fx.student({ firstName: "Ada" });

    await expect(groups.join(staff, 2 ** 52, [ada.id])).rejects.toEqual(failsWith("errors.invalidSelection"));
  });
});

describe("leave", () => {
  test("removes the members, counts and names only those who were in it, and returns summary", async () => {
    const ada = await fx.student({ firstName: "Ada" });
    const ben = await fx.student({ firstName: "Ben" });
    const chess = await fx.club("Chess", [ada.id]);

    expect(await groups.leave(staff, chess.id, [ada.id, ben.id])).toEqual({
      count: 1,
      group: { id: chess.id, publicId: chess.public_id, name: chess.name, kind: "club" },
      studentIds: [ada.id],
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
    expect((await groups.list(student, "group")).map((g) => g.id)).toEqual([ownHall.id]);
    expect((await groups.list(student, "club")).map((g) => g.id)).toEqual([ownClub.id]);
    expect(await groups.detail(student, "group", otherHall.id)).toBeNull();
    expect(await groups.detail(student, "club", otherClub.id)).toBeNull();
    expect(await groups.detailByPublicId(student, "group", ownHall.public_id)).toMatchObject({ id: ownHall.id, publicId: ownHall.public_id });
    expect(await groups.detailByPublicId(student, "club", ownClub.public_id)).toMatchObject({ id: ownClub.id, publicId: ownClub.public_id });
    expect(await groups.detailByPublicId(student, "group", otherHall.public_id)).toBeNull();
    expect(await groups.detailByPublicId(student, "club", otherClub.public_id)).toBeNull();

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
