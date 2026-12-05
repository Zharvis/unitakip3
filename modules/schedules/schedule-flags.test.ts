import { describe, expect, it } from "vitest";
import {
  SCHEDULE_FLAGS,
  countScheduleFlags,
  scheduleFlagFilter,
  scheduleFlags,
  type ScheduleFlagStudent,
} from "@/modules/schedules/schedule-flags";

/** An active student whose schedule data is all on file. */
const complete: ScheduleFlagStudent = {
  isActive: true,
  uniEntries: 4,
  latestSubmission: null,
  travelMinutes: 30,
  outsidePaused: false,
  uniPlanOutOfDate: false,
};

const flags = (s: Partial<ScheduleFlagStudent>) => [...scheduleFlags({ ...complete, ...s })].sort();

describe("scheduleFlags", () => {
  it("offers No Uni plan, Out of date, No Travel time and Paused, in that order", () => {
    expect(SCHEDULE_FLAGS).toEqual(["noUniPlan", "outOfDate", "noTravelTime", "paused"]);
  });

  it("flags nothing for an active student with everything on file", () => {
    expect(flags({})).toEqual([]);
  });

  it("flags an empty Uni plan as No Uni plan, unless staff confirmed an empty submission", () => {
    expect(flags({ uniEntries: 0 })).toEqual(["noUniPlan"]);
    expect(flags({ uniEntries: 0, latestSubmission: "pending" })).toEqual(["noUniPlan"]);
    expect(flags({ uniEntries: 0, latestSubmission: "rejected" })).toEqual(["noUniPlan"]);
    expect(flags({ uniEntries: 0, latestSubmission: "confirmed" })).toEqual([]);
  });

  it("flags an out-of-date Uni plan, a missing Travel time and a paused Uni plan", () => {
    expect(flags({ uniPlanOutOfDate: true })).toEqual(["outOfDate"]);
    expect(flags({ travelMinutes: null })).toEqual(["noTravelTime"]);
    expect(flags({ travelMinutes: 0 })).toEqual([]);
    expect(flags({ outsidePaused: true })).toEqual(["paused"]);
  });

  it("combines every flag that applies", () => {
    expect(flags({ uniEntries: 0, uniPlanOutOfDate: true, travelMinutes: null, outsidePaused: true })).toEqual([
      "noTravelTime",
      "noUniPlan",
      "outOfDate",
      "paused",
    ]);
  });

  it("flags nothing for an inactive student, whatever is missing", () => {
    expect(
      flags({ isActive: false, uniEntries: 0, uniPlanOutOfDate: true, travelMinutes: null, outsidePaused: true }),
    ).toEqual([]);
  });
});

describe("countScheduleFlags", () => {
  it("counts the students with each flag, zero for a flag nobody has", () => {
    const counts = countScheduleFlags([
      scheduleFlags({ ...complete, uniEntries: 0, travelMinutes: null }),
      scheduleFlags({ ...complete, uniEntries: 0 }),
      scheduleFlags(complete),
      scheduleFlags({ ...complete, isActive: false, outsidePaused: true }),
    ]);
    expect(counts).toEqual({ noUniPlan: 2, outOfDate: 0, noTravelTime: 1, paused: 0 });
  });
});

describe("scheduleFlagFilter", () => {
  it("reads one schedule flag from the URL and nothing else", () => {
    expect(scheduleFlagFilter("paused")).toBe("paused");
    expect(scheduleFlagFilter("outOfDate")).toBe("outOfDate");
    // The roster flags belong to the Students list, not here.
    expect(scheduleFlagFilter("noGroup")).toBeNull();
    expect(scheduleFlagFilter("noAccount")).toBeNull();
    expect(scheduleFlagFilter(undefined)).toBeNull();
    expect(scheduleFlagFilter(["paused", "noUniPlan"])).toBeNull();
    expect(scheduleFlagFilter("")).toBeNull();
  });
});
