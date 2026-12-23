// A Student account's Home (ADR 0012), read through the Module registry against the local stack:
// which parts appear for one signed-in Student account, in which column and order, and what they
// hold. Later parts (open Roll calls, pinned Announcements, Duties, My attendance) add their cases
// here. Rendering isn't tested; each part's data is. The Duties cases publish Duty plans, so like the
// Duties suites they clear the singleton draft and active Duty plans before and after.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { setupFixtures, signIn, uniqueDutyTypeCode, type TestUser, type UserClient } from "@/integration/fixtures";
import { dismissAnnouncement, listAnnouncements } from "@/lib/announcements-server";
import type { AnnouncementView } from "@/lib/announcements";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import type { StudentHomeContext } from "@/lib/student-home";
import { GENERATED_PUBLIC_ID } from "@/lib/supabase";
import { localDayKey, localToDate, localWeekday, nextDayKey } from "@/lib/time";
import { studentHome } from "@/modules/registry";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

const viewer = (user: TestUser, studentId: number, rollCallTaker = false): User => ({
  id: user.id,
  email: user.email,
  fullName: "Test",
  role: "student",
  facilityId: 1,
  facilityName: "Default Facility",
  facilityActive: true,
  moduleAccess: [],
  studentId,
  rollCallTaker,
});

/**
 * A Student account of a new Student and what Home is read with, at `now`; with `taker`, the
 * account holds the Roll call taker grant (ADR 0008).
 */
async function homeOf(options: Parameters<typeof fx.student>[0] & { taker?: boolean } = {}, now = new Date()) {
  const { taker = false, ...studentOptions } = options;
  const student = await fx.student(studentOptions);
  const user = await (taker ? fx.rollCallTaker(student.id) : fx.studentAccount(student.id));
  const ctx: StudentHomeContext = {
    supabase: await signIn(user),
    i18n,
    viewer: viewer(user, student.id, taker),
    studentId: student.id,
    now,
  };
  return { student, ctx };
}

/** An Announcement to a new Club of `members`, showing until `showUntil` (open-ended when null). */
async function announceTo(members: number | number[], title: string, showUntil: string | null = null) {
  const group = await fx.club("Announced", [members].flat());
  const { data, error } = await fx.db
    .from("announcements")
    .insert({
      title,
      body: "Read me.",
      audience_type: "group",
      group_id: group.id,
      facility_id: group.facility_id,
      show_until: showUntil,
    })
    .select("id")
    .single();
  if (error) throw new Error(`announcement ${title}: ${error.message}`);
  return data.id;
}

const pinned = async (ctx: StudentHomeContext) =>
  ((await studentHome(ctx)).find((p) => p.id === "pinned-announcements")?.data as
    | { announcements: AnnouncementView[] }
    | undefined)?.announcements ?? [];

type Today = { note: string | null; now: { block: { label: string } } | null; rest: { block: { label: string } }[] };
type Tomorrow = { blocks: { block: { label: string }; startsAt: string }[]; empty: string | null };

type Calendar = {
  from: string;
  to: string;
  days: { day: string; marks: { rollCallId: number; title: string; mark: { name: string; color: string } }[] }[];
  legend: { name: string; code: string; color: string }[];
  empty: string | null;
};

const MINUTE = 60_000;

describe("a Student account's Home", () => {
  test("shows pinned Announcements, today and tomorrow in the main column, then the student's Duties and My attendance in the side column", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    await announceTo(student.id, "Fire drill");

    const parts = await studentHome(ctx);

    expect(parts.map((p) => [p.column, p.id])).toEqual([
      ["main", "pinned-announcements"],
      ["main", "today"],
      ["main", "tomorrow"],
      ["side", "duties"],
      ["side", "my-attendance"],
    ]);
  });

  test("shows the Block the student is in now and the rest of today", async () => {
    // Mid-morning, so the rest of the day holds more than the Exam.
    const now = localToDate(`${localDayKey(new Date())}T10:00`);
    const { student, ctx } = await homeOf({ outsidePaused: true }, now);
    const hall = await fx.location("Hall");
    await fx.exception(student.id, {
      startsAt: new Date(now.getTime() - 30 * MINUTE).toISOString(),
      endsAt: new Date(now.getTime() + 30 * MINUTE).toISOString(),
      locationId: hall.id,
      title: "Exam",
    });

    const today = (await studentHome(ctx)).find((p) => p.id === "today")?.data as Today;

    expect(today.now?.block.label).toBe("Exam");
    expect(today.rest.map((b) => b.block.label)).toContain("Exam");
  });

  test("previews tomorrow's Blocks", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const hall = await fx.location("Hall");
    const tomorrow = nextDayKey(localDayKey(ctx.now));
    await fx.exception(student.id, {
      startsAt: localToDate(`${tomorrow}T10:00`).toISOString(),
      endsAt: localToDate(`${tomorrow}T11:00`).toISOString(),
      locationId: hall.id,
      title: "Field trip",
    });

    const preview = (await studentHome(ctx)).find((p) => p.id === "tomorrow")?.data as Tomorrow;

    expect(preview.blocks.find((b) => b.block.label === "Field trip")?.startsAt).toBe(localToDate(`${tomorrow}T10:00`).toISOString());
    expect(preview.blocks.every((b) => localDayKey(b.startsAt) === tomorrow)).toBe(true);
  });

  test("says \"Nothing planned tomorrow\" when the student has no Blocks tomorrow, rather than hiding the preview", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    // A Student taken off the board (made inactive) has no Blocks on any day.
    const { error } = await fx.db.from("students").update({ is_active: false }).eq("id", student.id);
    expect(error).toBeNull();

    const preview = (await studentHome(ctx)).find((p) => p.id === "tomorrow")?.data as Tomorrow;

    expect(preview).toMatchObject({ blocks: [], empty: "Nothing planned tomorrow" });
  });

  test("names the Facility only in the now card when nothing is planned", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const parts = await studentHome(ctx);
    const today = parts.find((p) => p.id === "today")?.data as Today;
    const preview = parts.find((p) => p.id === "tomorrow")?.data as Tomorrow;

    expect(today.now?.block.label).toBe("Facility");
    expect(today.rest).toEqual([]);
    expect(preview.empty).toBe("Nothing planned tomorrow");
  });

  describe("My week's paused note over today", () => {
    // Holiday mode is shared with every other run: each case sets it, and it's put back afterwards
    // (as modules/schedules/settings.int.test.ts does). Holiday periods in tests lie far from today.
    let holidayModeBefore: boolean;
    let defaultFacilityId: number;
    beforeAll(async () => {
      const settings = await fx.settings();
      holidayModeBefore = settings.holiday_mode;
      defaultFacilityId = settings.facility_id;
    });
    afterAll(() => setHolidayMode(holidayModeBefore));

    async function setHolidayMode(on: boolean) {
      const { error } = await fx.db
        .from("schedules_settings")
        .update({ holiday_mode: on })
        .eq("facility_id", defaultFacilityId);
      expect(error).toBeNull();
    }

    const note = async (ctx: StudentHomeContext) =>
      ((await studentHome(ctx)).find((p) => p.id === "today")?.data as Today).note;

    test("shows the student's own paused note while their Uni plan is paused, and none while it runs", async () => {
      await setHolidayMode(false);
      const paused = await homeOf({ outsidePaused: true });
      const running = await homeOf({ outsidePaused: false });

      expect(await note(paused.ctx)).toBe(
        "Your uni plan is paused for you, so uni classes don’t show up. Ask staff if this is wrong.",
      );
      expect(await note(running.ctx)).toBeNull();
    });

    test("shows Holiday mode's note instead, for every student, while staff have it switched on", async () => {
      await setHolidayMode(true);
      const paused = await homeOf({ outsidePaused: true });
      const running = await homeOf({ outsidePaused: false });

      const holiday = "Holiday mode is on: your uni plan is paused, so uni classes don’t show up.";
      expect(await note(paused.ctx)).toBe(holiday);
      expect(await note(running.ctx)).toBe(holiday);
    });
  });

  test("says \"No duties\" when the student has no Duties, rather than hiding them", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const duties = (await studentHome(ctx)).find((p) => p.id === "duties");

    expect(duties?.column).toBe("side");
    expect(duties?.data).toEqual({ duties: [], empty: "No duties" });
  });
});

describe("a Student account's Duties on Home", () => {
  const madePlans: number[] = [];
  const madeDutyTypes: number[] = [];

  let defaultFacilityId: number;
  beforeAll(async () => {
    defaultFacilityId = (await fx.settings()).facility_id;
  });

  async function clearDutyPlans() {
    if (madePlans.length > 0) await fx.db.from("duty_plans").delete().in("id", madePlans.splice(0));
    await fx.db.from("duty_plans").delete().eq("facility_id", defaultFacilityId).in("status", ["draft", "active"]);
  }

  beforeEach(clearDutyPlans);
  afterAll(async () => {
    await clearDutyPlans();
    if (madeDutyTypes.length > 0) await fx.db.from("duty_types").delete().in("id", madeDutyTypes);
  });

  /** A Duty type in the default Duty area, at `position` within it. */
  async function dutyType(name: string, position: number) {
    const area = await fx.db
      .from("duty_areas")
      .select("id")
      .eq("facility_id", defaultFacilityId)
      .eq("is_default", true)
      .single();
    const code = uniqueDutyTypeCode();
    const row = { name: `${name} ${code}`, code, area_id: area.data!.id, facility_id: defaultFacilityId, position };
    const { data, error } = await fx.db.from("duty_types").insert(row).select("id, name").single();
    if (error) throw error;
    madeDutyTypes.push(data.id);
    return data;
  }

  /** A Duty plan in `status`, giving each Student the listed Duty types. */
  async function dutyPlan(status: "draft" | "active", duties: [studentId: number, dutyTypeIds: number[]][]) {
    const { data, error } = await fx.db
      .from("duty_plans")
      .insert({
        status: "draft",
        title: status,
        facility_id: defaultFacilityId,
        public_id: GENERATED_PUBLIC_ID,
      })
      .select("id")
      .single();
    if (error) throw error;
    madePlans.push(data.id);
    const rows = duties.flatMap(([studentId, ids]) =>
      ids.map((id) => ({ duty_plan_id: data.id, student_id: studentId, duty_type_id: id, facility_id: defaultFacilityId })),
    );
    const assigned = await fx.db.from("duty_assignments").insert(rows);
    if (assigned.error) throw assigned.error;
    if (status === "active") {
      const published = { status, published_at: new Date().toISOString() } as const;
      const publish = await fx.db.from("duty_plans").update(published).eq("id", data.id);
      if (publish.error) throw publish.error;
    }
  }

  const dutiesOn = async (ctx: StudentHomeContext) => (await studentHome(ctx)).find((p) => p.id === "duties")?.data;

  test("lists the student's own Duty types on the active Duty plan, in Duty order, and not a draft's", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const other = await fx.student();
    const kitchen = await dutyType("Kitchen", 9001);
    const tea = await dutyType("Tea", 9002);
    const hallway = await dutyType("Hallway", 9003);

    await dutyPlan("active", [
      [student.id, [tea.id, kitchen.id]],
      [other.id, [hallway.id]],
    ]);
    await dutyPlan("draft", [[student.id, [hallway.id]]]);

    expect(await dutiesOn(ctx)).toEqual({
      duties: [
        { dutyTypeId: kitchen.id, dutyName: kitchen.name, kind: "duty" },
        { dutyTypeId: tea.id, dutyName: tea.name, kind: "duty" },
      ],
      empty: null,
    });
  });

  test("says \"No duties\" when the active Duty plan gives the student none", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });
    const other = await fx.student();
    const kitchen = await dutyType("Kitchen", 9001);

    await dutyPlan("active", [[other.id, [kitchen.id]]]);

    expect(await dutiesOn(ctx)).toEqual({ duties: [], empty: "No duties" });
  });

  test("shows the last 4 weeks of the student's marks as a calendar, one block per marked Roll call in time order, with a legend", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const marks = await fx.seededMarks();
    // Monday three weeks before this week's Monday, through today (facility days).
    const today = localDayKey(ctx.now);
    let from = today;
    for (let i = 0; i < 21 + localWeekday(ctx.now) - 1; i++) from = localDayKey(new Date(localToDate(`${from}T12:00`).getTime() - 86_400_000));
    const window = { from, to: today };
    const evening = await fx.savedRollCall(student.id, marks.absent.id, localToDate(`${today}T00:20`).toISOString());
    const morning = await fx.savedRollCall(student.id, marks.present.id, localToDate(`${today}T00:10`).toISOString());
    const first = await fx.savedRollCall(student.id, marks.excused.id, localToDate(`${window.from}T08:00`).toISOString());
    // The minute before the 4 weeks: on the My attendance page, not in the calendar.
    await fx.savedRollCall(student.id, marks.absent.id, new Date(localToDate(`${window.from}T00:00`).getTime() - MINUTE).toISOString());

    const part = (await studentHome(ctx)).find((p) => p.id === "my-attendance");
    const calendar = part?.data as Calendar;

    expect(part?.column).toBe("side");
    expect([calendar.from, calendar.to]).toEqual([window.from, window.to]);
    expect(calendar.days[0].day).toBe(window.from);
    expect(calendar.days.at(-1)?.day).toBe(today);
    expect(calendar.days).toHaveLength(21 + localWeekday(ctx.now));
    expect(calendar.days[0].marks.map((m) => m.rollCallId)).toEqual([first]);
    expect(calendar.days.at(-1)?.marks.map((m) => [m.rollCallId, m.mark.name])).toEqual([
      [morning, marks.present.name],
      [evening, marks.absent.name],
    ]);
    expect(calendar.days.slice(1, -1).every((d) => d.marks.length === 0)).toBe(true);
    expect(calendar.legend.map((m) => m.name).toSorted()).toEqual(
      [marks.present.name, marks.absent.name, marks.excused.name].toSorted(),
    );
    expect(calendar.empty).toBeNull();
  });

  test("shows an empty calendar saying so when the student has no marks", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });

    const calendar = (await studentHome(ctx)).find((p) => p.id === "my-attendance")?.data as Calendar;

    expect(calendar.days).toHaveLength(21 + localWeekday(ctx.now));
    expect(calendar.days.every((d) => d.marks.length === 0)).toBe(true);
    expect(calendar.legend).toEqual([]);
    expect(calendar.empty).toBe("No roll calls yet");
  });

  test("shows an empty calendar without claiming there are no roll calls when the student's marks are all older", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const marks = await fx.seededMarks();
    const twoMonthsAgo = new Date(ctx.now.getTime() - 60 * 86_400_000).toISOString();
    await fx.savedRollCall(student.id, marks.absent.id, twoMonthsAgo);

    const calendar = (await studentHome(ctx)).find((p) => p.id === "my-attendance")?.data as Calendar;

    expect(calendar.days.every((d) => d.marks.length === 0)).toBe(true);
    expect(calendar.legend).toEqual([]);
    expect(calendar.empty).toBe("None in the last 4 weeks");
  });

  test("pins the Announcements to the student's audiences, within their Show until date", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const other = await homeOf({ outsidePaused: true });
    // Show until is inclusive; a past one can't be written (the database refuses it), and the
    // inbox's read that Home shares drops it once it passes.
    const lastDay = await announceTo(student.id, "Trip on Friday", localDayKey(ctx.now));
    const elsewhere = await announceTo(other.student.id, "Other club's trip");

    const ids = (await pinned(ctx)).map((a) => a.id);

    expect(ids).toContain(lastDay);
    expect(ids).not.toContain(elsewhere);
  });

  test("takes no space when no Announcement is pinned", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });
    // Announcements to everyone posted elsewhere show here too: dismissing them leaves none.
    for (const a of await pinned(ctx)) await dismissAnnouncement(ctx.supabase, a.id);

    const parts = await studentHome(ctx);

    expect(parts.map((p) => p.id)).not.toContain("pinned-announcements");
  });

  test("dismissing an Announcement hides it on Home and in the inbox, for that Student account only", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const classmate = await fx.student();
    const classmateAccount = await fx.studentAccount(classmate.id);
    const id = await announceTo([student.id, classmate.id], "Lost keys");
    const kept = await announceTo(student.id, "Found keys");

    await dismissAnnouncement(ctx.supabase, id);

    expect((await pinned(ctx)).map((a) => a.id)).not.toContain(id);
    expect((await pinned(ctx)).map((a) => a.id)).toContain(kept);
    expect((await listAnnouncements(ctx.supabase, { student: true })).map((a) => a.id)).not.toContain(id);
    expect((await listAnnouncements(await signIn(classmateAccount), { student: true })).map((a) => a.id)).toContain(id);
  });

  test("dismissing in the inbox hides it on Home, and dismissing twice is harmless", async () => {
    const { student, ctx } = await homeOf({ outsidePaused: true });
    const id = await announceTo(student.id, "Laundry day");
    expect((await pinned(ctx)).map((a) => a.id)).toContain(id);

    await dismissAnnouncement(ctx.supabase, id);
    await dismissAnnouncement(ctx.supabase, id);

    expect((await pinned(ctx)).map((a) => a.id)).not.toContain(id);
  });

  test("only Student accounts dismiss: staff can't, and it stays pinned for them", async () => {
    const { student } = await homeOf({ outsidePaused: true });
    const staff = await signIn(await fx.staff());
    const id = await announceTo(student.id, "Staff meeting moved");

    await expect(dismissAnnouncement(staff, id)).rejects.toThrow();
    expect((await listAnnouncements(staff)).map((a) => a.id)).toContain(id);
  });

  test("a Student account can't dismiss an Announcement it can't read", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });
    const other = await homeOf({ outsidePaused: true });
    const id = await announceTo(other.student.id, "Not yours");

    await expect(dismissAnnouncement(ctx.supabase, id)).rejects.toThrow();
    expect((await pinned(other.ctx)).map((a) => a.id)).toContain(id);
  });
});

type OpenRollCalls = { id: number; publicId: string; title: string; href: string; workingOn: { userId: string; name: string }[] }[];

describe("open Roll calls on a Student account's Home", () => {
  let staff: UserClient;
  beforeAll(async () => {
    staff = await fx.staff().then(signIn);
  });
  // Deleted after each test, so a later one can see none open.
  const started: number[] = [];
  afterEach(async () => {
    const { error } = await staff.from("roll_calls").delete().in("id", started.splice(0));
    expect(error).toBeNull();
  });

  /**
   * Staff start an open Roll call for a new student, under a title of its own, scoped as `kind`
   * (straight through the database: this file sits outside Attendance and reads it only through
   * the registry).
   */
  async function openRollCall(kind: "selection" | "location" = "selection") {
    const [ada, title] = await Promise.all([fx.student({ firstName: "Ada" }), fx.rollCallTitle("Home roll call")]);
    const { data: id, error } = await staff.rpc("start_roll_call", {
      p_title_id: title.id,
      p_scope_kind: kind,
      p_scope_label: kind === "location" ? (await fx.location("Home place")).name : "",
      p_students: [{ student_id: ada.id }],
    });
    expect(error).toBeNull();
    started.push(id!);
    const { data: row, error: rowErr } = await staff.from("roll_calls").select("public_id").eq("id", id!).single();
    expect(rowErr).toBeNull();
    return { id, publicId: row!.public_id, title };
  }

  const openCount = async () =>
    (await staff.from("roll_calls").select("id", { count: "exact", head: true }).eq("status", "open")).count ?? 0;

  test("puts a Roll call taker's open Roll calls at the very top, each opening that Roll call", async () => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    const { id, publicId, title } = await openRollCall();

    const parts = await studentHome(ctx);

    expect(parts[0]).toMatchObject({ id: "open-roll-calls", column: "main" });
    expect((parts[0].data as OpenRollCalls).find((rc) => rc.id === id)).toEqual({
      id,
      publicId,
      title: title.name,
      href: `/attendance/${publicId}`,
      startedAt: expect.any(String),
      workingOn: [],
    });
  });

  test("names who else is Working on each open Roll call", async () => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    const { id } = await openRollCall();
    const { error } = await staff.rpc("record_roll_call_working_on", { p_roll_call_id: id! });
    expect(error).toBeNull();
    const staffId = (await staff.auth.getUser()).data.user!.id;
    const staffName = (await fx.db.from("profiles").select("full_name").eq("id", staffId).single()).data!.full_name;

    const open = (await studentHome(ctx)).find((p) => p.id === "open-roll-calls")?.data as OpenRollCalls;

    expect(open.find((rc) => rc.id === id)?.workingOn).toEqual([{ userId: staffId, name: staffName }]);
  });

  test("never shows a Roll call taker a Roll call scoped to a Location", async () => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    const scoped = await openRollCall("location");
    const other = await openRollCall();

    const open = (await studentHome(ctx)).find((p) => p.id === "open-roll-calls")?.data as OpenRollCalls;

    expect(open.map((rc) => rc.id)).toContain(other.id);
    expect(open.map((rc) => rc.id)).not.toContain(scoped.id);
  });

  test("never shows the section to a Student account without the grant, even while one is open", async () => {
    const { ctx } = await homeOf({ outsidePaused: true });
    await openRollCall();

    expect((await studentHome(ctx)).map((p) => p.id)).not.toContain("open-roll-calls");
  });

  test("hides the section from a Roll call taker while none is open", async (t) => {
    const { ctx } = await homeOf({ outsidePaused: true, taker: true });
    // The stack is shared: another run's open Roll call would show here.
    if ((await openCount()) > 0) t.skip("another Roll call is open in this database");

    expect((await studentHome(ctx)).map((p) => p.id)).not.toContain("open-roll-calls");
  });
});
