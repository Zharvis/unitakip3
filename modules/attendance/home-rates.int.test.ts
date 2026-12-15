// Staff Home's attendance rates (`homeRates`) against the local stack: only saved Roll calls
// count, today and the week are facility-local, and the trend pairs each of the last 7 days with
// the same weekday a week earlier. The database
// is shared, so every number is compared with a baseline read before the test's own Roll calls
// (and the baseline is only exact when nothing else changes concurrently).
import { beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, shiftDayKey } from "@/lib/time";
import { homeRates, TREND_DAYS } from "@/modules/attendance/home-rates";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  [staff, marks] = await Promise.all([fx.staff().then(signIn), fx.seededMarks()]);
});

/** Takes a Roll call of `marked` students, saved unless `open`. */
async function take(marked: [studentId: number, markId: number][], { open = false } = {}) {
  const title = await fx.rollCallTitle("Home rates");
  const { id } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) await rollCalls.setMark(staff, id, studentId, markId);
  if (!open) await rollCalls.save(staff, id);
  return id;
}

describe("homeRates", () => {
  test("a Roll call that is still open is ignored, and counts once it is saved", async () => {
    const now = new Date();
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    await take([[ben.id, marks.present.id]]); // so today has a rate whatever else is in the database
    const before = (await homeRates(staff, now))!;

    const id = await take([[ada.id, marks.absent.id]], { open: true });
    expect(await homeRates(staff, now)).toEqual(before);

    await rollCalls.save(staff, id);
    const after = (await homeRates(staff, now))!;
    // An absent mark counts 0%, so the day's and the week's rates fall.
    expect(after.today.percent!).toBeLessThan(before.today.percent!);
    expect(after.week.percent!).toBeLessThan(before.week.percent!);
    expect(after.trend.at(-1)!.current.percent!).toBeLessThan(before.trend.at(-1)!.current.percent!);
  });

  test("pairs the last 7 facility-local days, ending today, with the 7 before, with today and the week as the Monday-to-Sunday period", async () => {
    const now = new Date();
    const rates = (await homeRates(staff, now))!;
    const today = localDayKey(now);
    expect(rates.trend).toHaveLength(TREND_DAYS / 2);
    expect(rates.trend.at(-1)!.current.day).toBe(today);
    expect(rates.trend.at(-1)!.previous.day).toBe(shiftDayKey(today, -7));
    expect(rates.trend[0].previous.day).toBe(shiftDayKey(today, 1 - TREND_DAYS));
    expect(rates.trendPeriod).toEqual({ from: shiftDayKey(today, 1 - TREND_DAYS), to: today });
    expect(rates.today.period).toEqual({ from: today, to: today });
    expect(rates.week.period.to).toBe(shiftDayKey(rates.week.period.from, 6));
    expect(rates.levels).toEqual(expect.objectContaining({ lower: expect.any(Number), upper: expect.any(Number) }));
  });

  test("a saved Roll call backdated into the trend shows on its own day, and a day without one stays a gap", async () => {
    const now = new Date();
    const threeDaysAgo = shiftDayKey(localDayKey(now), -3);
    const tenDaysAgo = shiftDayKey(localDayKey(now), -10);
    const student = await fx.student();
    const [recent, weekBefore] = [await take([[student.id, marks.present.id]]), await take([[student.id, marks.present.id]])];
    backdateRollCalls({ [recent]: `${threeDaysAgo}T10:00:00Z`, [weekBefore]: `${tenDaysAgo}T10:00:00Z` });

    const rates = (await homeRates(staff, now))!;
    expect(rates.trend.find((d) => d.current.day === threeDaysAgo)!.current.percent).not.toBeNull();
    expect(rates.trend.find((d) => d.previous.day === tenDaysAgo)!.previous.percent).not.toBeNull();
    // A Roll call 20 days back is outside the 14 days.
    const old = await take([[student.id, marks.absent.id]]);
    backdateRollCalls({ [old]: `${shiftDayKey(localDayKey(now), -20)}T10:00:00Z` });
    const again = (await homeRates(staff, now))!;
    expect(again.trend).toEqual(rates.trend);
  });
});
