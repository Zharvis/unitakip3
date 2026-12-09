import type { DutyAssignment } from "./plans-model";

/**
 * Pending draft edits (Ticket #160): the Draft editor shows a Student's new Duties as soon as staff
 * pick them, before the server confirms the save. Each unconfirmed edit carries a sequence number;
 * the effective Duty assignments are the server's with the pending edits replayed on top. Settling
 * a save drops its edit unless a newer edit for the same Student has come in since, so a failed
 * save rolls that Student back to the server's value. Pure and client-safe: the Draft editor's hook
 * runs the save and settles it.
 */
export type PendingDraftEdits = {
  readonly lastSeq: number;
  readonly byStudent: ReadonlyMap<number, PendingDraftEdit>;
};

type PendingDraftEdit = { readonly dutyTypeIds: readonly number[]; readonly seq: number };

export const noPendingDraftEdits: PendingDraftEdits = { lastSeq: 0, byStudent: new Map() };

/** The server's Duty assignments with every pending edit replayed on top. */
export function effectiveDraftAssignments(
  serverAssignments: readonly DutyAssignment[],
  edits: PendingDraftEdits,
): readonly DutyAssignment[] {
  let next = serverAssignments;
  for (const [studentId, edit] of edits.byStudent) {
    next = replaceStudentDuties(next, studentId, edit.dutyTypeIds);
  }
  return next;
}

/**
 * Records a Student's new Duty types as a pending edit. Returns the new edits and the edit's
 * sequence number, or null when the Student already has exactly these Duty types.
 */
export function commitDraftEdit(
  edits: PendingDraftEdits,
  serverAssignments: readonly DutyAssignment[],
  studentId: number,
  dutyTypeIds: readonly number[],
): { edits: PendingDraftEdits; seq: number } | null {
  const current = effectiveDraftAssignments(serverAssignments, edits)
    .filter((a) => a.studentId === studentId)
    .map((a) => a.dutyTypeId);
  if (sameDutySet(current, dutyTypeIds)) return null;

  const seq = edits.lastSeq + 1;
  const byStudent = new Map(edits.byStudent);
  byStudent.set(studentId, { dutyTypeIds, seq });
  return { edits: { lastSeq: seq, byStudent }, seq };
}

/**
 * Drops the edit with this sequence number once its save has returned, whether it succeeded or
 * failed. Returns the same edits when a newer edit for that Student has replaced it.
 */
export function settleDraftEdit(edits: PendingDraftEdits, seq: number): PendingDraftEdits {
  for (const [studentId, edit] of edits.byStudent) {
    if (edit.seq !== seq) continue;
    const byStudent = new Map(edits.byStudent);
    byStudent.delete(studentId);
    return { lastSeq: edits.lastSeq, byStudent };
  }
  return edits;
}

/** The assignments with one Student's Duty types replaced (duplicates dropped; empty clears them). */
export function replaceStudentDuties(
  assignments: readonly DutyAssignment[],
  studentId: number,
  dutyTypeIds: readonly number[],
): DutyAssignment[] {
  const next = assignments.filter((a) => a.studentId !== studentId);
  const seen = new Set<number>();
  for (const dutyTypeId of dutyTypeIds) {
    if (seen.has(dutyTypeId)) continue;
    seen.add(dutyTypeId);
    next.push({ dutyTypeId, studentId });
  }
  return next;
}

function sameDutySet(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}
