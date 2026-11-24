import { describe, expect, it } from "vitest";
import { attentionFilter, countAttention, isOutOfDate, needsAttention, type AttentionStudent } from "@/modules/schedules/needs-attention";

/** An active student with nothing missing: a Uni plan, Travel time, a Group and an account. */
const complete: AttentionStudent = {
  isActive: true,
  uniEntries: 4,
  latestSubmission: null,
  travelMinutes: 30,
  groupKinds: ["group"],
  hasAccount: true,
  outsidePaused: false,
  uniPlanOutOfDate: false,
};

const flags = (s: Partial<AttentionStudent>) => [...needsAttention({ ...complete, ...s })].sort();

describe("needsAttention", () => {
  it("flags nothing for an active student with everything on file", () => {
    expect(flags({})).toEqual([]);
  });

  it("flags an empty Uni plan as no Uni plan", () => {
    expect(flags({ uniEntries: 0 })).toEqual(["noUniPlan"]);
  });

  it("flags an empty Uni plan after a rejected or withdrawn submission, or with one pending", () => {
    expect(flags({ uniEntries: 0, latestSubmission: "rejected" })).toEqual(["noUniPlan"]);
    expect(flags({ uniEntries: 0, latestSubmission: "withdrawn" })).toEqual(["noUniPlan"]);
    expect(flags({ uniEntries: 0, latestSubmission: "pending" })).toEqual(["noUniPlan"]);
  });

  it("doesn't flag an empty Uni plan that staff confirmed from an empty submission", () => {
    expect(flags({ uniEntries: 0, latestSubmission: "confirmed" })).toEqual([]);
  });

  it("flags a student without a Travel time", () => {
    expect(flags({ travelMinutes: null })).toEqual(["noTravelTime"]);
  });

  it("flags a student in no Group, even when they are in Clubs", () => {
    expect(flags({ groupKinds: [] })).toEqual(["noGroup"]);
    expect(flags({ groupKinds: ["club", "club"] })).toEqual(["noGroup"]);
    expect(flags({ groupKinds: ["club", "group"] })).toEqual([]);
  });

  it("flags a student without a linked Student account", () => {
    expect(flags({ hasAccount: false })).toEqual(["noAccount"]);
  });

  it("flags a paused Uni plan", () => {
    expect(flags({ outsidePaused: true })).toEqual(["paused"]);
  });

  it("combines every flag that applies", () => {
    expect(
      flags({ uniEntries: 0, travelMinutes: null, groupKinds: [], hasAccount: false, outsidePaused: true }),
    ).toEqual(["noAccount", "noGroup", "noTravelTime", "noUniPlan", "paused"]);
  });

  it("flags nothing for an inactive student, however much is missing", () => {
    expect(
      flags({
        isActive: false,
        uniEntries: 0,
        travelMinutes: null,
        groupKinds: [],
        hasAccount: false,
        outsidePaused: true,
      }),
    ).toEqual([]);
  });
});

describe("countAttention", () => {
  it("counts the students with each flag, zero for a flag nobody has", () => {
    const students = [
      { ...complete, uniEntries: 0, travelMinutes: null },
      { ...complete, travelMinutes: null },
      { ...complete, isActive: false, travelMinutes: null },
      complete,
    ];
    expect(countAttention(students.map(needsAttention))).toEqual({
      noUniPlan: 1,
      outOfDate: 0,
      noTravelTime: 2,
      noGroup: 0,
      noAccount: 0,
      paused: 0,
    });
  });
});

describe("isOutOfDate", () => {
  it("flags nothing while no date is set, even a plan that was never entered", () => {
    expect(isOutOfDate(null, null, true)).toBe(false);
    expect(isOutOfDate(null, "2020-01-01T10:00:00Z", true)).toBe(false);
  });

  it("flags a plan that was never entered once a date is set", () => {
    expect(isOutOfDate("2026-10-01", null, true)).toBe(true);
  });

  it("flags a plan last changed on an earlier day, not one changed on or after the day", () => {
    expect(isOutOfDate("2026-10-01", "2026-09-15T12:00:00Z", true)).toBe(true);
    expect(isOutOfDate("2026-10-01", "2026-10-01T12:00:00Z", true)).toBe(false);
    expect(isOutOfDate("2026-10-01", "2026-11-02T08:00:00Z", true)).toBe(false);
  });

  it("starts the day at midnight in facility time, not UTC", () => {
    // 1 October 00:00 in Berlin (summer time) is 30 September 22:00 UTC.
    expect(isOutOfDate("2026-10-01", "2026-09-30T21:59:59Z", true)).toBe(true);
    expect(isOutOfDate("2026-10-01", "2026-09-30T22:00:00Z", true)).toBe(false);
    // 1 March 00:00 in Berlin (winter time) is 28 February 23:00 UTC.
    expect(isOutOfDate("2027-03-01", "2027-02-28T22:59:59Z", true)).toBe(true);
    expect(isOutOfDate("2027-03-01", "2027-02-28T23:00:00Z", true)).toBe(false);
  });

  it("never flags an inactive Student's plan", () => {
    expect(isOutOfDate("2026-10-01", null, false)).toBe(false);
    expect(isOutOfDate("2026-10-01", "2026-09-15T12:00:00Z", false)).toBe(false);
  });
});

describe("needsAttention: out of date", () => {
  it("flags an out-of-date Uni plan", () => {
    expect(flags({ uniPlanOutOfDate: true })).toEqual(["outOfDate"]);
  });

  it("doesn't flag an inactive student's out-of-date plan", () => {
    expect(flags({ isActive: false, uniPlanOutOfDate: true })).toEqual([]);
  });
});

describe("attentionFilter", () => {
  it("reads a known flag from the URL", () => {
    expect(attentionFilter("noTravelTime")).toBe("noTravelTime");
  });

  it("reads anything else as no filter", () => {
    expect(attentionFilter(undefined)).toBeNull();
    expect(attentionFilter("")).toBeNull();
    expect(attentionFilter("toString")).toBeNull();
    expect(attentionFilter(["noGroup", "paused"])).toBeNull();
  });
});
