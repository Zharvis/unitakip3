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

  test("adds, reads in weekday/time order with Location info, updates, and removes entries", async () => {
    const [group, season, gym, hall] = await Promise.all([
      fx.group("StudyGroup"),
      fx.season("GroupPlanSeason"),
      fx.location("Gym"),
      fx.location("Hall"),
    ]);

    expect(await groupPlan.of(staff, group.id, season.id)).toEqual([]);

    await groupPlan.add(
      staff,
      group.id,
      season.id,
      [
        { weekday: 3, start_time: "18:00", end_time: "19:30", title: "  Evening  " },
        { weekday: 1, start_time: "14:00", end_time: "16:00", title: null },
      ],
      gym.id,
    );

    const added = await groupPlan.of(staff, group.id, season.id);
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
    const updated = await groupPlan.of(staff, group.id, season.id);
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
    expect((await groupPlan.of(staff, group.id, season.id)).map((e) => e.id)).toEqual([added[1].id]);
  });

  test("validates entries, max add size, and ids", async () => {
    const [club, season, loc] = await Promise.all([fx.club("Chess"), fx.season("ValSeason"), fx.location("Room")]);

    await expect(groupPlan.add(staff, club.id, season.id, [{ ...slot, end_time: "13:00" }], loc.id)).rejects.toMatchObject({
      key: "errors.endAfterStart",
    });
    await expect(groupPlan.add(staff, club.id, season.id, Array(8).fill(slot), loc.id)).rejects.toMatchObject({
      key: "errors.tooManyEntries",
    });
    await expect(groupPlan.add(staff, club.id, season.id, [slot], null)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
    await expect(groupPlan.add(staff, club.id, season.id, [slot], 2 ** 52)).rejects.toMatchObject({
      key: "errors.invalidSelection",
    });
  });

  test("rejects writes from a Student account via RLS", async () => {
    const [group, season, loc] = await Promise.all([fx.group("RlsGroup"), fx.season("RlsSeason"), fx.location("RlsLoc")]);

    await expect(groupPlan.add(studentClient, group.id, season.id, [slot], loc.id)).rejects.toMatchObject({
      key: "errors.forbidden",
    });
  });
});

describe("seasonsWithPlan and copy", () => {
  test("lists Seasons with entries in order and copies into an empty Season", async () => {
    const [club, s1, s2, s3, loc] = await Promise.all([
      fx.club("Football"),
      fx.season("Winter"),
      fx.season("Summer"),
      fx.season("Autumn"),
      fx.location("Pitch"),
    ]);

    await groupPlan.add(
      staff,
      club.id,
      s1.id,
      [
        { weekday: 2, start_time: "17:00", end_time: "18:30", title: "Training" },
        { weekday: 5, start_time: "17:00", end_time: "18:30", title: "Match" },
      ],
      loc.id,
    );

    expect(await groupPlan.seasonsWithPlan(staff, club.id, [s3, s1, s2])).toEqual([{ ...s1, count: 2 }]);

    await groupPlan.copy(staff, club.id, s1.id, s2.id);
    const copied = await groupPlan.of(staff, club.id, s2.id);
    expect(copied).toMatchObject([
      { weekday: 2, start_time: "17:00", end_time: "18:30", title: "Training", location_id: loc.id },
      { weekday: 5, start_time: "17:00", end_time: "18:30", title: "Match", location_id: loc.id },
    ]);

    await expect(groupPlan.copy(staff, club.id, s1.id, s2.id)).rejects.toMatchObject({ key: "errors.planNotEmpty" });
    await expect(groupPlan.copy(staff, club.id, s1.id, s1.id)).rejects.toMatchObject({ key: "errors.sameSeason" });
  });
});
