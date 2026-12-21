import { describe, expect, it } from "vitest";
import type { DutyType } from "./duty-types-validation";
import type {
  DraftRoundColumn,
  DutyPlanMeta,
  DutyPlanStudent,
  PublishedRound,
} from "./plans-model";
import {
  buildCoverage,
  buildDraftPickerOptions,
  cellMatchesHighlight,
  formatRoundHeading,
  nextFairnessSort,
  projectDutiesWorkspace,
  projectRoundReadout,
  type DutiesFilter,
  type DutiesLocale,
  type RoundMatrixGroup,
} from "./workspace-model";

const enLocale: DutiesLocale = {
  locale: "en",
  dateFormat: "DD.MM.YYYY",
  compare: (a, b) => a.localeCompare(b, "en"),
  formatFullName: (s) => `${s.firstName} ${s.lastName}`,
  formatDate: (iso) => iso.slice(0, 10),
  formatNumber: String,
};

const emptyFilter: DutiesFilter = { groupId: null, search: "", unassignedOnly: false };

const dutyType = (
  id: number,
  code: string,
  name: string,
  opts: Partial<
    Pick<DutyType, "position" | "retiredAt" | "areaId" | "areaName" | "areaPosition" | "description">
  > = {},
): DutyType => ({
  id,
  name,
  code,
  description: opts.description ?? null,
  kind: "duty",
  areaId: opts.areaId ?? 1,
  areaName: opts.areaName ?? "General",
  areaPosition: opts.areaPosition ?? 0,
  position: opts.position ?? id,
  retiredAt: opts.retiredAt ?? null,
});

const repType = (id: number, code: string, name: string, position = id): DutyType => ({
  ...dutyType(id, code, name, { position }),
  kind: "rep",
  areaId: null,
  areaName: null,
  areaPosition: null,
});

const student = (
  id: number,
  firstName: string,
  lastName: string,
  opts: Partial<Pick<DutyPlanStudent, "isActive" | "groupIds">> = {},
): DutyPlanStudent => ({
  id,
  firstName,
  lastName,
  isActive: opts.isActive ?? true,
  groupIds: opts.groupIds ?? [],
});

const planMeta = (
  id: number,
  status: DutyPlanMeta["status"],
  publishedAt: string | null,
  title: string | null = null,
): DutyPlanMeta => ({
  id,
  publicId: `d${id}x2m8`,
  status,
  title,
  publishedAt,
  publishedBy: null,
  publishedByName: null,
  createdAt: publishedAt ?? "2026-10-01T08:00:00Z",
  updatedAt: publishedAt ?? "2026-10-01T08:00:00Z",
});

describe("buildCoverage", () => {
  it("orders active Duty types canonically, ignores retired types, and counts distinct inactive Students in gapCount", () => {
    const types = [
      dutyType(3, "HL", "Hallway", { areaId: 2, areaName: "Hall", areaPosition: 2, position: 1 }),
      dutyType(2, "TE", "Tea", { areaId: 1, areaName: "Kitchen", areaPosition: 1, position: 2 }),
      dutyType(1, "KI", "Kitchen", { areaId: 1, areaName: "Kitchen", areaPosition: 1, position: 1 }),
      dutyType(4, "OL", "Old", { retiredAt: "2026-09-01T00:00:00Z", position: 0 }),
    ];
    const assignments = [
      { dutyTypeId: 1, studentId: 10 },
      { dutyTypeId: 1, studentId: 99 }, // inactive on covered Kitchen
      { dutyTypeId: 2, studentId: 99 }, // same inactive student is sole assignee on Tea
      { dutyTypeId: 4, studentId: 88 }, // retired Duty type: ignored completely
    ];

    const cov = buildCoverage(types, assignments, new Set([10]));

    expect(cov.rows.map((r) => [r.dutyType.code, r.activeCount, r.inactiveCount, r.isUnassigned])).toEqual([
      ["KI", 1, 1, false],
      ["TE", 0, 1, true],
      ["HL", 0, 0, true],
    ]);
    expect(cov.totalDutyTypes).toBe(3);
    expect(cov.coveredCount).toBe(1);
    expect(cov.unassignedCount).toBe(2);
    expect(cov.inactiveStudentCount).toBe(1);
    expect(cov.gapCount).toBe(3); // 2 unassigned duties + 1 distinct inactive student
  });

  it("lists retired Duty types in canonical order for the Retired section, outside every count", () => {
    const types = [
      dutyType(1, "KI", "Kitchen", { areaId: 1, areaName: "Kitchen", areaPosition: 1, position: 1 }),
      dutyType(5, "WI", "Winter", { areaId: 2, areaName: "Hall", areaPosition: 2, position: 1, retiredAt: "2026-03-01T00:00:00Z" }),
      dutyType(4, "SU", "Summer", { areaId: 1, areaName: "Kitchen", areaPosition: 1, position: 2, retiredAt: "2026-09-01T00:00:00Z" }),
    ];

    const cov = buildCoverage(types, [{ dutyTypeId: 4, studentId: 10 }], new Set([10]));

    expect(cov.retired.map((d) => d.code)).toEqual(["SU", "WI"]);
    expect(cov.rows.map((r) => r.dutyType.code)).toEqual(["KI"]);
    expect(cov.totalDutyTypes).toBe(1);
  });

  it("keeps Reps out of every Duty count and lists them in Rep order with how many hold each", () => {
    const types = [
      repType(7, "CR", "Class rep", 2),
      dutyType(1, "KI", "Kitchen"),
      repType(6, "FR", "Floor rep", 1),
    ];
    const assignments = [
      { dutyTypeId: 1, studentId: 10 },
      { dutyTypeId: 7, studentId: 10 },
      { dutyTypeId: 7, studentId: 11 },
    ];

    const cov = buildCoverage(types, assignments, new Set([10, 11]));

    expect(cov.rows.map((r) => r.dutyType.code)).toEqual(["KI"]);
    expect(cov.reps.map((r) => [r.dutyType.code, r.activeCount])).toEqual([
      ["FR", 0],
      ["CR", 2],
    ]);
    expect([cov.totalDutyTypes, cov.coveredCount, cov.unassignedCount, cov.gapCount]).toEqual([1, 1, 0, 0]);
  });
});

describe("projectDutiesWorkspace", () => {
  it("gives Reps no Fairness tally column and counts Rep holders as assigned, never as a gap", () => {
    const ki = dutyType(1, "KI", "Kitchen");
    const fr = repType(2, "FR", "Floor rep");
    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");

    const ws = projectDutiesWorkspace({
      rounds: [
        {
          roundNumber: 1,
          plan: planMeta(1, "active", "2026-10-01T10:00:00Z"),
          assignments: [
            { dutyTypeId: fr.id, studentId: ada.id },
            { dutyTypeId: ki.id, studentId: ben.id },
          ],
        },
      ],
      draft: { plan: planMeta(2, "draft", null), assignments: [{ dutyTypeId: fr.id, studentId: ada.id }] },
      dutyTypes: [fr, ki],
      students: [ada, ben],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      locale: enLocale,
    });

    expect(ws.fairness.columns.map((c) => c.dutyType.code)).toEqual(["KI"]);
    expect(ws.fairness.rows.map((r) => [r.student.firstName, r.total])).toEqual([
      ["Ada", 0],
      ["Ben", 1],
    ]);
    expect(ws.fairnessMap.get(ada.id)?.get(fr.id)).toBeUndefined();
    expect(ws.publishSummary?.unassignedActiveStudentCount).toBe(1);
    expect(ws.publishSummary?.unassignedDutyTypes.map((d) => d.code)).toEqual(["KI"]);
  });

  it("flags an inactive Student who is only on a Planned round, so staff see the gap before it publishes", () => {
    const ki = dutyType(1, "KI", "Kitchen");
    const gone = student(20, "Gone", "Beta", { isActive: false });
    const ws = projectDutiesWorkspace({
      rounds: [],
      planned: [{ plan: planMeta(2, "planned", "2026-11-01T00:00:00Z"), assignments: [{ dutyTypeId: ki.id, studentId: gone.id }] }],
      dutyTypes: [ki],
      students: [student(10, "Ada", "Alpha"), gone],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      locale: enLocale,
    });
    expect(ws.matrix.rows.map((r) => [r.student.firstName, r.isFlaggedInactive])).toEqual([
      ["Ada", false],
      ["Gone", true],
    ]);
  });

  it("shows Planned rounds in publish-time order between the active plan and the draft, and counts them in the Fairness tally", () => {
    const ki = dutyType(1, "KI", "Kitchen");
    const ada = student(10, "Ada", "Alpha");
    const ws = projectDutiesWorkspace({
      rounds: [
        { roundNumber: 1, plan: planMeta(1, "active", "2026-10-01T10:00:00Z"), assignments: [{ dutyTypeId: ki.id, studentId: ada.id }] },
      ],
      planned: [
        { plan: planMeta(3, "planned", "2026-12-01T00:00:00Z", "December"), assignments: [{ dutyTypeId: ki.id, studentId: ada.id }] },
        { plan: planMeta(2, "planned", "2026-11-01T00:00:00Z"), assignments: [{ dutyTypeId: ki.id, studentId: ada.id }] },
      ],
      draft: { plan: planMeta(4, "draft", null), assignments: [] },
      dutyTypes: [ki],
      students: [ada],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      locale: enLocale,
    });

    expect(ws.matrix.columns.map((c) => [c.planId, c.kind, c.roundLabel, c.shortDate, c.customTitle])).toEqual([
      [1, "active", "#1", "01.10", null],
      [2, "planned", "", "01.11", null],
      [3, "planned", "", "01.12", "December"],
      [4, "draft", "", "", null],
    ]);
    expect(ws.matrix.rows[0].cells.map((c) => c.displayText)).toEqual(["KI", "KI", "KI", "-"]);
    expect(ws.fairnessMap.get(ada.id)?.get(ki.id)).toBe(3);
  });

  it("projects Round matrix, Coverage, Fairness tally, shared fairnessMap, and Draft publish summary in sync", () => {
    const kitchen = { areaId: 10, areaName: "Kitchen", areaPosition: 1 };
    const hall = { areaId: 20, areaName: "Hallway", areaPosition: 2 };
    const ab = dutyType(1, "AB", "Abwasch", { ...kitchen, position: 1 });
    const te = dutyType(2, "TE", "Tea", { ...kitchen, position: 2 });
    const st = dutyType(3, "ST", "Stairs", { ...hall, position: 1 });
    const old = dutyType(4, "OL", "Old", { ...hall, position: 2, retiredAt: "2026-10-05T00:00:00Z" });

    const ada = student(10, "Ada", "Alpha", { groupIds: [100] });
    const ben = student(20, "Ben", "Beta", { groupIds: [101] });
    const cem = student(30, "Cem", "Gamma", { groupIds: [] });
    const inactiveOnDraft = student(40, "Old", "Draft", { isActive: false });
    const inactiveHistorical = student(50, "Past", "Only", { isActive: false });

    const rounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(1, "archived", "2026-10-01T10:00:00Z", "Autumn"),
        assignments: [
          { dutyTypeId: old.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ben.id },
        ],
      },
      {
        roundNumber: 2,
        plan: planMeta(2, "active", "2026-10-08T10:00:00Z"),
        assignments: [
          { dutyTypeId: te.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ben.id },
        ],
      },
    ];

    const draft: DraftRoundColumn = {
      plan: planMeta(3, "draft", null, "Next"),
      assignments: [
        { dutyTypeId: st.id, studentId: ada.id },
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: te.id, studentId: inactiveOnDraft.id },
        { dutyTypeId: ab.id, studentId: inactiveOnDraft.id },
      ],
    };

    const groups: RoundMatrixGroup[] = [
      { id: 101, name: "Group B", kind: "group" },
      { id: 100, name: "Group A", kind: "group" },
      { id: 200, name: "Chess Club", kind: "club" },
    ];

    const ws = projectDutiesWorkspace({
      rounds,
      draft,
      dutyTypes: [st, old, te, ab], // intentionally unsorted
      students: [cem, ben, ada, inactiveOnDraft, inactiveHistorical],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      groupBy: groups,
      locale: enLocale,
    });

    // Active round & matrix columns (archived #1, active #2, draft)
    expect(ws.activeRound?.plan.id).toBe(2);
    expect(ws.matrix.columns.map((c) => [c.kind, c.roundLabel, c.shortDate])).toEqual([
      ["archived", "#1", "01.10"],
      ["active", "#2", "08.10"],
      ["draft", "", ""],
    ]);

    // Group sectioning delegates to Core groupSections: Group A, Group B, then No Group (Clubs ignored).
    // Inactive student on draft is flagged visible; purely historical inactive student stays hidden.
    expect(
      ws.matrix.sections.map((s) => [s.group?.name ?? null, s.rows.map((r) => r.student.firstName)]),
    ).toEqual([
      ["Group A", ["Ada"]],
      ["Group B", ["Ben"]],
      [null, ["Cem", "Old"]],
    ]);
    expect(ws.matrix.rows.map((r) => [r.rowNumber, r.student.firstName, r.isFlaggedInactive])).toEqual([
      [1, "Ada", false],
      [2, "Ben", false],
      [3, "Cem", false],
      [4, "Old", true],
    ]);
    expect(ws.matrix.activeStudentCount).toBe(3);
    expect(ws.matrix.hiddenInactiveCount).toBe(1);

    // Multi-duty cells are canonically ordered, and retired duties remain visible in historical cells
    const adaCells = ws.matrix.rows[0].cells;
    expect(adaCells[0].displayText).toBe("AB, OL");
    expect(adaCells[0].hasRetired).toBe(true);
    expect(adaCells[2].displayText).toBe("AB, ST");
    expect(cellMatchesHighlight(adaCells[2], st.id)).toBe(true);
    expect(cellMatchesHighlight(adaCells[2], te.id)).toBe(false);

    // Coverage reflects the live draft (active Duty types only): AB=1, TE=0 (1 inactive), ST=1
    expect(ws.coverage.rows.map((r) => [r.dutyType.code, r.activeCount, r.inactiveCount])).toEqual([
      ["AB", 1, 1],
      ["TE", 0, 1],
      ["ST", 1, 0],
    ]);

    // Fairness Tally live-includes the draft and computes multi-area colSpans
    expect(ws.fairness.includesDraft).toBe(true);
    expect(ws.fairness.showAreaHeaders).toBe(true);
    expect(ws.fairness.areaGroups).toEqual([
      { areaId: 10, areaName: "Kitchen", startIndex: 0, colSpan: 2 },
      { areaId: 20, areaName: "Hallway", startIndex: 2, colSpan: 1 },
    ]);
    const adaFairness = ws.fairness.rows.find((r) => r.student.id === ada.id)!;
    // Ada: AB=2 (R1+draft), TE=1 (R2), ST=1 (draft); OL is retired and omitted
    expect(adaFairness.cells.map((c) => c.count)).toEqual([2, 1, 1]);
    expect(adaFairness.total).toBe(4);

    // Inactive rows stay strictly neutral in heatmap shading
    const oldFairness = ws.fairness.rows.find((r) => r.student.id === inactiveOnDraft.id)!;
    expect(oldFairness.cells.every((c) => c.heatTier === "neutral")).toBe(true);

    // Publish summary groups blocking inactive Students canonically and tracks unassigned active count
    expect(ws.publishSummary!.canPublish).toBe(false);
    expect(ws.publishSummary!.updatedStudentCount).toBe(1); // Ada changed TE -> AB, ST
    expect(ws.publishSummary!.clearedStudentCount).toBe(1); // Ben cleared AB -> []
    expect(ws.publishSummary!.unassignedActiveStudentCount).toBe(2); // Ben and Cem
    expect(ws.publishSummary!.unassignedDutyTypes.map((d) => d.code)).toEqual(["TE"]);
    expect(ws.publishSummary!.inactiveStudents.map((s) => [s.student.id, s.dutyTypes.map((d) => d.code)])).toEqual([
      [inactiveOnDraft.id, ["AB", "TE"]],
    ]);
  });

  it.each<[string, PublishedRound[], boolean]>([
    ["an active plan is archived by publishing", [{ roundNumber: 1, plan: planMeta(1, "active", "2026-10-01T10:00:00Z"), assignments: [] }], true],
    ["with only archived rounds nothing is", [{ roundNumber: 1, plan: planMeta(1, "archived", "2026-10-01T10:00:00Z"), assignments: [] }], false],
    ["with no rounds at all nothing is", [], false],
  ])("the publish summary says whether %s", (_, rounds, replacesActivePlan) => {
    const ws = projectDutiesWorkspace({
      rounds,
      draft: { plan: planMeta(9, "draft", null), assignments: [] },
      dutyTypes: [],
      students: [],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      locale: enLocale,
    });
    expect(ws.publishSummary!.replacesActivePlan).toBe(replacesActivePlan);
  });

  it("lists the Round matrix Students A–Z by first name", () => {
    const zoe = student(1, "Zoe", "Adams");
    const ada = student(2, "Ada", "Zane");
    const yan = student(3, "Yan", "Abel");
    const bo = student(4, "Bo", "Young");
    const input = {
      rounds: [],
      draft: null,
      dutyTypes: [],
      students: [zoe, ada, yan, bo],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      locale: enLocale,
    } as const;

    const ws = projectDutiesWorkspace(input);
    expect(ws.matrix.rows.map((r) => r.student.firstName)).toEqual(["Ada", "Bo", "Yan", "Zoe"]);
  });

  it("caps recent Round matrix columns while preserving the active round and respects fairness sort & windows", () => {
    const ab = dutyType(1, "AB", "Abwasch");
    const ada = student(10, "Ada", "Alpha");
    const ben = student(20, "Ben", "Beta");

    // 12 published rounds; round #1 is active (defensive edge case), #2..#12 archived.
    const rounds: PublishedRound[] = Array.from({ length: 12 }, (_, idx) => {
      const n = idx + 1;
      return {
        roundNumber: n,
        plan: planMeta(
          n,
          n === 1 ? "active" : "archived",
          `2026-10-${String(n).padStart(2, "0")}T10:00:00Z`,
        ),
        assignments:
          n <= 3
            ? [{ dutyTypeId: ab.id, studentId: ada.id }]
            : [{ dutyTypeId: ab.id, studentId: ben.id }],
      };
    });

    const recent = projectDutiesWorkspace({
      rounds,
      dutyTypes: [ab],
      students: [ada, ben],
      filter: emptyFilter,
      roundWindow: "recent",
      recentLimit: 5,
      fairnessWindow: "last10",
      fairnessSort: { dutyTypeId: ab.id, direction: "desc" },
      locale: { ...enLocale, dateFormat: "MM/DD/YYYY" },
    });

    // Active round #1 is kept alongside the last 5 (#8..#12), with MM/DD date formatting
    expect(recent.matrix.columns.map((c) => c.roundNumber)).toEqual([1, 8, 9, 10, 11, 12]);
    expect(recent.matrix.columns[0].shortDate).toBe("10/01");
    expect(recent.matrix.hiddenRoundCount).toBe(6);

    // Under last10 (#3..#12): Ben has 9, Ada has 1 -> desc puts Ben first with heatTier 4 vs 0
    expect(recent.fairness.rows.map((r) => [r.student.firstName, r.cells[0].count, r.cells[0].heatTier])).toEqual([
      ["Ben", 9, 4],
      ["Ada", 1, 0],
    ]);
    expect(recent.publishSummary).toBeNull();
  });

  it("cycles fairness column sort asc -> desc -> null", () => {
    const s1 = nextFairnessSort(null, 1);
    expect(s1).toEqual({ dutyTypeId: 1, direction: "asc" });
    const s2 = nextFairnessSort(s1, 1);
    expect(s2).toEqual({ dutyTypeId: 1, direction: "desc" });
    expect(nextFairnessSort(s2, 1)).toBeNull();
    expect(nextFairnessSort(s2, 2)).toEqual({ dutyTypeId: 2, direction: "asc" });
  });

  it("subdivides Fairness Tally rows by Group (ignoring Clubs) and sorts within each Group section", () => {
    const ab = dutyType(1, "AB", "Abwasch");
    const ada = student(10, "Ada", "Alpha", { groupIds: [100, 200] });
    const zoe = student(11, "Zoe", "Zeta", { groupIds: [100] });
    const ben = student(20, "Ben", "Beta", { groupIds: [101] });
    const cem = student(30, "Cem", "Club", { groupIds: [200] });

    const groups: readonly RoundMatrixGroup[] = [
      { id: 101, name: "Group B", kind: "group" },
      { id: 100, name: "Group A", kind: "group" },
      { id: 200, name: "Chess Club", kind: "club" },
    ];

    const rounds: PublishedRound[] = [
      {
        roundNumber: 1,
        plan: planMeta(1, "archived", "2026-10-01T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: cem.id },
        ],
      },
      {
        roundNumber: 2,
        plan: planMeta(2, "active", "2026-10-08T10:00:00Z"),
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ben.id },
        ],
      },
    ];
    // Counts for AB: Ada=2 (Group A), Zoe=0 (Group A), Ben=1 (Group B), Cem=1 (No group)

    const sortedAsc = projectDutiesWorkspace({
      rounds,
      dutyTypes: [ab],
      students: [cem, ben, zoe, ada],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: { dutyTypeId: ab.id, direction: "asc" },
      groupBy: groups,
      locale: enLocale,
    });

    // Within Group A: Zoe (0) comes before Ada (2); Group order stays Group A, Group B, No group.
    expect(
      sortedAsc.fairness.sections.map((s) => [
        s.group?.name ?? null,
        s.rows.map((r) => [r.student.firstName, r.cells[0].count]),
      ]),
    ).toEqual([
      ["Group A", [["Zoe", 0], ["Ada", 2]]],
      ["Group B", [["Ben", 1]]],
      [null, [["Cem", 1]]],
    ]);
    expect(sortedAsc.fairness.rows.map((r) => [r.rowNumber, r.student.firstName])).toEqual([
      [1, "Zoe"],
      [2, "Ada"],
      [3, "Ben"],
      [4, "Cem"],
    ]);
  });
});

describe("projectRoundReadout", () => {
  const kitchen = { areaId: 10, areaName: "Kitchen", areaPosition: 1 };
  const hall = { areaId: 20, areaName: "Hallway", areaPosition: 2 };
  const ab = dutyType(1, "AB", "Abwasch", { ...kitchen, position: 1 });
  const st = dutyType(2, "ST", "Stairs", { ...hall, position: 1 });
  const old = dutyType(3, "OL", "Old", { ...hall, position: 2, retiredAt: "2026-10-01T00:00:00Z" });
  const ada = student(10, "Ada", "Alpha", { groupIds: [1] });
  const ben = student(20, "Ben", "Beta", { groupIds: [2] });
  const past = student(30, "Old", "Student", { isActive: false, groupIds: [1] });

  it("projects Current Round (including unassigned active Students & Duties)", () => {
    const round = {
      kind: "active" as const,
      plan: planMeta(1, "active", "2026-10-10T10:00:00Z", "Week 1"),
      roundNumber: 3,
      assignments: [
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: old.id, studentId: past.id },
      ],
    };

    expect(formatRoundHeading(round, enLocale.formatDate, "Draft preview")).toBe("Week 1 (#3)");
    expect(
      formatRoundHeading(
        { kind: "draft", plan: planMeta(2, "draft", null, null), roundNumber: null },
        enLocale.formatDate,
        "Draft preview",
      ),
    ).toBe("Draft preview");

    const readout = projectRoundReadout({
      round,
      dutyTypes: [st, old, ab],
      students: [ben, ada, past],
      filter: emptyFilter,
      locale: enLocale,
    });

    // By Student includes active Ada, active unassigned Ben, and assigned inactive Old
    expect(readout.byStudent.rows.map((r) => [r.student.firstName, r.duties.map((d) => d.code)])).toEqual([
      ["Ada", ["AB"]],
      ["Ben", []],
      ["Old", ["OL"]],
    ]);
    // By Duty includes active AB, active unassigned ST, and referenced retired OL
    expect(readout.byDuty.rows.map((r) => [r.dutyType.code, r.isUnassigned, r.isRetired])).toEqual([
      ["AB", false, false],
      ["ST", true, false],
      ["OL", true, true],
    ]);
  });

  it("subdivides By Student readout by Group (ignoring Clubs)", () => {
    const groups: readonly RoundMatrixGroup[] = [
      { id: 2, name: "Group B", kind: "group" },
      { id: 1, name: "Group A", kind: "group" },
      { id: 99, name: "Chess Club", kind: "club" },
    ];
    const ungrouped = student(40, "Cem", "Club", { groupIds: [99] });
    const round = {
      assignments: [
        { dutyTypeId: ab.id, studentId: ada.id },
        { dutyTypeId: st.id, studentId: ben.id },
      ],
    };

    const readout = projectRoundReadout({
      round,
      dutyTypes: [ab, st],
      students: [ungrouped, ben, ada],
      filter: emptyFilter,
      groupBy: groups,
      locale: enLocale,
    });

    expect(
      readout.byStudent.sections.map((s) => [
        s.group?.name ?? null,
        s.rows.map((r) => [r.rowNumber, r.student.firstName]),
      ]),
    ).toEqual([
      ["Group A", [[1, "Ada"]]],
      ["Group B", [[2, "Ben"]]],
      [null, [[3, "Cem"]]],
    ]);
  });

  it("supports assignedOnly historical mode for immutable /duties/archive/[id] archive views", () => {
    const readout = projectRoundReadout({
      round: {
        assignments: [
          { dutyTypeId: ab.id, studentId: ada.id },
          { dutyTypeId: old.id, studentId: past.id },
        ],
      },
      dutyTypes: [st, old, ab],
      students: [ben, ada, past],
      filter: { groupId: 1, search: "old", unassignedOnly: false },
      assignedOnly: true,
      locale: enLocale,
    });

    // By Duty omits unassigned ST while preserving retired OL
    expect(readout.byDuty.rows.map((r) => r.dutyType.code)).toEqual(["AB", "OL"]);
    // By Student omits unassigned Ben (totalEligibleCount=2: Ada & Old) and applies search/group filter
    expect(readout.byStudent.totalEligibleCount).toBe(2);
    expect(readout.byStudent.rows.map((r) => r.student.firstName)).toEqual(["Old"]);
  });

  it("shows a Rep's code next to its holder like a Duty code, and lists Reps after every Duty area", () => {
    const fr = repType(5, "FR", "Floor rep", 1);
    const readout = projectRoundReadout({
      round: {
        assignments: [
          { dutyTypeId: fr.id, studentId: ada.id },
          { dutyTypeId: st.id, studentId: ada.id },
          { dutyTypeId: ab.id, studentId: ben.id },
        ],
      },
      dutyTypes: [fr, st, ab],
      students: [ben, ada],
      filter: emptyFilter,
      locale: enLocale,
    });

    expect(readout.byStudent.rows.map((r) => [r.student.firstName, r.duties.map((d) => d.code)])).toEqual([
      ["Ada", ["ST", "FR"]],
      ["Ben", ["AB"]],
    ]);
    expect(readout.byDuty.rows.map((r) => r.dutyType.code)).toEqual(["AB", "ST", "FR"]);
  });

  it("never shows an unheld Rep as Unassigned, nor lists it under unassigned only", () => {
    const fr = repType(5, "FR", "Floor rep", 1);
    const round = { assignments: [{ dutyTypeId: ab.id, studentId: ada.id }] };
    const input = { round, dutyTypes: [fr, st, ab], students: [ada, ben], locale: enLocale };

    const readout = projectRoundReadout({ ...input, filter: emptyFilter });
    const filtered = projectRoundReadout({ ...input, filter: { ...emptyFilter, unassignedOnly: true } });

    expect(readout.byDuty.rows.map((r) => [r.dutyType.code, r.isUnassigned])).toEqual([
      ["AB", false],
      ["ST", true],
      ["FR", false],
    ]);
    expect([readout.byDuty.coveredCount, readout.byDuty.unassignedCount]).toEqual([1, 1]);
    expect(filtered.byDuty.rows.map((r) => r.dutyType.code)).toEqual(["ST"]);
  });
});

describe("buildDraftPickerOptions", () => {
  it("offers Reps by hand after every Duty area, with their holders, never flagged unassigned", () => {
    const types = [repType(6, "FR", "Floor rep"), repType(7, "CR", "Class rep"), dutyType(1, "KI", "Kitchen")];
    const draft = [{ dutyTypeId: 7, studentId: 10 }];

    const options = buildDraftPickerOptions({
      dutyTypes: types,
      coverage: buildCoverage(types, draft, new Set([10, 20])),
      fairnessMap: new Map(),
      studentId: 20,
      currentDutyIds: [],
      query: "",
      locale: "en",
    });

    expect(options.map((o) => [o.dutyType.code, o.draftCount, o.isUnassigned])).toEqual([
      ["KI", 0, true],
      ["FR", 0, false],
      ["CR", 1, false],
    ]);
  });

  it("ranks exact code, code prefix, and area/name matches while grouping contiguously by Duty area", () => {
    const duties = [
      dutyType(1, "S1", "Sink", { areaId: 10, areaName: "Kitchen", areaPosition: 1, position: 1 }),
      dutyType(2, "K", "Counter", { areaId: 10, areaName: "Kitchen", areaPosition: 1, position: 2 }),
      dutyType(3, "KA", "Corridor", { areaId: 20, areaName: "Hallway", areaPosition: 2, position: 1 }),
      dutyType(4, "SW", "Sweep", { areaId: 20, areaName: "Hallway", areaPosition: 2, position: 2 }),
      dutyType(5, "OL", "Old", { retiredAt: "2026-10-01T00:00:00Z" }),
    ];
    const ada = student(10, "Ada", "Alpha");
    const ws = projectDutiesWorkspace({
      rounds: [
        {
          roundNumber: 1,
          plan: planMeta(1, "active", "2026-10-01T10:00:00Z"),
          assignments: [{ dutyTypeId: 2, studentId: ada.id }],
        },
      ],
      draft: {
        plan: planMeta(2, "draft", null),
        assignments: [{ dutyTypeId: 2, studentId: ada.id }],
      },
      dutyTypes: duties,
      students: [ada],
      filter: emptyFilter,
      roundWindow: "recent",
      fairnessWindow: "last10",
      fairnessSort: null,
      locale: enLocale,
    });

    const ranked = buildDraftPickerOptions({
      dutyTypes: duties,
      coverage: ws.coverage,
      fairnessMap: ws.fairnessMap,
      studentId: ada.id,
      currentDutyIds: [2],
      query: "k",
      locale: "en",
    });

    // K (exact code in Kitchen), S1 (Kitchen area match grouped with K), KA (prefix in Hallway); retired OL omitted
    expect(ranked.map((o) => o.dutyType.code)).toEqual(["K", "S1", "KA"]);
    expect(ranked[0]).toMatchObject({
      draftCount: 1,
      isUnassigned: false,
      fairnessCount: 2, // R1 + draft
      isSelected: true,
    });
    expect(ranked[2]).toMatchObject({
      draftCount: 0,
      isUnassigned: true,
      fairnessCount: 0,
      isSelected: false,
    });
  });
});
