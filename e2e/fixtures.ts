// Fixtures for the e2e tests (`pnpm test:e2e`, see playwright.config.ts).
//
// Every test gets its own Facility: its Students, Roll calls and Uni plans are the only ones its
// staff see, so a test never meets the seed, `pnpm dev` data or another test running beside it.
// Rows are written with a service-role client and deleted after the test, also when it fails.
// Users are signed in by putting a session cookie into a fresh browser context, so no test goes
// through the Google sign-in or the dev-only login buttons.
//
//   test("…", async ({ seed, signedIn }) => {
//     const facility = await seed.facility();
//     const staff = await seed.user("staff", facility.id);
//     const page = await signedIn(staff);
//   });
//
// integration/fixtures.ts does the same for the integration tests; it depends on vitest, so this
// file keeps its own copy of the few helpers these tests need.
import { randomUUID } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { GENERATED_JOIN_CODE, GENERATED_PUBLIC_ID } from "@/lib/supabase";
import { createI18n, type MessageKey, type MessageValues } from "@/lib/i18n/core";
import type { LocaleSettings } from "@/lib/i18n/config";
import { LOCALE_COOKIE } from "@/lib/i18n/config";
import trLocale from "@/locales/tr/locale.json";
import trMessages from "@/locales/tr/messages.json";

type Tables = Database["public"]["Tables"];
type Row<T extends keyof Tables> = Tables[T]["Row"];
type Role = Database["public"]["Enums"]["app_role"];

export type TestUser = { id: string; email: string; password: string };

const env = () => ({
  url: process.env.TEST_SUPABASE_URL!,
  publishableKey: process.env.TEST_SUPABASE_PUBLISHABLE_KEY!,
  secretKey: process.env.TEST_SUPABASE_SECRET_KEY!,
});

/** The app's default language: tests read accessible names from its messages, never spell them out. */
const LOCALE = "tr";
const i18n = createI18n({ ...trLocale, code: LOCALE } as LocaleSettings, trMessages);
export const t = (key: MessageKey, values?: MessageValues) => i18n.t(key, values);

/** A name with a random suffix, as in integration/fixtures.ts. */
export const uniqueName = (name: string) => `${name} #${randomUUID().slice(0, 8)}`;

function must<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (result.error || result.data == null) {
    throw new Error(`Fixture ${what} failed: ${result.error?.message ?? "no data"}`);
  }
  return result.data as NonNullable<T>;
}

function seeding() {
  const { url, secretKey } = env();
  const db = createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const created = { facilities: [] as number[], users: [] as string[], students: [] as number[] };

  async function cleanup() {
    const errors: string[] = [];
    const note = (what: string) => ({ error }: { error: { message: string } | null }) => {
      if (error) errors.push(`${what}: ${error.message}`);
    };
    // Roll calls restrict their titles and marks; Students take their plans, submissions and
    // Roll call rows with them; the Facility takes its seeded lists.
    if (created.facilities.length) {
      note("roll calls")(await db.from("roll_calls").delete().in("facility_id", created.facilities));
    }
    for (const id of created.users) note(`user ${id}`)(await db.auth.admin.deleteUser(id));
    if (created.students.length) note("students")(await db.from("students").delete().in("id", created.students));
    if (created.facilities.length) {
      for (const table of [
        "notifications",
        "scheduled_notifications",
        "announcements",
        "duty_plans",
        "duty_types",
        "duty_areas",
        "roll_call_titles",
      ] as const) {
        note(table)(await db.from(table).delete().in("facility_id", created.facilities));
      }
      note("facilities")(await db.from("facilities").delete().in("id", created.facilities));
    }
    if (errors.length) throw new Error(`Fixture cleanup failed:\n${errors.join("\n")}`);
  }

  const seed = {
    /** The service-role client, for anything these helpers don't cover. Bypasses RLS. */
    db,

    /** A Facility with the lists every new Facility gets (system locations, marks, Duty area). */
    async facility(): Promise<Row<"facilities">> {
      const row = must(
        await db
          .from("facilities")
          .insert({ name: uniqueName("E2E"), public_id: GENERATED_PUBLIC_ID, join_code: GENERATED_JOIN_CODE })
          .select()
          .single(),
        "facility",
      );
      created.facilities.push(row.id);
      for (const fn of ["schedules_seed_facility", "attendance_seed_facility", "duties_seed_facility"] as const) {
        const { error } = await db.rpc(fn, { p_facility_id: row.id });
        if (error) throw new Error(`Fixture ${fn} failed: ${error.message}`);
      }
      return row;
    },

    /** An active Student in `facilityId`. The last name gets a random suffix. */
    async student(facilityId: number, firstName = "Ada"): Promise<Row<"students">> {
      const row = must(
        await db
          .from("students")
          .insert({
            first_name: firstName,
            last_name: uniqueName("E2E"),
            facility_id: facilityId,
            public_id: GENERATED_PUBLIC_ID,
          })
          .select()
          .single(),
        `student ${firstName}`,
      );
      created.students.push(row.id);
      return row;
    },

    /**
     * A User with `role` in `facilityId`, linked to `studentId` for a Student account. Onboarding
     * counts as done, so its dialog never covers the page.
     */
    async user(role: Role, facilityId: number, studentId: number | null = null): Promise<TestUser> {
      const email = `e2e-${randomUUID()}@example.test`;
      const password = randomUUID();
      const { data, error } = await db.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: `E2E ${role}` },
      });
      if (error || !data.user) throw new Error(`Fixture user failed: ${error?.message ?? "no user"}`);
      created.users.push(data.user.id);
      must(
        await db
          .from("profiles")
          .update({ role, facility_id: facilityId, student_id: studentId, onboarded_at: new Date().toISOString() })
          .eq("id", data.user.id)
          .select()
          .single(),
        `${role} profile`,
      );
      return { id: data.user.id, email, password };
    },

    /** The marks every Facility starts with (present, absent, excused), by key. */
    async seededMarks(facilityId: number): Promise<Record<"present" | "absent" | "excused", Row<"roll_call_marks">>> {
      const rows = must(
        await db.from("roll_call_marks").select().eq("facility_id", facilityId).not("key", "is", null),
        "seeded marks",
      );
      return Object.fromEntries(rows.map((m) => [m.key, m])) as Record<"present" | "absent" | "excused", Row<"roll_call_marks">>;
    },

    /** A Roll call title at the end of `facilityId`'s list. */
    async rollCallTitle(facilityId: number): Promise<Row<"roll_call_titles">> {
      return must(
        await db
          .from("roll_call_titles")
          .insert({ name: uniqueName("E2E roll call"), position: 1000, facility_id: facilityId })
          .select()
          .single(),
        "roll call title",
      );
    },
  };

  return { seed, cleanup };
}

/**
 * The cookies the app's Supabase client reads for `user`'s session: signs in on a server client
 * like the app's (utils/supabase/server.ts) and keeps what it would have set.
 */
async function sessionCookies(user: TestUser) {
  const { url, publishableKey } = env();
  const jar = new Map<string, string>();
  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw new Error(`Sign-in as ${user.email} failed: ${error.message}`);
  return [...jar].map(([name, value]) => ({ name, value }));
}

type Fixtures = {
  seed: ReturnType<typeof seeding>["seed"];
  /** A page in a new browser context, signed in as `user`, in the default language. */
  signedIn: (user: TestUser) => Promise<Page>;
};

export const test = base.extend<Fixtures>({
  // Playwright passes the test to a fixture as `use`; `provide` keeps the React hooks lint rule
  // from taking it for React's use(). What follows it runs after the test, also when it failed.
  seed: async ({}, provide) => {
    const { seed, cleanup } = seeding();
    await provide(seed);
    await cleanup();
  },

  signedIn: async ({ browser, baseURL }, provide) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await provide(async (user) => {
      const context = await browser.newContext();
      contexts.push(context);
      const cookies = [{ name: LOCALE_COOKIE, value: LOCALE }, ...(await sessionCookies(user))];
      await context.addCookies(cookies.map((c) => ({ ...c, url: baseURL! })));
      return context.newPage();
    });
    for (const context of contexts) await context.close();
  },
});

export { expect } from "@playwright/test";
