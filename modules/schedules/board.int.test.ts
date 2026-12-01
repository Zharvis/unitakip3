// The board-read module (modules/schedules/board.ts) through its interface, against the local stack, signed in
// as staff and as Student accounts. The resolution rule itself is covered by the SQL tests
// (supabase/tests); these cover what the module adds: labels, times and scoping.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import * as board from "@/modules/schedules/board";
import * as groupPlan from "@/modules/schedules/group-plan";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { weekInstant } from "@/modules/schedules/my-week";
import { dateToLocal, localDayKey, localToDate } from "@/lib/time";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
// Labels in English, as the screens pass their request's translator.
const { t } = createI18n(localeSettings("en"), en);

// A Monday. Plan entries are on weekday 1; times are facility-local.
const MONDAY = "2026-11-16";
/** The instant at `hhmm` facility time on MONDAY. */
const at = (hhmm: string) => localToDate(`${MONDAY}T${hhmm}`);
const iso = (hhmm: string) => at(hhmm).toISOString();

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

/** A Student in a Group with Monday 10:00–12:00 in a hall, and a Club with Monday 14:00–15:00. */
async function studentWithPlans(firstName = "Ada") {
  const student = await fx.student({ firstName });
  const hall = await fx.location("Hall");
  const group = await fx.group("Football", [student.id]);
  const club = await fx.club("Chess", [student.id]);
  const monday = { weekday: 1, locationId: hall.id };
  await fx.groupEntry(group.id, { ...monday, start: "10:00", end: "12:00" });
  await fx.groupEntry(club.id, { ...monday, start: "14:00", end: "15:00" });
  return { student, hall, group, club };
}

describe("now", () => {
  test("a Group Block is labelled with the Group's name, with its start and end", async () => {
    const { student, hall, group } = await studentWithPlans();

    const now = await board.now(staff, t, at("10:30"), student.id);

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

    const now = await board.now(staff, t, at("13:00"), student.id);

    expect(now).toMatchObject({ locationId: facility.id, block: { source: "default" }, startsAt: null, endsAt: null });
  });

  test("Archived plans never affect board_at, board_next, or board_week", async () => {
    const student = await fx.student({ firstName: "Archived" });
    const hall = await fx.location("ArchivedHall");
    const club = await fx.club("PausedClub", [student.id]);
    const facility = await fx.systemLocation("facility");
    await fx.groupPlanArchive(club.id, {
      name: "Old",
      entries: [{ weekday: 1, start: "10:00", end: "12:00", locationId: hall.id, title: "Training" }],
    });

    const [now, next, week] = await Promise.all([
      board.now(staff, t, at("10:30"), student.id),
      board.next(staff, t, at("09:00"), student.id),
      board.week(staff, t, at("10:30"), student.id),
    ]);

    expect(now).toMatchObject({ locationId: facility.id, block: { source: "default" } });
    expect(next).toBeNull();
    expect(week[0].blocks).toMatchObject([{ locationId: facility.id, block: { source: "default" } }]);
  });

  test("archiving an active Group or Club plan immediately removes its Blocks from board resolution", async () => {
    const { student, hall, group, club } = await studentWithPlans("ClearOnArchive");
    const facility = await fx.systemLocation("facility");

    expect(await board.now(staff, t, at("10:30"), student.id)).toMatchObject({
      locationId: hall.id,
      block: { source: "group", label: group.name },
    });
    expect(await board.next(staff, t, at("13:00"), student.id)).toMatchObject({
      locationId: hall.id,
      block: { source: "club", label: club.name, club: true },
    });

    await groupPlan.archive(staff, group.id, "Term 1");
    await groupPlan.archive(staff, club.id, "Season A");

    const [now, next, week] = await Promise.all([
      board.now(staff, t, at("10:30"), student.id),
      board.next(staff, t, at("09:00"), student.id),
      board.week(staff, t, at("10:30"), student.id),
    ]);

    expect(now).toMatchObject({ locationId: facility.id, block: { source: "default" } });
    expect(next).toBeNull();
    expect(week[0].blocks).toMatchObject([{ locationId: facility.id, block: { source: "default" } }]);
  });

  test("activating an Archived plan immediately restores its Blocks on board resolution, and later active edits do not mutate the archive", async () => {
    const student = await fx.student({ firstName: "RestoreOnActivate" });
    const [hall, gym] = await Promise.all([fx.location("RestoreHall"), fx.location("RestoreGym")]);
    const club = await fx.club("RestoreClub", [student.id]);
    const studentClient = await signIn(await fx.studentAccount(student.id));

    await groupPlan.add(staff, club.id, [{ weekday: 1, start_time: "10:00", end_time: "12:00", title: "Training" }], hall.id);
    const archiveId = await groupPlan.archive(staff, club.id, "Winter");

    // Activate onto empty active plan -> immediately resolves for both Staff and Student account.
    await groupPlan.activate(staff, archiveId);
    const [staffNow, studentNext, studentWeek] = await Promise.all([
      board.now(staff, t, at("10:30"), student.id),
      board.next(studentClient, t, at("09:00"), student.id),
      board.week(studentClient, t, at("10:30"), student.id),
    ]);

    expect(staffNow).toMatchObject({
      locationId: hall.id,
      block: { source: "club", label: club.name, detail: "Training", club: true },
      startsAt: iso("10:00"),
      endsAt: iso("12:00"),
    });
    expect(studentNext).toMatchObject({
      locationId: hall.id,
      block: { source: "club", label: club.name, detail: "Training", club: true },
      startsAt: iso("10:00"),
      endsAt: iso("12:00"),
    });
    expect(studentWeek[0].blocks).toContainEqual(
      expect.objectContaining({
        locationId: hall.id,
        block: expect.objectContaining({ source: "club", label: club.name, detail: "Training" }),
      }),
    );

    // Edit the newly activated active entry -> board updates immediately, Archived plan stays intact.
    const [activeEntry] = await groupPlan.of(staff, club.id);
    await groupPlan.update(staff, activeEntry.id, { weekday: 1, start_time: "10:00", end_time: "12:00", title: "Updated" }, gym.id);

    expect(await board.now(staff, t, at("10:30"), student.id)).toMatchObject({
      locationId: gym.id,
      block: { source: "club", label: club.name, detail: "Updated", club: true },
    });
    const [archive] = await groupPlan.archives(staff, club.id);
    expect(archive.entries).toMatchObject([
      { weekday: 1, start_time: "10:00", end_time: "12:00", title: "Training", location_id: hall.id },
    ]);
  });
});

describe("a gap in the Uni day", () => {
  test("is labelled Uni with no detail, at the Uni location, with the gap's start and end", async () => {
    const student = await fx.student();
    const uni = await fx.systemLocation("uni");
    await fx.uniEntry(student.id, { weekday: 1, start: "08:15", end: "09:45", title: "Analysis" });
    await fx.uniEntry(student.id, { weekday: 1, start: "12:15", end: "13:45", title: "Physics" });

    const [now, next] = await Promise.all([board.now(staff, t, at("11:00"), student.id), board.next(staff, t, at("09:00"), student.id)]);

    for (const block of [now, next]) {
      expect(block).toMatchObject({
        locationId: uni.id,
        block: { source: "uni_plan", label: "Uni", detail: null },
        startsAt: iso("09:45"),
        endsAt: iso("12:15"),
      });
    }
  });
});

describe("travel", () => {
  test("is labelled To Uni / From Uni, at the Uni location, now, next and in the week", async () => {
    const student = await fx.student({ travelMinutes: 30 });
    const [uni, facility] = await Promise.all([fx.systemLocation("uni"), fx.systemLocation("facility")]);
    await fx.uniEntry(student.id, { weekday: 1, start: "08:15", end: "09:45", title: "Analysis" });
    await fx.uniEntry(student.id, { weekday: 1, start: "12:15", end: "13:45", title: "Physics" });
    const toUni = { locationId: uni.id, startsAt: iso("07:45"), endsAt: iso("08:15") };
    const toUniBlock = { source: "travel_to_uni", label: "To Uni", detail: null, place: { name: uni.name } };
    const fromUni = { locationId: uni.id, startsAt: iso("13:45"), endsAt: iso("14:15") };
    const fromUniBlock = { source: "travel_from_uni", label: "From Uni", detail: null, place: { name: uni.name } };

    const [nowTo, nextTo, nowFrom, nextFrom, day] = await Promise.all([
      board.now(staff, t, at("08:00"), student.id),
      board.next(staff, t, at("07:00"), student.id),
      board.now(staff, t, at("14:00"), student.id),
      board.next(staff, t, at("13:00"), student.id),
      board.day(staff, t, at("12:00"), student.id),
    ]);

    expect(nowTo).toMatchObject({ ...toUni, block: toUniBlock });
    expect(nextTo).toMatchObject({ ...toUni, block: toUniBlock });
    expect(nowFrom).toMatchObject({ ...fromUni, block: fromUniBlock });
    expect(nextFrom).toMatchObject({ ...fromUni, block: fromUniBlock });
    expect(day.map((b) => b.block.label)).toEqual([
      facility.name,
      "To Uni",
      uni.name,
      uni.name,
      uni.name,
      "From Uni",
      facility.name,
    ]);
    expect(day[1]).toMatchObject({ ...toUni, block: toUniBlock });
    expect(day[5]).toMatchObject({ ...fromUni, block: fromUniBlock });
  });
});

describe("next", () => {
  test("a Club Block is labelled with the Club's name and marked as a Club", async () => {
    const { student, hall, club } = await studentWithPlans();

    const next = await board.next(staff, t, at("13:00"), student.id);

    expect(next).toMatchObject({
      studentId: student.id,
      locationId: hall.id,
      block: { source: "club", label: club.name, club: true },
      startsAt: iso("14:00"),
      endsAt: iso("15:00"),
    });
  });

  test("a next Block returning to Facility has a start but no end", async () => {
    const { student } = await studentWithPlans();
    const facility = await fx.systemLocation("facility");

    const next = await board.next(staff, t, at("10:30"), student.id);

    expect(next).toMatchObject({ locationId: facility.id, block: { source: "default" }, startsAt: iso("12:00"), endsAt: null });
  });
});

describe("a Student account", () => {
  test("gets its own now and next", async () => {
    const { student, group, club } = await studentWithPlans();
    const db = await signIn(await fx.studentAccount(student.id));

    const [now, next] = await Promise.all([board.now(db, t, at("10:30"), student.id), board.next(db, t, at("13:00"), student.id)]);

    // Labelled by name, though the account reads only its own Group and Clubs.
    expect(now).toMatchObject({ studentId: student.id, block: { label: group.name } });
    expect(next).toMatchObject({ studentId: student.id, block: { label: club.name, club: true } });
  });

  test("asking about another Student returns null", async () => {
    const { student } = await studentWithPlans();
    const { student: other } = await studentWithPlans("Ben");
    const db = await signIn(await fx.studentAccount(student.id));

    const [now, next] = await Promise.all([board.now(db, t, at("10:30"), other.id), board.next(db, t, at("13:00"), other.id)]);

    expect(now).toBeNull();
    expect(next).toBeNull();
  });
});

describe("for everyone", () => {
  test("the day narrowing is each Student's Blocks that start on the instant's facility-local day", async () => {
    const { student: ada } = await studentWithPlans();
    // Ben swims on Monday 10:00–12:00 and Tuesday 09:00–11:00.
    const ben = await fx.student({ firstName: "Ben" });
    const pool = await fx.location("Pool");
    const swimming = await fx.group("Swimming", [ben.id]);
    for (const [weekday, start, end] of [[1, "10:00", "12:00"], [2, "09:00", "11:00"]] as const) {
      await fx.groupEntry(swimming.id, { weekday, locationId: pool.id, start, end });
    }
    const tuesdayAt = (hhmm: string) => localToDate(`2026-11-17T${hhmm}`);

    const [monday, bensTuesday] = await Promise.all([board.day(staff, t, at("13:00")), board.day(staff, t, tuesdayAt("23:30"), ben.id)]);

    for (const id of [ada.id, ben.id]) {
      const blocks = monday.get(id)!;
      expect(blocks.length).toBeGreaterThan(0);
      expect(blocks.every((b) => b.studentId === id && localDayKey(b.startsAt) === MONDAY)).toBe(true);
    }
    expect(monday.get(ben.id)).toContainEqual(expect.objectContaining({ locationId: pool.id, startsAt: iso("10:00") }));
    expect(bensTuesday.map((b) => [b.locationId, b.startsAt, b.endsAt])).toEqual([
      [expect.any(Number), tuesdayAt("00:00").toISOString(), tuesdayAt("09:00").toISOString()],
      [pool.id, tuesdayAt("09:00").toISOString(), tuesdayAt("11:00").toISOString()],
      [expect.any(Number), tuesdayAt("11:00").toISOString(), localToDate("2026-11-18T00:00").toISOString()],
    ]);
  });

  test("now and next are one entry per active Student, keyed by id, for staff", async () => {
    const { student: ada, group } = await studentWithPlans();
    const { student: ben, club } = await studentWithPlans("Ben");
    const away = await fx.student({ firstName: "Cem", isActive: false });

    const [now, next] = await Promise.all([board.now(staff, t, at("10:30")), board.next(staff, t, at("13:00"))]);

    expect(now.get(ada.id)).toMatchObject({ studentId: ada.id, block: { source: "group", label: group.name } });
    expect(now.get(ben.id)).toMatchObject({ studentId: ben.id, block: { source: "group" } });
    expect(next.get(ada.id)).toMatchObject({ studentId: ada.id, startsAt: iso("14:00") });
    expect(next.get(ben.id)).toMatchObject({ studentId: ben.id, block: { label: club.name } });
    expect(now.has(away.id)).toBe(false);
    expect(next.has(away.id)).toBe(false);
    for (const [id, block] of [...now, ...next]) expect(block.studentId).toBe(id);
  });
});

describe("headcount", () => {
  // Other runs on the shared stack add students too: compare around this test's own fixtures.
  test("counts the students the board places in the Facility and elsewhere at the instant", async () => {
    const before = await board.headcount(staff, t, at("10:30"));

    // Paused outside the Facility: no Uni plan is needed, so the default Block places them there.
    await fx.student({ outsidePaused: true });
    // In the Group's hall at 10:30.
    await studentWithPlans();
    const after = await board.headcount(staff, t, at("10:30"));

    expect(after.facility).toBe(before.facility + 1);
    expect(after.elsewhere).toBe(before.elsewhere + 1);
  });
});

describe("week", () => {
  test("is seven facility-local days, Monday to Sunday, with the Student's Blocks in time order", async () => {
    const { student, hall, group, club } = await studentWithPlans();
    const facility = await fx.systemLocation("facility");

    const week = await board.week(staff, t, at("13:00"), student.id);

    expect(week.map((d) => d.date)).toEqual([
      "2026-11-16",
      "2026-11-17",
      "2026-11-18",
      "2026-11-19",
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
    ]);
    expect(week[0].blocks).toMatchObject([
      { studentId: student.id, locationId: facility.id, block: { source: "default" }, startsAt: iso("00:00"), endsAt: iso("10:00") },
      { locationId: hall.id, block: { source: "group", label: group.name }, startsAt: iso("10:00"), endsAt: iso("12:00") },
      { locationId: facility.id, block: { source: "default" }, startsAt: iso("12:00"), endsAt: iso("14:00") },
      { locationId: hall.id, block: { source: "club", label: club.name, club: true }, startsAt: iso("14:00"), endsAt: iso("15:00") },
      { locationId: facility.id, block: { source: "default" }, startsAt: iso("15:00"), endsAt: week[1].startsAt },
    ]);
    // No plans on the other days: Facility all day.
    for (const day of week.slice(1)) {
      expect(day.blocks).toMatchObject([{ block: { source: "default" } }]);
    }
  });

  test("a day starts at facility-local midnight, whatever the time zone of the process", async () => {
    const { student } = await studentWithPlans();
    // Just after midnight on MONDAY at the facility, it is still Sunday in one of these zones.
    const instant = at("00:30");
    const processZone = ["Pacific/Pago_Pago", "Pacific/Kiritimati"].find((z) => new Intl.DateTimeFormat("en-CA", { timeZone: z }).format(instant) !== MONDAY)!;
    const saved = process.env.TZ;
    process.env.TZ = processZone;
    try {
      const week = await board.week(staff, t, instant, student.id);

      expect(week[0].date).toBe(MONDAY);
      for (const day of week) {
        expect(dateToLocal(new Date(day.startsAt))).toBe(`${day.date}T00:00`);
        expect(day.blocks[0].startsAt).toBe(day.startsAt);
      }
    } finally {
      process.env.TZ = saved;
    }
  });

  test("for everyone, is keyed by Student id", async () => {
    const { student: ada, group } = await studentWithPlans();
    const { student: ben } = await studentWithPlans("Ben");

    const week = await board.week(staff, t, at("13:00"));

    for (const id of [ada.id, ben.id]) {
      expect(week.get(id)?.map((d) => d.date)).toEqual((await board.week(staff, t, at("13:00"), id)).map((d) => d.date));
      expect(week.get(id)?.flatMap((d) => d.blocks).every((b) => b.studentId === id)).toBe(true);
    }
    expect(week.get(ada.id)?.[0].blocks).toContainEqual(expect.objectContaining({ block: expect.objectContaining({ label: group.name }) }));
  });

  test("a Student account gets its own week, and an empty week for another Student", async () => {
    const { student, group } = await studentWithPlans();
    const { student: other } = await studentWithPlans("Ben");
    const db = await signIn(await fx.studentAccount(student.id));

    const [own, others] = await Promise.all([board.week(db, t, at("13:00"), student.id), board.week(db, t, at("13:00"), other.id)]);

    expect(own[0].blocks).toContainEqual(expect.objectContaining({ block: expect.objectContaining({ label: group.name }) }));
    expect(others.map((d) => d.date)).toEqual(own.map((d) => d.date));
    expect(others.every((d) => d.blocks.length === 0)).toBe(true);
  });
});

describe("next week", () => {
  /** The dates of `week`, and that each day starts at its facility-local midnight. */
  const dates = (week: board.WeekDay[]) => {
    for (const day of week) expect(dateToLocal(new Date(day.startsAt))).toBe(`${day.date}T00:00`);
    return week.map((d) => d.date);
  };

  test("is the following Monday to Sunday, with Exceptions, for a Student account", async () => {
    const { student, hall } = await studentWithPlans();
    // Wednesday next week (2026-11-25), 09:00–11:00.
    await fx.exception(student.id, {
      startsAt: localToDate("2026-11-25T09:00").toISOString(),
      endsAt: localToDate("2026-11-25T11:00").toISOString(),
      locationId: hall.id,
      title: "Dentist",
    });
    const db = await signIn(await fx.studentAccount(student.id));

    // Sunday evening this week.
    const week = await board.week(db, t, weekInstant(localToDate("2026-11-22T21:00"), "next"), student.id);

    expect(dates(week)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
    expect(week[0].blocks).toContainEqual(expect.objectContaining({ block: expect.objectContaining({ source: "group" }) }));
    expect(week[2].blocks).toContainEqual(
      expect.objectContaining({
        block: expect.objectContaining({ oneOff: true, label: "Dentist" }),
        startsAt: localToDate("2026-11-25T09:00").toISOString(),
      }),
    );
  });

  test("across a year boundary", async () => {
    const { student } = await studentWithPlans();
    // Christmas Eve: next week runs from 28 December 2026 into 2027.
    const week = await board.week(staff, t, weekInstant(localToDate("2026-12-24T10:00"), "next"), student.id);
    expect(dates(week)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });

  test("across a daylight-saving change", async () => {
    const { student } = await studentWithPlans();
    // The week after: clocks go back on Sunday 25 October 2026, so that Sunday has 25 hours.
    const week = await board.week(staff, t, weekInstant(localToDate("2026-10-18T22:00"), "next"), student.id);
    expect(dates(week)).toEqual(["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"]);
    expect(week[6].blocks.at(-1)?.endsAt).toBe(localToDate("2026-10-26T00:00").toISOString());
  });
});
