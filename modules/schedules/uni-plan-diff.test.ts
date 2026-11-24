import { describe, expect, it } from "vitest";
import type { PlanEntry } from "@/modules/schedules/plan-entry";
import { diffUniPlan } from "@/modules/schedules/uni-plan-diff";

const e = (weekday: number, start_time: string, end_time: string, title: string | null = null): PlanEntry => ({
  weekday,
  start_time,
  end_time,
  title,
});

describe("diffUniPlan", () => {
  it("reports identical plans as unchanged", () => {
    const plan = [e(1, "08:00", "10:00", "Maths"), e(3, "12:00", "14:00")];
    expect(diffUniPlan(plan, [...plan])).toEqual({ added: [], removed: [], changed: [], unchanged: plan });
  });

  it("pairs same times with a different title as changed", () => {
    const from = e(1, "08:00", "10:00", "Maths");
    const to = e(1, "08:00", "10:00", "Physics");
    expect(diffUniPlan([from], [to])).toMatchObject({ changed: [{ from, to }], added: [], removed: [] });
  });

  it("pairs the same title with overlapping times as changed", () => {
    const from = e(2, "08:00", "10:00", "Maths");
    const to = e(2, "09:00", "11:00", "Maths");
    expect(diffUniPlan([from], [to]).changed).toEqual([{ from, to }]);
  });

  it("prefers a same-title pairing over another overlapping entry", () => {
    const maths = e(2, "08:00", "10:00", "Maths");
    const lab = e(2, "08:30", "09:30", "Lab");
    const moved = e(2, "09:00", "11:00", "Maths");
    const diff = diffUniPlan([lab, maths], [moved]);
    expect(diff.changed).toEqual([{ from: maths, to: moved }]);
    expect(diff.removed).toEqual([lab]);
  });

  it("never pairs entries on different weekdays", () => {
    const from = e(1, "08:00", "10:00", "Maths");
    const to = e(2, "08:00", "10:00", "Maths");
    expect(diffUniPlan([from], [to])).toMatchObject({ added: [to], removed: [from], changed: [] });
  });

  it("orders each list by weekday and time", () => {
    const a = e(3, "08:00", "09:00");
    const b = e(1, "10:00", "11:00");
    const c = e(1, "08:00", "09:00");
    expect(diffUniPlan([], [a, b, c]).added).toEqual([c, b, a]);
  });
});
