// The Group plan module (modules/schedules/group-plan.ts) through its interface, against the local
// stack, signed in as staff and as a Student account so RLS applies.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as groupPlan from "@/modules/schedules/group-plan";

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

    await groupPlan.remove(staff, added[0].id);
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
      fx.admin(),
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
