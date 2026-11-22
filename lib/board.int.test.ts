// The board-read module (lib/board.ts) through its interface, against the local stack, signed in
// as staff and as Student accounts. The resolution rule itself is covered by the SQL tests
// (supabase/tests); these cover what the module adds: labels, times and scoping.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as board from "@/lib/board";
import { localToDate } from "@/lib/time";

const fx = setupFixtures();

// A Monday. Plan entries are on weekday 1; times are facility-local.
const MONDAY = "2026-11-16";
let timezone: string;
let seasonId: number;
/** The instant at `hhmm` facility time on MONDAY. */
const at = (hhmm: string) => localToDate(`${MONDAY}T${hhmm}`, timezone);
const iso = (hhmm: string) => at(hhmm).toISOString();

let staff: UserClient;

beforeAll(async () => {
  // Settings are shared with other runs: adapt to them, never change them.
  const settings = await fx.settings();
  if (settings.active_season_id === null) throw new Error("These tests need an active season.");
  timezone = settings.timezone;
  seasonId = settings.active_season_id;
  staff = await signIn(await fx.staff());
});

/** A Student in a Group with Monday 10:00–12:00 in a hall, and a Club with Monday 14:00–15:00. */
async function studentWithPlans(firstName = "Ada") {
  const student = await fx.student({ firstName });
  const hall = await fx.location("Hall");
  const group = await fx.group("Football", [student.id]);
  const club = await fx.club("Chess", [student.id]);
  const monday = { seasonId, weekday: 1, locationId: hall.id };
  await fx.groupEntry(group.id, { ...monday, start: "10:00", end: "12:00" });
  await fx.groupEntry(club.id, { ...monday, start: "14:00", end: "15:00" });
  return { student, hall, group, club };
}

describe("now", () => {
  test("a Group Block is labelled with the Group's name, with its start and end", async () => {
    const { student, hall, group } = await studentWithPlans();

    const now = await board.now(staff, at("10:30"), student.id);

    expect(now).toMatchObject({
      studentId: student.id,
      locationId: hall.id,
      block: { source: "group", label: group.name, club: false, oneOff: false },
      startsAt: iso("10:00"),
      endsAt: iso("12:00"),
    });
  });

  test("now at Facility has no start and no end", async () => {
    const { student } = await studentWithPlans();
    const facility = await fx.systemLocation("facility");

    const now = await board.now(staff, at("13:00"), student.id);

    expect(now).toMatchObject({ locationId: facility.id, block: { source: "default" }, startsAt: null, endsAt: null });
  });
});

describe("next", () => {
  test("a Club Block is labelled with the Club's name and marked as a Club", async () => {
    const { student, hall, club } = await studentWithPlans();

    const next = await board.next(staff, at("13:00"), student.id);

    expect(next).toMatchObject({
      studentId: student.id,
      locationId: hall.id,
      block: { source: "club", label: club.name, club: true },
      startsAt: iso("14:00"),
      endsAt: iso("15:00"),
    });
  });
});
