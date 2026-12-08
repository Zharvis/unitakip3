"use server";

import { refresh } from "next/cache";
import { errorToMessage } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import type { Message } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";

export type SaveReportMatrixEditsResult =
  | { ok: true }
  | { ok: false; conflicts: rollCalls.BatchMarkConflict[] }
  | { ok: false; error: Message };

/**
 * Atomically saves staff batch mark edits from the Attendance Report matrix.
 * Calls `refresh()` on success so the report re-renders with updated rates, sorting, and export data.
 */
export async function saveReportMatrixEdits(
  edits: rollCalls.BatchMarkEdit[],
): Promise<SaveReportMatrixEditsResult> {
  try {
    const { supabase } = await requireStaff();
    const result = await rollCalls.batchSetMarks(supabase, edits);
    if (!result.ok) {
      return { ok: false, conflicts: result.conflicts };
    }
    refresh();
    return { ok: true };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { ok: false, error: errorToMessage(e) };
  }
}
