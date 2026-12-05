// Schedules' Student badges on the Students list, read as the list reads them: through the Module
// registry, for a set of Students, against the local stack and the real locale messages.
import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import { studentBadges } from "@/modules/registry";
import * as submissions from "@/modules/schedules/uni-plan-submission";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);

let staff: UserClient;

beforeAll(async () => {
  staff = await signIn(await fx.staff());
});

/** Sends an empty Uni plan submission as the Student's own account. */
async function submitPlan(studentId: number) {
  return submissions.submit(await signIn(await fx.studentAccount(studentId)), "[]");
}

describe("Schedules' Student badges", () => {
  test("mark a Student with a pending Uni plan submission and one whose Uni plan is paused", async () => {
    const pending = await fx.student();
    const paused = await fx.student({ outsidePaused: true });
    const both = await fx.student({ outsidePaused: true });
    const neither = await fx.student();
    await submitPlan(pending.id);
    await submitPlan(both.id);

    const badges = await studentBadges(staff, i18n, [pending.id, paused.id, both.id, neither.id]);

    expect(badges.get(pending.id)).toEqual([{ label: "New plan", tone: "warn" }]);
    expect(badges.get(paused.id)).toEqual([{ label: "plan paused", tone: "warn" }]);
    expect(badges.get(both.id)).toEqual([
      { label: "New plan", tone: "warn" },
      { label: "plan paused", tone: "warn" },
    ]);
    expect(badges.has(neither.id)).toBe(false);
  });

  test("drop the pending badge once the submission is reviewed", async () => {
    const student = await fx.student();
    const id = await submitPlan(student.id);
    expect(await studentBadges(staff, i18n, [student.id])).toEqual(
      new Map([[student.id, [{ label: "New plan", tone: "warn" }]]]),
    );

    await submissions.confirm(staff, id);

    expect(await studentBadges(staff, i18n, [student.id])).toEqual(new Map());
  });

  test("cover only the Students asked for", async () => {
    const asked = await fx.student({ outsidePaused: true });
    const other = await fx.student({ outsidePaused: true });

    const badges = await studentBadges(staff, i18n, [asked.id]);

    expect([...badges.keys()]).toEqual([asked.id]);
    expect(badges.has(other.id)).toBe(false);
  });

  test("show a Student account and a Roll call taker no other Student's badges", async () => {
    const [own, taking, other] = await Promise.all([
      fx.student(),
      fx.student(),
      fx.student({ outsidePaused: true }),
    ]);
    await submitPlan(other.id);
    const account = await signIn(await fx.studentAccount(own.id));
    const taker = await signIn(await fx.rollCallTaker(taking.id));
    const ids = [own.id, taking.id, other.id];
    // The other Student has both badges, as staff read them.
    expect((await studentBadges(staff, i18n, ids)).get(other.id)).toHaveLength(2);

    expect((await studentBadges(account, i18n, ids)).has(other.id)).toBe(false);
    expect((await studentBadges(taker, i18n, ids)).has(other.id)).toBe(false);
  });
});
