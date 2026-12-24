// Fixtures and sign-in for the integration tests (`pnpm test:int`, see vitest.config.mts).
//
// Fixtures are written with a service-role client, so RLS doesn't get in the way. Every test file
// gets a Facility of its own, where its fixtures go unless a test names another: files run beside
// each other on one database, next to the seed and `pnpm dev`, and never see each other's rows.
// A file's tests share its Facility, so names get a random suffix and tests compare through the ids
// they get back. What belongs to no Facility is shared by all files: see vitest.config.mts.
//
//   const fx = setupFixtures();          // at the top of a test file
//   const ada = await fx.student({ firstName: "Ada" });
//   const db = await signIn(await fx.studentAccount(ada.id));
//
// setupFixtures() deletes everything it created after the file's last test, also when a test
// fails. Tests never reset the database.
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, inject } from "vitest";
import type { Database } from "@/lib/database.types";
import { GENERATED_JOIN_CODE, GENERATED_PUBLIC_ID } from "@/lib/supabase";
import { backdateRollCalls } from "./backdate";

type Tables = Database["public"]["Tables"];
type Row<T extends keyof Tables> = Tables[T]["Row"];
type Role = Database["public"]["Enums"]["app_role"];

/** A signed-in client: requests run as that user, so RLS applies. */
export type UserClient = SupabaseClient<Database>;

/** A seeded login, for `signIn`. */
export type TestUser = { id: string; email: string };

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

function serviceClient() {
  const { url, secretKey } = inject("supabase");
  return createClient<Database>(url, secretKey, clientOptions);
}

/**
 * Signs in as `user` with a one-time token from Auth's admin API: the same kind of session as any
 * other sign-in, without the password check that Auth makes slow on purpose. Sign in one user once at
 * a time: a new token replaces that user's earlier one.
 */
export async function signIn(user: TestUser): Promise<UserClient> {
  const { url, publishableKey } = inject("supabase");
  const link = await serviceClient().auth.admin.generateLink({ type: "magiclink", email: user.email });
  if (link.error) throw new Error(`Sign-in as ${user.email} failed: ${link.error.message}`);
  const client = createClient<Database>(url, publishableKey, clientOptions);
  const { error } = await client.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (error) throw new Error(`Sign-in as ${user.email} failed: ${error.message}`);
  return client;
}

/**
 * Creates a confirmed Auth user. Nobody signs in with a password (see `signIn`), so it gets a fixed
 * bcrypt hash of lowest cost: without one, Auth makes up a password and spends over 0.1 s hashing it.
 */
export async function createAuthUser(db: UserClient, fullName: string): Promise<TestUser> {
  const email = `int-${randomUUID()}@example.test`;
  const { data, error } = await db.auth.admin.createUser({
    email,
    password_hash: "$2a$04$NMy.1Z/lbRIv/Et//RIVYuvO11XYVWelJh62puLu1c6dHjgis.AVi",
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) throw new Error(`Fixture user failed: ${error?.message ?? "no user"}`);
  return { id: data.user.id, email };
}

/** Who a fixture User is to `joinFacilityByCode` (fixture Users are named `Test <role>`). */
export const waitingAs = (user: TestUser) => ({ id: user.id, email: user.email, fullName: "Test pending" });

/** A name with a random suffix, as in supabase/tests/helpers.sql. */
export const uniqueName = (name: string) => `${name} #${randomUUID().slice(0, 8)}`;

/**
 * A Roll call mark code no other test picks: two random CJK ideographs (letters with no case), so
 * test marks never take a Latin code such as `p` or one a test is checking.
 */
export const uniqueMarkCode = () =>
  Array.from({ length: 2 }, () => String.fromCodePoint(0x4e00 + Math.floor(Math.random() * 0x5000))).join("");

const CODE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DUTY_TYPE_CODES = 10 * CODE_LETTERS.length ** 3;
let nextDutyTypeCode = Math.floor(Math.random() * DUTY_TYPE_CODES);

/**
 * A Duty type short code no other Duty type in this test file has: a digit and three letters
 * (`7KQX`). Codes are 1–4 characters and unique case-insensitively, retired types included, so
 * random ones collide often enough to fail CI. These count up from a random start instead: unique
 * within the file, unlikely to meet a leftover from an earlier run, and never a seeded code (those
 * have no digit). The letters keep tests that lowercase a code meaningful.
 */
export function uniqueDutyTypeCode() {
  const n = nextDutyTypeCode++ % DUTY_TYPE_CODES;
  const base = CODE_LETTERS.length;
  const letter = (place: number) => CODE_LETTERS[Math.floor(n / base ** place) % base];
  return `${Math.floor(n / base ** 3)}${letter(2)}${letter(1)}${letter(0)}`;
}

function must<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (result.error || result.data == null) {
    throw new Error(`Fixture ${what} failed: ${result.error?.message ?? "no data"}`);
  }
  return result.data as NonNullable<T>;
}

/**
 * Seeding helpers for one test file. Call once, at the top level of the file: it registers an
 * `afterAll` that deletes every fixture created through it.
 */
export function setupFixtures() {
  const db = serviceClient();
  const created = {
    facilities: [] as number[],
    users: [] as string[],
    students: [] as number[],
    groups: [] as number[],
    locations: [] as number[],
    holidayPeriods: [] as number[],
    cycles: [] as number[],
    rollCallTitles: [] as number[],
    rollCallMarks: [] as number[],
  };

  afterAll(async () => {
    // Children go with their parents (members, plan entries, Exceptions, profiles cascade).
    // Locations are restricted by plan entries and Exceptions, so they go last.
    const errors: string[] = [];
    const note = (what: string) => ({ error }: { error: { message: string } | null }) => {
      if (error) errors.push(`${what}: ${error.message}`);
    };
    // Roll calls restrict their titles and marks, so they go before them; their rows cascade.
    if (created.users.length) {
      note("user roll calls")(await db.from("roll_calls").delete().in("started_by", created.users));
    }
    if (created.rollCallTitles.length) {
      note("roll calls")(await db.from("roll_calls").delete().in("title_id", created.rollCallTitles));
      note("roll call titles")(await db.from("roll_call_titles").delete().in("id", created.rollCallTitles));
    }
    if (created.rollCallMarks.length) note("roll call marks")(await db.from("roll_call_marks").delete().in("id", created.rollCallMarks));
    for (const id of created.users) note(`user ${id}`)(await db.auth.admin.deleteUser(id));
    if (created.students.length) note("students")(await db.from("students").delete().in("id", created.students));
    if (created.groups.length) note("groups")(await db.from("groups").delete().in("id", created.groups));
    if (created.holidayPeriods.length) note("holiday periods")(await db.from("holiday_periods").delete().in("id", created.holidayPeriods));
    if (created.cycles.length) note("cycles")(await db.from("cycles").delete().in("id", created.cycles));
    if (created.locations.length) note("locations")(await db.from("locations").delete().in("id", created.locations));
    if (created.facilities.length) {
      note("facility roll calls")(await db.from("roll_calls").delete().in("facility_id", created.facilities));
      note("facility holiday periods")(await db.from("holiday_periods").delete().in("facility_id", created.facilities));
      note("facility notifications")(await db.from("notifications").delete().in("facility_id", created.facilities));
      note("facility scheduled notifications")(
        await db.from("scheduled_notifications").delete().in("facility_id", created.facilities),
      );
      note("facility announcements")(await db.from("announcements").delete().in("facility_id", created.facilities));
      note("facility duty plans")(await db.from("duty_plans").delete().in("facility_id", created.facilities));
      note("facility duty types")(await db.from("duty_types").delete().in("facility_id", created.facilities));
      note("facility duty areas")(await db.from("duty_areas").delete().in("facility_id", created.facilities));
      note("facilities")(await db.from("facilities").delete().in("id", created.facilities));
    }
    if (errors.length) throw new Error(`Fixture cleanup failed:\n${errors.join("\n")}`);
  });

  async function group(kind: "group" | "club", name: string, members: number[], facilityId?: number) {
    const resolvedFacilityId = facilityId ?? (await ownFacilityId());
    const row = must(
      await db
        .from("groups")
        .insert({ name: uniqueName(name), kind, facility_id: resolvedFacilityId, public_id: GENERATED_PUBLIC_ID })
        .select()
        .single(),
      `${kind} ${name}`,
    );
    created.groups.push(row.id);
    if (members.length) {
      must(
        await db
          .from("group_members")
          .insert(
            members.map((student_id) => ({
              group_id: row.id,
              group_kind: kind,
              facility_id: resolvedFacilityId,
              student_id,
            })),
          )
          .select(),
        `${kind} ${name} members`,
      );
    }
    return row;
  }

  /** A Facility with each Module's seeded lists (system locations, Roll call marks, a Duty area). */
  async function facility({
    name = "Facility",
    isActive = true,
  }: {
    name?: string;
    isActive?: boolean;
  } = {}): Promise<Row<"facilities">> {
    const row = must(
      await db
        .from("facilities")
        .insert({
          name: uniqueName(name),
          is_active: isActive,
          public_id: GENERATED_PUBLIC_ID,
          join_code: GENERATED_JOIN_CODE,
        })
        .select()
        .single(),
      `facility ${name}`,
    );
    created.facilities.push(row.id);
    for (const seed of ["schedules_seed_facility", "attendance_seed_facility", "duties_seed_facility"] as const) {
      const { error } = await db.rpc(seed, { p_facility_id: row.id });
      if (error) throw new Error(`Fixture facility ${name}: ${seed} failed: ${error.message}`);
    }
    return row;
  }

  let ownFacility: Promise<Row<"facilities">> | null = null;
  const ownFacilityId = async () => (await (ownFacility ??= facility({ name: "Test file" }))).id;

  async function studentFacilityId(studentId: number): Promise<number> {
    const row = must(await db.from("students").select("facility_id").eq("id", studentId).single(), "student facility");
    return row.facility_id;
  }

  async function user(
    role: Role,
    studentId: number | null = null,
    facilityId?: number | null,
  ): Promise<TestUser> {
    const resolvedFacilityId =
      role === "system_admin"
        ? null
        : facilityId === undefined
          ? await ownFacilityId()
          : facilityId;
    const account = await createAuthUser(db, `Test ${role}`);
    created.users.push(account.id);
    must(
      await db
        .from("profiles")
        .update({ role, student_id: studentId, facility_id: resolvedFacilityId })
        .eq("id", account.id)
        .select()
        .single(),
      `${role} profile`,
    );
    return account;
  }

  return {
    /** The service-role client, for fixtures these helpers don't cover. Bypasses RLS. */
    db,

    /** A Student. The last name gets a random suffix. */
    async student({
      firstName = "Test",
      lastName = "Student",
      isActive = true,
      outsidePaused = false,
      travelMinutes = null,
      facilityId,
    }: {
      firstName?: string;
      lastName?: string;
      isActive?: boolean;
      outsidePaused?: boolean;
      travelMinutes?: number | null;
      facilityId?: number;
    } = {}): Promise<Row<"students">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const row = must(
        await db
          .from("students")
          .insert({
            first_name: firstName,
            last_name: uniqueName(lastName),
            is_active: isActive,
            outside_paused: outsidePaused,
            travel_minutes: travelMinutes,
            facility_id: resolvedFacilityId,
            public_id: GENERATED_PUBLIC_ID,
          })
          .select()
          .single(),
        `student ${firstName}`,
      );
      created.students.push(row.id);
      return row;
    },

    /** A Group (kind `group`), optionally with members. A Student is in at most one Group. */
    group: (name = "Group", members: number[] = [], facilityId?: number): Promise<Row<"groups">> =>
      group("group", name, members, facilityId),

    /** A Club (a group with kind `club`, see docs/CONTEXT.md), optionally with members. */
    club: (name = "Club", members: number[] = [], facilityId?: number): Promise<Row<"groups">> =>
      group("club", name, members, facilityId),

    async location(name = "Location", facilityId?: number): Promise<Row<"locations">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const row = must(
        await db
          .from("locations")
          .insert({ name: uniqueName(name), facility_id: resolvedFacilityId })
          .select()
          .single(),
        `location ${name}`,
      );
      created.locations.push(row.id);
      return row;
    },

    /** A system location (`facility` or `uni`) in `facilityId` (this file's own if omitted). */
    async systemLocation(role: "facility" | "uni", facilityId?: number): Promise<Row<"locations">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      return must(
        await db.from("locations").select().eq("role", role).eq("facility_id", resolvedFacilityId).single(),
        `${role} location`,
      );
    },

    /**
     * The current Schedules settings (holiday mode, Uni plans expected from) for `facilityId`
     * (this file's own if omitted).
     */
    async settings(facilityId?: number): Promise<Row<"schedules_settings">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      return must(
        await db.from("schedules_settings").select().eq("facility_id", resolvedFacilityId).single(),
        "settings",
      );
    },

    /**
     * A Holiday period, days as "YYYY-MM-DD". One that covers today puts Holiday mode in effect for
     * the file's other tests, so tests use days far from today.
     */
    async holidayPeriod(
      firstDay: string,
      lastDay: string,
      name: string | null = null,
      facilityId?: number,
    ): Promise<Row<"holiday_periods">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const row = must(
        await db
          .from("holiday_periods")
          .insert({ first_day: firstDay, last_day: lastDay, name, facility_id: resolvedFacilityId })
          .select()
          .single(),
        "holiday period",
      );
      created.holidayPeriods.push(row.id);
      return row;
    },

    /**
     * A Cycle, days as "YYYY-MM-DD". A Facility's Cycles may not overlap (and alter Attendance
     * defaults when covering today), so a file's tests use separate far-future dates.
     */
    async cycle(firstDay: string, lastDay: string, facilityId?: number): Promise<Row<"cycles">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const row = must(
        await db.from("cycles").insert({ first_day: firstDay, last_day: lastDay, facility_id: resolvedFacilityId }).select().single(),
        "cycle",
      );
      created.cycles.push(row.id);
      return row;
    },

    /** A Uni plan entry. Weekday: 1 = Monday … 7 = Sunday, times ("HH:MM") in facility time. */
    async uniEntry(
      studentId: number,
      { weekday, start, end, title = null }: { weekday: number; start: string; end: string; title?: string | null },
    ): Promise<Row<"student_schedule_entries">> {
      return must(
        await db
          .from("student_schedule_entries")
          .insert({ student_id: studentId, weekday, start_time: start, end_time: end, title })
          .select()
          .single(),
        "Uni plan entry",
      );
    },

    /** An active plan entry of a Group or Club. Times ("HH:MM") in facility time. */
    async groupEntry(
      groupId: number,
      {
        weekday,
        start,
        end,
        locationId,
        title = null,
      }: { weekday: number; start: string; end: string; locationId: number; title?: string | null },
    ): Promise<Row<"group_schedule_entries">> {
      return must(
        await db
          .from("group_schedule_entries")
          .insert({
            group_id: groupId,
            weekday,
            start_time: start,
            end_time: end,
            location_id: locationId,
            title,
          })
          .select()
          .single(),
        "group plan entry",
      );
    },

    /** An Archived plan on a Group or Club, optionally with entries. Cascades when its Group/Club is deleted. */
    async groupPlanArchive(
      groupId: number,
      {
        name = null,
        entries = [],
      }: {
        name?: string | null;
        entries?: { weekday: number; start: string; end: string; locationId: number; title?: string | null }[];
      } = {},
    ): Promise<Row<"group_plan_archives">> {
      const archive = must(
        await db.from("group_plan_archives").insert({ group_id: groupId, name }).select().single(),
        "group plan archive",
      );
      if (entries.length) {
        must(
          await db
            .from("group_plan_archive_entries")
            .insert(
              entries.map((e) => ({
                archive_id: archive.id,
                weekday: e.weekday,
                start_time: e.start,
                end_time: e.end,
                location_id: e.locationId,
                title: e.title ?? null,
              })),
            )
            .select(),
          "group plan archive entries",
        );
      }
      return archive;
    },

    /** An Exception: a one-off Block for one Student. Instants as ISO strings. */
    async exception(
      studentId: number,
      { startsAt, endsAt, locationId, title = "Exception" }: {
        startsAt: string;
        endsAt: string;
        locationId: number;
        title?: string;
      },
    ): Promise<Row<"student_exceptions">> {
      return must(
        await db
          .from("student_exceptions")
          .insert({ student_id: studentId, starts_at: startsAt, ends_at: endsAt, location_id: locationId, title })
          .select()
          .single(),
        "Exception",
      );
    },

    /**
     * A Roll call title, at the end of the list. Roll calls started under it are deleted with it,
     * so a test that starts its Roll calls under its own titles leaves nothing behind.
     */
    async rollCallTitle(
      name = "Roll call",
      { retired = false, facilityId }: { retired?: boolean; facilityId?: number } = {},
    ): Promise<Row<"roll_call_titles">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const row = must(
        await db
          .from("roll_call_titles")
          .insert({
            name: uniqueName(name),
            position: 1000 + created.rollCallTitles.length,
            retired_at: retired ? new Date().toISOString() : null,
            facility_id: resolvedFacilityId,
          })
          .select()
          .single(),
        `roll call title ${name}`,
      );
      created.rollCallTitles.push(row.id);
      return row;
    },

    /** A Roll call mark at the end of the list. Use it only in Roll calls under `rollCallTitle`s. */
    async rollCallMark(
      name = "Late",
      { color = "#7c3aed", retired = false, facilityId }: { color?: string; retired?: boolean; facilityId?: number } = {},
    ): Promise<Row<"roll_call_marks">> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const row = must(
        await db
          .from("roll_call_marks")
          .insert({
            name: uniqueName(name),
            code: uniqueMarkCode(),
            color,
            position: 1000 + created.rollCallMarks.length,
            retired_at: retired ? new Date().toISOString() : null,
            facility_id: resolvedFacilityId,
          })
          .select()
          .single(),
        `roll call mark ${name}`,
      );
      created.rollCallMarks.push(row.id);
      return row;
    },

    /**
     * A saved Roll call under a new `rollCallTitle`, in which `studentId` was given `markId`,
     * started at `startedAt`: for reads of saved marks from outside Attendance, such as student Home.
     */
    async savedRollCall(studentId: number, markId: number, startedAt: string): Promise<number> {
      const resolvedFacilityId = await studentFacilityId(studentId);
      const title = must(
        await db
          .from("roll_call_titles")
          .insert({ name: uniqueName("Saved"), position: 1000 + created.rollCallTitles.length, facility_id: resolvedFacilityId })
          .select()
          .single(),
        "roll call title",
      );
      created.rollCallTitles.push(title.id);
      const { id } = must(
        await db
          .from("roll_calls")
          .insert({ title_id: title.id, public_id: GENERATED_PUBLIC_ID, facility_id: resolvedFacilityId })
          .select("id")
          .single(),
        "roll call",
      );
      must(
        await db
          .from("roll_call_students")
          .insert({ roll_call_id: id, student_id: studentId, mark_id: markId, facility_id: resolvedFacilityId })
          .select(),
        "roll call student",
      );
      must(await db.from("roll_calls").update({ status: "saved" }).eq("id", id).select(), "saved roll call");
      backdateRollCalls({ [id]: startedAt });
      return id;
    },

    /** The seeded Roll call marks (present, absent, excused), by key, for `facilityId` (this file's own if omitted). */
    async seededMarks(facilityId?: number): Promise<Record<"present" | "absent" | "excused", Row<"roll_call_marks">>> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const rows = must(
        await db.from("roll_call_marks").select().eq("facility_id", resolvedFacilityId).not("key", "is", null),
        "seeded marks",
      );
      return Object.fromEntries(rows.map((m) => [m.key, m])) as Record<"present" | "absent" | "excused", Row<"roll_call_marks">>;
    },

    /** Another Facility (boarding house). The name gets a random suffix. */
    facility,

    /** The id of this file's own Facility, created on first use: where fixtures go unless told otherwise. */
    ownFacilityId,

    /** A staff User in `facilityId` (this file's own if omitted). Sign in with `signIn`. */
    staff: (facilityId?: number): Promise<TestUser> => user("staff", null, facilityId),

    /** A Facility admin User in `facilityId` (this file's own if omitted). Sign in with `signIn`. */
    facilityAdmin: (facilityId?: number): Promise<TestUser> => user("facility_admin", null, facilityId),

    /** A platform-only System admin User (`facility_id` always null). Sign in with `signIn`. */
    systemAdmin: (): Promise<TestUser> => user("system_admin", null, null),

    /** A Student account: a User with the `student` role, linked to an active Student. */
    async studentAccount(studentId: number, facilityId?: number): Promise<TestUser> {
      const resolvedFacilityId = facilityId ?? (await studentFacilityId(studentId));
      return user("student", studentId, resolvedFacilityId);
    },

    /**
     * A Roll call taker (ADR 0008): a Student account linked to `studentId` (an active Student)
     * that holds the grant. Withdraw it, or deactivate the Student, through `db`.
     */
    async rollCallTaker(studentId: number, facilityId?: number): Promise<TestUser> {
      const resolvedFacilityId = facilityId ?? (await studentFacilityId(studentId));
      const account = await user("student", studentId, resolvedFacilityId);
      must(await db.from("profiles").update({ roll_call_taker: true }).eq("id", account.id).select().single(), "roll call taker grant");
      return account;
    },

    /**
     * A Guest (ADR 0021) in `facilityId` (this file's own if omitted) with Module access to
     * `modules`; pass `[]` for a Guest without any.
     */
    async guest(modules: string[] = ["laundry"], facilityId?: number): Promise<TestUser> {
      const resolvedFacilityId = facilityId ?? (await ownFacilityId());
      const account = await user("guest", null, resolvedFacilityId);
      if (modules.length) {
        must(
          await db
            .from("module_access")
            .insert(modules.map((module_id) => ({ user_id: account.id, facility_id: resolvedFacilityId, module_id })))
            .select(),
          "Module access",
        );
      }
      return account;
    },

    /** A User still waiting for access: the `pending` role attached to `facilityId` (this file's own if omitted). */
    pendingUser: (facilityId?: number | null): Promise<TestUser> => user("pending", null, facilityId),

    /** A newly signed-in `pending` User with no Facility attached (`facility_id` is null). */
    unassignedPendingUser: (): Promise<TestUser> => user("pending", null, null),
  };
}
