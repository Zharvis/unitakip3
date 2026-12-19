// Editing a saved Roll call (pure and client-safe): mark and note changes stay pending on the page
// until staff review and confirm them, as on the Report matrix. Only net changes are kept: a row
// changed back to what it had drops out.
import type { BatchMarkEdit } from "./roll-calls";

/** A row as it was loaded: the student and the mark and note it had. */
export type EditableRow = { studentId: number; markId: number | null; note: string | null };

/** What a row is changed to; a field left out keeps the row's own. */
export type RowEdit = { markId?: number | null; note?: string | null };

/** Pending changes per student. */
export type PendingEdits = Readonly<Record<number, RowEdit>>;

export const NO_EDITS: PendingEdits = {};

/** One row's net change, for the review. */
export type RowChange<T extends EditableRow> = {
  row: T;
  mark?: { from: number | null; to: number | null };
  note?: { from: string | null; to: string | null };
};

/** A note as it is stored: trimmed, null when empty. */
const stored = (note: string | null) => note?.trim() || null;

/** Records `patch` on `row` (as loaded), dropping any field that is back to the row's own. */
export function edit(pending: PendingEdits, row: EditableRow, patch: RowEdit): PendingEdits {
  const next: RowEdit = { ...pending[row.studentId], ...patch };
  if (patch.note !== undefined) next.note = stored(patch.note);
  if (next.markId === row.markId) delete next.markId;
  if (next.note !== undefined && next.note === stored(row.note)) delete next.note;
  const rest = drop(pending, row.studentId);
  return Object.keys(next).length === 0 ? rest : { ...rest, [row.studentId]: next };
}

/** Drops a student's pending changes (when they are removed from the Roll call). */
export function drop(pending: PendingEdits, studentId: number): PendingEdits {
  const next = { ...pending };
  delete next[studentId];
  return next;
}

/** Every row's net change, in the order of `rows` (as loaded). */
export function changes<T extends EditableRow>(rows: readonly T[], pending: PendingEdits): RowChange<T>[] {
  return rows.flatMap((row) => {
    const p = pending[row.studentId];
    if (!p) return [];
    const change: RowChange<T> = { row };
    if (p.markId !== undefined) change.mark = { from: row.markId, to: p.markId };
    if (p.note !== undefined) change.note = { from: row.note, to: p.note };
    return [change];
  });
}

/**
 * The save's payload: each changed row with the mark (and, when the note changed, the note) it had
 * when loaded, so a change someone else made meanwhile comes back as a conflict. A note alone keeps
 * the row's mark.
 */
export function batchEdits(rollCallId: number, rows: readonly EditableRow[], pending: PendingEdits): BatchMarkEdit[] {
  return changes(rows, pending).map(({ row, mark, note }) => ({
    rollCallId,
    studentId: row.studentId,
    expectedMarkId: row.markId,
    markId: mark ? mark.to : row.markId,
    ...(note && { note: { expected: note.from, value: note.to ?? "" } }),
  }));
}
