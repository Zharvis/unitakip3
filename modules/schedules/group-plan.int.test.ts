// The Group plan module (modules/schedules/group-plan.ts) through its interface, against the local
// stack, signed in as staff and as a Student account so RLS applies.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as groupPlan from "@/modules/schedules/group-plan";
import * as location from "@/modules/schedules/location";

const fx = setupFixtures();

let staff: UserClient;
let studentClient: UserClient;

beforeAll(async () => {
  const [staffUser, student] = await Promise.all([fx.staff(), fx.student()]);
  const studentUser = await fx.studentAccount(student.id);
  [staff, studentClient] = await Promise.all([signIn(staffUser), signIn(studentUser)]);
});

describe("of and commands", () => {
  const slot = { weekday: 1, start_time: "14:00", end_time: "16:00", title: "Study" };

  test("adds, reads in weekday/time order with Location info, updates, and removes entries for Groups and Clubs", async () => {
    const [group, club, gym, hall] = await Promise.all([
      fx.group("StudyGroup"),
      fx.club("ChessClub"),
      fx.location("Gym"),
      fx.location("Hall"),
    ]);

    expect(await groupPlan.of(staff, group.id)).toEqual([]);
    expect(await groupPlan.of(staff, club.id)).toEqual([]);

    await groupPlan.add(
      staff,
      group.id,
      [
        { weekday: 3, start_time: "18:00", end_time: "19:30", title: "  Evening  " },
        { weekday: 1, start_time: "14:00", end_time: "16:00", title: null },
      ],
      gym.id,
    );

    const added = await groupPlan.of(staff, group.id);
    expect(added).toMatchObject([
      {
        weekday: 1,
        start_time: "14:00",
        end_time: "16:00",
        title: null,
        location_id: gym.id,
        location: { name: gym.name, color: gym.color },
      },
      {
        weekday: 3,
        start_time: "18:00",
        end_time: "19:30",
        title: "Evening",
        location_id: gym.id,
        location: { name: gym.name, color: gym.color },
      },
    ]);

    await groupPlan.update(staff, added[0].id, { weekday: 2, start_time: "10:00", end_time: "11:30", title: "Moved" }, hall.id);
    const updated = await groupPlan.of(staff, group.id);
    expect(updated).toMatchObject([
      {
        id: added[0].id,
        weekday: 2,
        start_time: "10:00",
        end_time: "11:30",
        title: "Moved",
        location_id: hall.id,
        location: { name: hall.name, color: hall.color },
      },
      { id: added[1].id, weekday: 3, start_time: "18:00", end_time: "19:30", title: "Evening" },
    ]);

    await groupPlan.updateEach(staff, [added[0].id, added[1].id], { start_time: "18:00", end_time: "19:00", title: "Same" }, gym.id);
    expect(await groupPlan.of(staff, group.id)).toMatchObject([
      { id: added[0].id, weekday: 2, start_time: "18:00", end_time: "19:00", title: "Same", location_id: gym.id },
      { id: added[1].id, weekday: 3, start_time: "18:00", end_time: "19:00", title: "Same", location_id: gym.id },
    ]);

    await groupPlan.remove(staff, [added[0].id]);
    expect((await groupPlan.of(staff, group.id)).map((e) => e.id)).toEqual([added[1].id]);

    // Clubs share the same active plan interface.
    await groupPlan.add(staff, club.id, [{ weekday: 5, start_time: "17:00", end_time: "18:30", title: "Match" }], hall.id);
    expect(await groupPlan.of(staff, club.id)).toMatchObject([
      { weekday: 5, start_time: "17:00", end_time: "18:30", title: "Match", location_id: hall.id },
    ]);
  });

  test("validates entries, max add size, and ids", async () => {
    const [club, loc] = await Promise.all([fx.club("Chess"), fx.location("Room")]);

    await expect(groupPlan.add(staff, club.id, [{ ...slot, end_time: "13:00" }], loc.id)).rejects.toMatchObject({
      key: "errors.endAfterStart",
    });
    await expect(groupPlan.add(staff, club.id, Array(8).fill(slot), loc.id)).rejects.toMatchObject({
      key: "errors.tooManyEntries",
    });
    await expect(groupPlan.add(staff, club.id, [slot], null)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(groupPlan.add(staff, club.id, [slot], 2 ** 52)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
  });

  test("rejects writes from a Student account via RLS", async () => {
    const [group, loc] = await Promise.all([fx.group("RlsGroup"), fx.location("RlsLoc")]);

    await expect(groupPlan.add(studentClient, group.id, [slot], loc.id)).rejects.toMatchObject({
      key: "errors.forbidden",
    });
  });
});

describe("archives and archive", () => {
  test("archives non-empty Group and Club plans newest-first with trimmed/null/duplicate names and Location info", async () => {
    const [adminUser, group, club, gym, hall] = await Promise.all([
      fx.facilityAdmin(),
      fx.group("ArchGroup"),
      fx.club("ArchClub"),
      fx.location("ArchGym"),
      fx.location("ArchHall"),
    ]);
    const admin = await signIn(adminUser);

    expect(await groupPlan.archives(staff, group.id)).toEqual([]);

    await groupPlan.add(
      staff,
      group.id,
      [
        { weekday: 4, start_time: "17:00", end_time: "18:30", title: "Late" },
        { weekday: 1, start_time: "15:00", end_time: "16:30", title: "Early" },
      ],
      gym.id,
    );

    const firstId = await groupPlan.archive(staff, group.id, "  Winter  ");
    expect(await groupPlan.of(staff, group.id)).toEqual([]);

    // Add again and archive unnamed (blank string normalizes to null).
    await groupPlan.add(staff, group.id, [{ weekday: 2, start_time: "14:00", end_time: "15:00", title: null }], hall.id);
    const secondId = await groupPlan.archive(staff, group.id, "   ");
    expect(await groupPlan.of(staff, group.id)).toEqual([]);

    // Duplicate name within the same Group is allowed; Admin can archive too.
    await groupPlan.add(staff, group.id, [{ weekday: 5, start_time: "10:00", end_time: "11:00", title: "Repeat" }], gym.id);
    const thirdId = await groupPlan.archive(admin, group.id, "Winter");

    const list = await groupPlan.archives(staff, group.id);
    expect(list.map((a) => a.id)).toEqual([thirdId, secondId, firstId]);
    expect(list[0]).toMatchObject({
      id: thirdId,
      group_id: group.id,
      name: "Winter",
      entry_count: 1,
      entries: [{ weekday: 5, start_time: "10:00", end_time: "11:00", title: "Repeat", location_id: gym.id, location: { name: gym.name, color: gym.color } }],
    });
    expect(list[1]).toMatchObject({
      id: secondId,
      group_id: group.id,
      name: null,
      entry_count: 1,
      entries: [{ weekday: 2, start_time: "14:00", end_time: "15:00", title: null, location_id: hall.id, location: { name: hall.name, color: hall.color } }],
    });
    expect(list[2]).toMatchObject({
      id: firstId,
      group_id: group.id,
      name: "Winter",
      entry_count: 2,
      entries: [
        { weekday: 1, start_time: "15:00", end_time: "16:30", title: "Early", location_id: gym.id, location: { name: gym.name, color: gym.color } },
        { weekday: 4, start_time: "17:00", end_time: "18:30", title: "Late", location_id: gym.id, location: { name: gym.name, color: gym.color } },
      ],
    });

    // Clubs share the same archive interface.
    await groupPlan.add(staff, club.id, [{ weekday: 3, start_time: "18:00", end_time: "19:30", title: "Match" }], hall.id);
    const clubArchiveId = await groupPlan.archive(staff, club.id);
    expect(await groupPlan.of(staff, club.id)).toEqual([]);
    expect(await groupPlan.archives(staff, club.id)).toMatchObject([
      {
        id: clubArchiveId,
        group_id: club.id,
        name: null,
        entry_count: 1,
        entries: [{ weekday: 3, start_time: "18:00", end_time: "19:30", title: "Match", location_id: hall.id }],
      },
    ]);
  });

  test("rejects empty plans, names over 120 chars, unknown Group IDs, and Student accounts", async () => {
    const [group, loc] = await Promise.all([fx.group("ErrArchGroup"), fx.location("ErrArchLoc")]);

    await expect(groupPlan.archive(staff, group.id, "Empty")).rejects.toMatchObject({
      key: "errors.emptyPlanArchive",
    });
    await expect(groupPlan.archive(staff, 2 ** 52, "Missing")).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(groupPlan.archive(staff, 0, "Zero")).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });

    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "14:00", end_time: "15:00", title: "Live" }], loc.id);
    await expect(groupPlan.archive(staff, group.id, "a".repeat(121))).rejects.toMatchObject({
      key: "errors.archiveNameTooLong",
      values: { max: 120 },
    });
    // Exact 120 chars is accepted; first verify Student account is denied before archiving.
    await expect(groupPlan.archive(studentClient, group.id, "Blocked")).rejects.toMatchObject({
      key: "errors.forbidden",
    });
    await groupPlan.archive(staff, group.id, "a".repeat(120));
    expect(await groupPlan.archives(studentClient, group.id)).toEqual([]);
  });
});

describe("activate", () => {
  test("activates onto an empty active plan, leaves source archive intact, and subsequent active edits do not mutate the archive", async () => {
    const [group, club, gym, hall] = await Promise.all([
      fx.group("ActEmptyGroup"),
      fx.club("ActEmptyClub"),
      fx.location("ActGym"),
      fx.location("ActHall"),
    ]);

    await groupPlan.add(
      staff,
      group.id,
      [
        { weekday: 1, start_time: "15:00", end_time: "16:30", title: "Study" },
        { weekday: 3, start_time: "17:00", end_time: "18:00", title: null },
      ],
      gym.id,
    );
    const archiveId = await groupPlan.archive(staff, group.id, "Winter");
    expect(await groupPlan.of(staff, group.id)).toEqual([]);

    await groupPlan.activate(staff, archiveId);

    const active = await groupPlan.of(staff, group.id);
    expect(active).toMatchObject([
      { weekday: 1, start_time: "15:00", end_time: "16:30", title: "Study", location_id: gym.id },
      { weekday: 3, start_time: "17:00", end_time: "18:00", title: null, location_id: gym.id },
    ]);

    // Modifying and deleting activated active entries leaves the Archived plan untouched.
    await groupPlan.update(staff, active[0].id, { weekday: 2, start_time: "10:00", end_time: "11:00", title: "Edited" }, hall.id);
    await groupPlan.remove(staff, [active[1].id]);

    const archivesAfterEdit = await groupPlan.archives(staff, group.id);
    expect(archivesAfterEdit).toHaveLength(1);
    expect(archivesAfterEdit[0]).toMatchObject({
      id: archiveId,
      name: "Winter",
      entry_count: 2,
      entries: [
        { weekday: 1, start_time: "15:00", end_time: "16:30", title: "Study", location_id: gym.id },
        { weekday: 3, start_time: "17:00", end_time: "18:00", title: null, location_id: gym.id },
      ],
    });

    // Clubs share the same activation interface.
    await groupPlan.add(staff, club.id, [{ weekday: 5, start_time: "18:00", end_time: "19:30", title: "Match" }], hall.id);
    const clubArchiveId = await groupPlan.archive(staff, club.id, "Fall");
    await groupPlan.activate(staff, clubArchiveId);
    expect(await groupPlan.archives(staff, club.id)).toHaveLength(1);
    expect(await groupPlan.of(staff, club.id)).toMatchObject([
      { weekday: 5, start_time: "18:00", end_time: "19:30", title: "Match", location_id: hall.id },
    ]);
  });

  test("auto-archives a non-empty active plan with trimmed or null outgoing name and replaces active entries atomically", async () => {
    const [group, gym, hall] = await Promise.all([
      fx.group("ActSwapGroup"),
      fx.location("ActSwapGym"),
      fx.location("ActSwapHall"),
    ]);

    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "14:00", end_time: "15:30", title: "Winter slot" }], gym.id);
    const winterId = await groupPlan.archive(staff, group.id, "Winter");

    await groupPlan.add(staff, group.id, [{ weekday: 4, start_time: "16:00", end_time: "17:30", title: "Summer slot" }], hall.id);

    await groupPlan.activate(staff, winterId, { replaceActive: true, outgoingName: "  Summer 2026  " });

    expect(await groupPlan.of(staff, group.id)).toMatchObject([
      { weekday: 1, start_time: "14:00", end_time: "15:30", title: "Winter slot", location_id: gym.id },
    ]);

    const archivesAfterSwap1 = await groupPlan.archives(staff, group.id);
    expect(archivesAfterSwap1).toHaveLength(2);
    expect(archivesAfterSwap1[0]).toMatchObject({
      name: "Summer 2026",
      entry_count: 1,
      entries: [{ weekday: 4, start_time: "16:00", end_time: "17:30", title: "Summer slot", location_id: hall.id }],
    });
    expect(archivesAfterSwap1[1]).toMatchObject({
      id: winterId,
      name: "Winter",
      entry_count: 1,
      entries: [{ weekday: 1, start_time: "14:00", end_time: "15:30", title: "Winter slot", location_id: gym.id }],
    });

    // Blank outgoing name normalizes to null on the auto-archived plan.
    await groupPlan.activate(staff, archivesAfterSwap1[0].id, { replaceActive: true, outgoingName: "   " });
    const archivesAfterSwap2 = await groupPlan.archives(staff, group.id);
    expect(archivesAfterSwap2).toHaveLength(3);
    expect(archivesAfterSwap2[0]).toMatchObject({
      name: null,
      entry_count: 1,
      entries: [{ weekday: 1, start_time: "14:00", end_time: "15:30", title: "Winter slot", location_id: gym.id }],
    });
  });

  test("rejects outgoing names over 120 chars, unknown archive IDs, and Student accounts", async () => {
    const [group, loc] = await Promise.all([fx.group("ErrActGroup"), fx.location("ErrActLoc")]);
    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "14:00", end_time: "15:00", title: "Live" }], loc.id);
    const archiveId = await groupPlan.archive(staff, group.id, "Saved");

    await expect(groupPlan.activate(staff, 2 ** 52)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    await expect(groupPlan.activate(staff, 0)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    await expect(groupPlan.activate(staff, archiveId, { replaceActive: true, outgoingName: "a".repeat(121) })).rejects.toMatchObject({
      key: "errors.archiveNameTooLong",
      values: { max: 120 },
    });
    await expect(groupPlan.activate(studentClient, archiveId)).rejects.toMatchObject({
      key: "errors.forbidden",
    });

    // Exact 120 chars is accepted when auto-archiving a non-empty plan.
    await groupPlan.add(staff, group.id, [{ weekday: 2, start_time: "14:00", end_time: "15:00", title: "Current" }], loc.id);
    const maxName = "m".repeat(120);
    await groupPlan.activate(staff, archiveId, { replaceActive: true, outgoingName: maxName });
    expect((await groupPlan.archives(staff, group.id))[0].name).toBe(maxName);
  });

  test("refuses to replace a non-empty active plan without confirmation, so a stale page always gets the name prompt", async () => {
    const [group, loc] = await Promise.all([fx.group("StaleActGroup"), fx.location("StaleActLoc")]);
    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "14:00", end_time: "15:00", title: "Saved" }], loc.id);
    const archiveId = await groupPlan.archive(staff, group.id, "Saved");
    // Someone else adds an entry after this user's page showed an empty active plan.
    await groupPlan.add(staff, group.id, [{ weekday: 2, start_time: "14:00", end_time: "15:00", title: "Live" }], loc.id);

    await expect(groupPlan.activate(staff, archiveId)).rejects.toMatchObject({ key: "errors.activePlanHasEntries" });
    expect(await groupPlan.of(staff, group.id)).toMatchObject([{ title: "Live" }]);
    expect(await groupPlan.archives(staff, group.id)).toHaveLength(1);

    await groupPlan.activate(staff, archiveId, { replaceActive: true });
    expect(await groupPlan.of(staff, group.id)).toMatchObject([{ title: "Saved" }]);
  });

  test("counts name length in characters like the database, and trims tabs and line breaks", async () => {
    const [group, loc] = await Promise.all([fx.group("NameRuleGroup"), fx.location("NameRuleLoc")]);
    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "14:00", end_time: "15:00", title: "A" }], loc.id);
    const emoji = "🌲".repeat(120);
    const archiveId = await groupPlan.archive(staff, group.id, `\t${emoji}\n`);
    expect((await groupPlan.archives(staff, group.id))[0].name).toBe(emoji);
    await groupPlan.renameArchive(staff, archiveId, "\r\n Spring \t");
    expect((await groupPlan.archives(staff, group.id))[0].name).toBe("Spring");
  });
});

describe("renameArchive and deleteArchive", () => {
  test("renames (set, change, clear, duplicate, max 120) and validates length, unknown IDs, and Student RLS", async () => {
    const [group, club, loc] = await Promise.all([
      fx.group("RenameGroup"),
      fx.club("RenameClub"),
      fx.location("RenameLoc"),
    ]);

    await groupPlan.add(staff, group.id, [{ weekday: 1, start_time: "14:00", end_time: "15:00", title: "A" }], loc.id);
    const firstId = await groupPlan.archive(staff, group.id, null);

    await groupPlan.add(staff, group.id, [{ weekday: 2, start_time: "14:00", end_time: "15:00", title: "B" }], loc.id);
    const secondId = await groupPlan.archive(staff, group.id, "Winter");

    // Set name on unnamed archive (trimmed).
    await groupPlan.renameArchive(staff, firstId, "  Winter  ");
    // Duplicate name within the same Group is allowed.
    expect((await groupPlan.archives(staff, group.id)).map((a) => [a.id, a.name])).toEqual([
      [secondId, "Winter"],
      [firstId, "Winter"],
    ]);

    // Change existing name to 120 chars.
    const maxName = "m".repeat(120);
    await groupPlan.renameArchive(staff, firstId, maxName);
    expect((await groupPlan.archives(staff, group.id)).find((a) => a.id === firstId)?.name).toBe(maxName);

    // Clear name via blank string and via null.
    await groupPlan.renameArchive(staff, firstId, "   ");
    await groupPlan.renameArchive(staff, secondId, null);
    expect((await groupPlan.archives(staff, group.id)).map((a) => [a.id, a.name])).toEqual([
      [secondId, null],
      [firstId, null],
    ]);

    // Works on Clubs too.
    await groupPlan.add(staff, club.id, [{ weekday: 3, start_time: "16:00", end_time: "17:00", title: "Club" }], loc.id);
    const clubArchiveId = await groupPlan.archive(staff, club.id, "Fall");
    await groupPlan.renameArchive(staff, clubArchiveId, "Spring");
    expect((await groupPlan.archives(staff, club.id))[0]?.name).toBe("Spring");

    // Validation & RLS rejections.
    await expect(groupPlan.renameArchive(staff, firstId, "x".repeat(121))).rejects.toMatchObject({
      key: "errors.archiveNameTooLong",
      values: { max: 120 },
    });
    await expect(groupPlan.renameArchive(staff, 2 ** 52, "Missing")).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(groupPlan.renameArchive(staff, 0, "Zero")).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(groupPlan.renameArchive(studentClient, clubArchiveId, "Hacked")).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    expect((await groupPlan.archives(staff, club.id))[0]?.name).toBe("Spring");
  });

  test("permanently deletes an Archived plan, unblocks Location deletion, rejects unknown IDs, and denies Student RLS", async () => {
    const [adminUser, club, exclusiveLoc] = await Promise.all([
      fx.facilityAdmin(),
      fx.club("DeleteArchClub"),
      fx.location("ExclusiveArchiveLoc"),
    ]);
    const admin = await signIn(adminUser);

    await groupPlan.add(
      staff,
      club.id,
      [
        { weekday: 1, start_time: "15:00", end_time: "16:00", title: "Slot 1" },
        { weekday: 4, start_time: "17:00", end_time: "18:00", title: "Slot 2" },
      ],
      exclusiveLoc.id,
    );
    const archiveId = await groupPlan.archive(staff, club.id, "Old Club Plan");

    // Student account cannot delete the archive via RLS.
    await expect(groupPlan.deleteArchive(studentClient, archiveId)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    expect((await groupPlan.archives(staff, club.id)).map((a) => a.id)).toEqual([archiveId]);

    // Location referenced only by the archive is blocked from deletion.
    await expect(location.remove(admin, exclusiveLoc.id)).rejects.toMatchObject({ key: "errors.inUse" });

    // Unknown/invalid IDs are rejected.
    await expect(groupPlan.deleteArchive(staff, 2 ** 52)).rejects.toMatchObject({ key: "errors.invalidSelection" });
    await expect(groupPlan.deleteArchive(staff, 0)).rejects.toMatchObject({ key: "errors.invalidSelection" });

    // Staff deletes the archive: snapshot is removed, archive list becomes empty, Location becomes deletable.
    await groupPlan.deleteArchive(staff, archiveId);
    expect(await groupPlan.archives(staff, club.id)).toEqual([]);
    await location.remove(admin, exclusiveLoc.id);

    // Deleting the same ID again fails as unknown.
    await expect(groupPlan.deleteArchive(staff, archiveId)).rejects.toMatchObject({ key: "errors.invalidSelection" });
  });
});
