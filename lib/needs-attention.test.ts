import { describe, expect, it } from "vitest";
import { attentionFilter, countAttention, needsAttention, type AttentionStudent } from "@/lib/needs-attention";

/** An active student with nothing missing: a Uni plan, Travel time, a Group and an account. */
const complete: AttentionStudent = {
  isActive: true,
  uniEntries: 4,
  latestSubmission: null,
  travelMinutes: 30,
  groupKinds: ["group"],
  hasAccount: true,
  outsidePaused: false,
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
      noTravelTime: 2,
      noGroup: 0,
      noAccount: 0,
      paused: 0,
    });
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
