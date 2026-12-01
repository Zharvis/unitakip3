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
