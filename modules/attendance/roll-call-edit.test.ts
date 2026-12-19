import { describe, expect, test } from "vitest";
import { batchEdits, changes, edit, NO_EDITS } from "./roll-call-edit";

const ali = { studentId: 1, markId: 1, note: null };
const bora = { studentId: 2, markId: null, note: "late bus" };

describe("editing a saved Roll call", () => {
  test("a changed mark is listed from the mark it had to the new one; changing it back drops it", () => {
    const changed = edit(NO_EDITS, ali, { markId: 2 });
    expect(changes([ali, bora], changed)).toEqual([{ row: ali, mark: { from: 1, to: 2 } }]);

    expect(changes([ali, bora], edit(changed, ali, { markId: 1 }))).toEqual([]);
  });

  test("a note counts as it would be stored: trimmed, and empty means none", () => {
    expect(changes([ali, bora], edit(NO_EDITS, bora, { note: " late bus  " }))).toEqual([]);
    expect(changes([ali, bora], edit(NO_EDITS, bora, { note: "  " }))).toEqual([{ row: bora, note: { from: "late bus", to: null } }]);
    expect(changes([ali, bora], edit(NO_EDITS, ali, { note: " sick " }))).toEqual([{ row: ali, note: { from: null, to: "sick" } }]);
  });

  test("the save sends each changed row with what it had when loaded; a note alone keeps the mark", () => {
    const pending = edit(edit(NO_EDITS, ali, { markId: null }), bora, { note: "" });
    expect(batchEdits(7, [ali, bora], pending)).toEqual([
      { rollCallId: 7, studentId: 1, expectedMarkId: 1, markId: null },
      { rollCallId: 7, studentId: 2, expectedMarkId: null, markId: null, note: { expected: "late bus", value: "" } },
    ]);
  });
});
