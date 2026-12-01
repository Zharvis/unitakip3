import { describe, expect, test } from "vitest";
import {
  commitDraftEdit,
  effectiveDraftAssignments,
  noPendingDraftEdits,
  settleDraftEdit,
  type PendingDraftEdits,
} from "./pending-draft-edits";
import type { DutyAssignment } from "./plans-model";

const ANA = 10;
const BEN = 20;

const server: readonly DutyAssignment[] = [
  { studentId: ANA, dutyTypeId: 1 },
  { studentId: ANA, dutyTypeId: 2 },
  { studentId: BEN, dutyTypeId: 3 },
];

/** Commits an edit that is expected to change something. */
function commit(edits: PendingDraftEdits, studentId: number, dutyTypeIds: readonly number[]) {
  const result = commitDraftEdit(edits, server, studentId, dutyTypeIds);
  if (!result) throw new Error("expected the edit to change something");
  return result;
}

/** Each Student's effective Duty type ids, sorted, for readable assertions. */
function dutiesOf(assignments: readonly DutyAssignment[]) {
  const byStudent: Record<number, number[]> = {};
  for (const a of assignments) (byStudent[a.studentId] ??= []).push(a.dutyTypeId);
  for (const ids of Object.values(byStudent)) ids.sort((x, y) => x - y);
  return byStudent;
}

describe("pending draft edits", () => {
  test("skips an edit that changes nothing, in any order", () => {
    expect(commitDraftEdit(noPendingDraftEdits, server, ANA, [2, 1])).toBeNull();
    expect(effectiveDraftAssignments(server, noPendingDraftEdits)).toBe(server);
  });

  test("shows a pending edit in the effective assignments before the server confirms it", () => {
    const { edits } = commit(noPendingDraftEdits, ANA, [4]);

    expect(dutiesOf(effectiveDraftAssignments(server, edits))).toEqual({ [ANA]: [4], [BEN]: [3] });
  });

  test("a reply for an older edit doesn't drop a newer edit for the same Student", () => {
    const first = commit(noPendingDraftEdits, ANA, [4]);
    const second = commit(first.edits, ANA, [5]);

    const afterOlderReply = settleDraftEdit(second.edits, first.seq);

    expect(dutiesOf(effectiveDraftAssignments(server, afterOlderReply))).toEqual({ [ANA]: [5], [BEN]: [3] });
  });

  test("replies arriving out of order end on the server's refreshed value", () => {
    const first = commit(noPendingDraftEdits, ANA, [4]);
    const second = commit(first.edits, ANA, [5]);
    // The server has saved both; its refreshed draft holds the last one.
    const refreshed: DutyAssignment[] = [
      { studentId: ANA, dutyTypeId: 5 },
      { studentId: BEN, dutyTypeId: 3 },
    ];

    const afterNewer = settleDraftEdit(second.edits, second.seq);
    const afterBoth = settleDraftEdit(afterNewer, first.seq);

    expect(afterBoth.byStudent.size).toBe(0);
    expect(effectiveDraftAssignments(refreshed, afterBoth)).toBe(refreshed);
  });

  test("a failed save rolls the Student back to the server's value", () => {
    const { edits, seq } = commit(noPendingDraftEdits, ANA, []);

    const afterFailure = settleDraftEdit(edits, seq);

    expect(dutiesOf(effectiveDraftAssignments(server, afterFailure))).toEqual({ [ANA]: [1, 2], [BEN]: [3] });
  });

  test("edits for different Students don't affect each other", () => {
    const ana = commit(noPendingDraftEdits, ANA, [4]);
    const ben = commit(ana.edits, BEN, []);

    const afterAnaReply = settleDraftEdit(ben.edits, ana.seq);

    expect(dutiesOf(effectiveDraftAssignments(server, ben.edits))).toEqual({ [ANA]: [4] });
    expect(dutiesOf(effectiveDraftAssignments(server, afterAnaReply))).toEqual({ [ANA]: [1, 2] });
    expect(afterAnaReply.byStudent.has(BEN)).toBe(true);
  });

  test("settling an edit that is no longer pending returns the same edits", () => {
    const first = commit(noPendingDraftEdits, ANA, [4]);
    const second = commit(first.edits, ANA, [5]);

    expect(settleDraftEdit(second.edits, first.seq)).toBe(second.edits);
  });
});
