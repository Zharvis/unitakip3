"use server";

import { refresh, revalidatePath } from "next/cache";
import { errorToMessage } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import type { Message } from "@/lib/i18n/core";
import * as rollCalls from "@/modules/attendance/roll-calls";

export type SaveReportMatrixEditsResult =
  | { ok: true; updatedCount: number; error?: never }
  | { ok: false; conflicts: rollCalls.BatchMarkConflict[]; error?: never }
  | { ok: false; error: Message };

function revalidateAttendanceReport() {
  revalidatePath("/[lang]/(staff)/(attendance)/attendance/report", "page");
  revalidatePath("/[lang]/(staff)/(attendance)/attendance/students/[id]", "page");
  revalidatePath("/[lang]/(staff)/(attendance)/attendance", "page");
  revalidatePath("/[lang]/(staff)/(attendance)/attendance/[id]", "page");
  revalidatePath("/[lang]/(student)/(attendance)/me/attendance/roll-calls", "page");
  revalidatePath("/[lang]/(student)/(attendance)/me/attendance/roll-calls/[id]", "page");
  revalidatePath("/[lang]/(student)/(attendance)/me/attendance", "page");
  revalidatePath("/[lang]/(staff)/(core)/students/[id]", "page");
  refresh();
}

/**
 * Atomically saves staff batch mark edits from the Attendance Report matrix.
 * Revalidates Attendance routes and calls `refresh()` on success so the report and affected
 * pages re-render with updated marks, rates, sorting, and export data.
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
    revalidateAttendanceReport();
    return { ok: true, updatedCount: edits.length };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { ok: false, error: errorToMessage(e) };
  }
}
