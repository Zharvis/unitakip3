import { describe, expect, it } from "vitest";
import { uniPlanRows, uniPlanSort, uniPlansHref, type UniPlanStudent } from "@/modules/schedules/uni-plan-rows";

const compare = new Intl.Collator("en").compare;

const GROUP_A = { id: 1, name: "Group A", color: "#111111", kind: "group" as const };
const GROUP_B = { id: 2, name: "Group B", color: "#222222", kind: "group" as const };
const CHESS = { id: 10, name: "Chess", color: "#444444", kind: "club" as const };

/** An active student with a current Uni plan and nothing missing. */
function student(id: number, name: string, over: Partial<UniPlanStudent> = {}): UniPlanStudent {
  return {
    id,
    name,
    groups: [],
    lastChanged: "2026-03-01T10:00:00Z",
    isActive: true,
    uniEntries: 4,
    latestSubmission: null,
    travelMinutes: 30,
    outsidePaused: false,
    uniPlanOutOfDate: false,
    ...over,
  };
}

const NONE = { groupId: null, flag: null, sort: null };
const names = (rows: readonly { name: string }[]) => rows.map((r) => r.name);

describe("uniPlanRows", () => {
  it("gives each row the student's name, Group, entries, last change and schedule flags", () => {
    const { rows } = uniPlanRows(
      [
        student(1, "Ali Demir", { groups: [CHESS, GROUP_A], uniEntries: 6, lastChanged: "2026-02-03T08:00:00Z" }),
        student(2, "Berk Yilmaz", {
          groups: [CHESS],
          uniEntries: 0,
          lastChanged: null,
          outsidePaused: true,
          uniPlanOutOfDate: true,
        }),
      ],
      NONE,
      compare,
    );

    expect(rows).toEqual([
      { id: 1, name: "Ali Demir", group: GROUP_A, uniEntries: 6, lastChanged: "2026-02-03T08:00:00Z", flags: [] },
      // A Club is not a Group; the flags come in the order the section offers them.
      { id: 2, name: "Berk Yilmaz", group: null, uniEntries: 0, lastChanged: null, flags: ["noUniPlan", "outOfDate", "paused"] },
    ]);
  });

  it("lists only active students, A–Z by name", () => {
    const { rows, counts } = uniPlanRows(
      [
        student(1, "Zeynep Kaya"),
        student(2, "Can Arslan", { isActive: false, uniEntries: 0, travelMinutes: null }),
        student(3, "Ali Demir"),
      ],
      NONE,
      compare,
    );

    expect(names(rows)).toEqual(["Ali Demir", "Zeynep Kaya"]);
    // The inactive student has no flags to count.
    expect(counts).toEqual({ noUniPlan: 0, outOfDate: 0, noTravelTime: 0, paused: 0 });
  });

  it("sorts by last change, oldest or newest first, with never as the oldest and ties by name", () => {
    const students = [
      student(1, "Newer", { lastChanged: "2026-06-01T10:00:00Z" }),
      student(2, "Never B", { lastChanged: null }),
      student(3, "Older", { lastChanged: "2026-01-01T10:00:00Z" }),
      student(4, "Never A", { lastChanged: null }),
    ];

    expect(names(uniPlanRows(students, { ...NONE, sort: "asc" }, compare).rows)).toEqual(["Never A", "Never B", "Older", "Newer"]);
    expect(names(uniPlanRows(students, { ...NONE, sort: "desc" }, compare).rows)).toEqual(["Newer", "Older", "Never A", "Never B"]);
  });

  it("narrows to the members of the picked Group or Club, and counts the flags within it", () => {
    const students = [
      student(1, "Ali Demir", { groups: [GROUP_A, CHESS], travelMinutes: null }),
      student(2, "Berk Yilmaz", { groups: [GROUP_A], uniEntries: 0 }),
      student(3, "Can Arslan", { groups: [GROUP_B, CHESS], uniEntries: 0 }),
      student(4, "Deniz Ak", { uniEntries: 0 }),
    ];

    const all = uniPlanRows(students, NONE, compare);
    expect(names(all.rows)).toEqual(["Ali Demir", "Berk Yilmaz", "Can Arslan", "Deniz Ak"]);
    expect(all.counts).toEqual({ noUniPlan: 3, outOfDate: 0, noTravelTime: 1, paused: 0 });

    const groupA = uniPlanRows(students, { ...NONE, groupId: GROUP_A.id }, compare);
    expect(names(groupA.rows)).toEqual(["Ali Demir", "Berk Yilmaz"]);
    expect(groupA.counts).toEqual({ noUniPlan: 1, outOfDate: 0, noTravelTime: 1, paused: 0 });

    const chess = uniPlanRows(students, { ...NONE, groupId: CHESS.id }, compare);
    expect(names(chess.rows)).toEqual(["Ali Demir", "Can Arslan"]);
    expect(chess.counts).toEqual({ noUniPlan: 1, outOfDate: 0, noTravelTime: 1, paused: 0 });
  });

  it("narrows to the students with the picked flag, while the counts stay those of the Group filter", () => {
    const students = [
      student(1, "Ali Demir", { groups: [GROUP_A], outsidePaused: true }),
      student(2, "Berk Yilmaz", { groups: [GROUP_A], uniEntries: 0, outsidePaused: true }),
      student(3, "Can Arslan", { groups: [GROUP_A] }),
      student(4, "Deniz Ak", { groups: [GROUP_B], outsidePaused: true }),
    ];

    const { rows, counts } = uniPlanRows(students, { groupId: GROUP_A.id, flag: "paused", sort: null }, compare);

    expect(names(rows)).toEqual(["Ali Demir", "Berk Yilmaz"]);
    expect(counts).toEqual({ noUniPlan: 1, outOfDate: 0, noTravelTime: 0, paused: 2 });
  });
});

describe("uniPlanSort", () => {
  it("reads the sort from the URL, none for anything else", () => {
    expect(uniPlanSort("asc")).toBe("asc");
    expect(uniPlanSort("desc")).toBe("desc");
    expect(uniPlanSort(undefined)).toBeNull();
    expect(uniPlanSort("name")).toBeNull();
    expect(uniPlanSort(["asc", "desc"])).toBeNull();
  });
});

describe("uniPlansHref", () => {
  it("is the section's URL with the Group filter, flag filter and sort that are set", () => {
    expect(uniPlansHref({ group: null, attention: null, sort: null })).toBe("/submissions");
    expect(uniPlansHref({ group: 7, attention: null, sort: null })).toBe("/submissions?group=7");
    expect(uniPlansHref({ group: 7, attention: "outOfDate", sort: "desc" })).toBe(
      "/submissions?group=7&attention=outOfDate&sort=desc",
    );
  });
});
