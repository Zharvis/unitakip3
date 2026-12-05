// The Roster's tile on Home (lib/roster-summary.ts), against the local stack, signed in as staff so
// RLS applies. The count is facility-wide and other test runs on the shared stack change it too, so
// the tests compare a before and an after read around their own fixtures instead of absolute numbers.
import { beforeAll, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { rosterSummary } from "@/lib/roster-summary";
import * as students from "@/lib/students";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

/** The number in the line ("12 active students"). */
const activeStudents = (line: string) => Number(/^(\d+) active students?$/.exec(line)?.[1]);
const count = async () => activeStudents((await rosterSummary(staff, i18n)).line);

test("says how many Students are active", async () => {
  const before = await count();
  expect(before).toBeGreaterThanOrEqual(0);

  await fx.student();
  await fx.student();

  expect(await count()).toBe(before + 2);
});

test("leaves out an inactive Student", async () => {
  const student = await fx.student();
  const before = await count();

  await students.setActive(staff, [student.id], false);

  expect(await count()).toBe(before - 1);
});

test("counts no other Student for a Student account or a Roll call taker", async () => {
  const [own, taking] = await Promise.all([fx.student(), fx.student()]);
  const account = await signIn(await fx.studentAccount(own.id));
  const taker = await signIn(await fx.rollCallTaker(taking.id));
  const seen = async (client: UserClient) => activeStudents((await rosterSummary(client, i18n)).line);
  const before = await count();

  await fx.student();
  await fx.student();

  // Staff see the two new Students; neither account sees more than the Student it is linked to.
  expect(await count()).toBe(before + 2);
  expect(await seen(account)).toBeLessThanOrEqual(1);
  expect(await seen(taker)).toBeLessThanOrEqual(1);
});
