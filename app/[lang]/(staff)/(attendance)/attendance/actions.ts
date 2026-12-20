"use server";

// Attendance's Server Actions for taking a Roll call. Each checks that the caller can take Roll
// calls (staff or a Roll call taker, ADR 0008), then calls one command of the
// data layer (modules/attendance/roll-calls.ts), where the database decides the rest. A tap is one
// action, except when correcting a saved Roll call: its mark and note changes are reviewed on the
// client and saved in one step (`saveRollCallEdits`).
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRollCallAccess, requireStaff } from "@/lib/auth";
import { UserError, idField, runAction, str, type ActionState } from "@/lib/action";
import type { Message } from "@/lib/i18n/core";
import { getActionI18n } from "@/lib/i18n/server";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { createAdminClient } from "@/utils/supabase/admin";

/** The page's translator, for the board's own labels in a Block snapshot. */
async function translator(): Promise<rollCalls.Translate> {
  return (await getActionI18n()).t;
}

/**
 * The caller's client, and where new rows read their Blocks: staff read the board themselves; a
 * Roll call taker can't, so the server passes `createAdminClient` lazily to read the board and
 * backfill Blocks after the write (best-effort; the Blocks are stored, never sent back).
 */
async function taking() {
  const { supabase, isStaff } = await requireRollCallAccess();
  return { supabase, isStaff, snapshot: { blocksFrom: isStaff ? supabase : createAdminClient } };
}

/** The scope a filter form chose (`scope`, and `group` for a Group or Club, `location` for a Location). */
function scopeFromForm(form: FormData): rollCalls.Scope {
  const kind = str(form, "scope");
  switch (kind) {
    case "everyone":
    case "selection":
      return { kind };
    case "group":
    case "club":
      return { kind, id: idField(form, "group") };
    case "location":
      return { kind, id: idField(form, "location") };
    default:
      throw new UserError("errors.invalidSelection");
  }
}

/** The Location scope reads the board: staff only (the database refuses it to takers too). */
function checkScope(scope: rollCalls.Scope, isStaff: boolean) {
  if (scope.kind === "location" && !isStaff) throw new UserError("errors.forbidden");
}

/** A safe relative path for post-delete navigation; anything external falls back to `/attendance`. */
function safeRedirectPath(href?: string): string {
  if (!href || !href.startsWith("/") || href.startsWith("//")) return "/attendance";
  return href;
}

/**
 * Starts an open Roll call for every active student under the title picked in the title picker
 * (`titleId`, required) and opens it.
 */
export async function createRollCall(titleId: number): Promise<ActionState> {
  let publicId = "";
  const res = await runAction(async () => {
    const [{ supabase, snapshot }, t] = await Promise.all([taking(), translator()]);
    const studentIds = await rollCalls.scopeStudents(supabase, { kind: "everyone" });
    ({ publicId } = await rollCalls.start(supabase, t, { titleId, scope: { kind: "everyone" }, studentIds, ...snapshot }));
  });
  if (res?.error) return res;
  redirect(`/attendance/${publicId}`);
}

/** Opens a copy of a Roll call (same students, their marks) under the picked title and goes to it. */
export async function copyRollCall(rollCallId: number, titleId: number): Promise<ActionState> {
  let publicId = "";
  const res = await runAction(async () => {
    const [{ supabase, snapshot }, t] = await Promise.all([taking(), translator()]);
    ({ publicId } = await rollCalls.copy(supabase, t, rollCallId, { titleId, ...snapshot }));
  });
  if (res?.error) return res;
  redirect(`/attendance/${publicId}`);
}

export async function setRollCallTitle(rollCallId: number, titleId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    await rollCalls.setTitle(supabase, rollCallId, titleId);
    refresh();
  });
}

/**
 * The Roll calls dated today under a title, but `exceptRollCallId` (the one whose title is being
 * switched), for the Used today warning, read when a title picker opens or a title is switched.
 * Empty when it can't be read: the warning steers and never blocks.
 */
export async function usedTodayRollCalls(exceptRollCallId?: number): Promise<{ rollCalls?: rollCalls.TodayRollCall[]; error?: Message }> {
  const { supabase } = await requireRollCallAccess();
  return { rollCalls: await rollCalls.usedToday(supabase, { except: exceptRollCallId }).catch(() => []) };
}

/**
 * Changes a Roll call's facility-local date (keeping its time of day; open and saved Roll calls
 * included; a Roll call taker today's only). Revalidates the Report, Roll calls, and student
 * attendance views.
 */
export async function setRollCallDate(rollCallId: number, day: string): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    await rollCalls.setDate(supabase, rollCallId, day);
    revalidatePath("/[lang]/(staff)/(attendance)/attendance/report", "page");
    revalidatePath("/[lang]/(staff)/(attendance)/attendance/students/[id]", "page");
    revalidatePath("/[lang]/(staff)/(attendance)/attendance", "page");
    revalidatePath("/[lang]/(student)/(attendance)/me/attendance/roll-calls", "page");
    refresh();
  });
}

/** Resolves the active student ids matching `scope`, for previewing in the student filter dialog. */
export async function scopeStudentIds(scope: rollCalls.Scope): Promise<{ ids?: number[]; error?: NonNullable<ActionState>["error"] }> {
  let ids: number[] = [];
  const res = await runAction(async () => {
    const { supabase, isStaff } = await requireRollCallAccess();
    checkScope(scope, isStaff);
    ids = await rollCalls.scopeStudents(supabase, scope);
  });
  if (res?.error) return { error: res.error };
  return { ids };
}

export async function updateRollCallStudents(rollCallId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const [{ supabase, isStaff, snapshot }, t] = await Promise.all([taking(), translator()]);
    const scope = scopeFromForm(form);
    checkScope(scope, isStaff);
    await rollCalls.setStudents(supabase, t, rollCallId, {
      scope,
      studentIds: form.getAll("students").map(Number),
      ...snapshot,
    });
    refresh();
  });
}

export async function setMark(rollCallId: number, studentId: number, markId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    await rollCalls.setMark(supabase, rollCallId, studentId, markId);
    refresh();
  });
}

export async function setNote(rollCallId: number, studentId: number, note: string): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    await rollCalls.setNote(supabase, rollCallId, studentId, note);
    refresh();
  });
}

export async function addStudents(rollCallId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const [{ supabase, snapshot }, t] = await Promise.all([taking(), translator()]);
    await rollCalls.addStudents(supabase, t, rollCallId, form.getAll("students").map(Number), snapshot);
    refresh();
  });
}

export async function removeStudent(rollCallId: number, studentId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    await rollCalls.removeStudent(supabase, rollCallId, studentId);
    refresh();
  });
}

/** Undo after `removeStudent`: puts the student back with the mark and note they had. */
export async function restoreStudent(rollCallId: number, removed: rollCalls.RemovedStudent): Promise<ActionState> {
  return runAction(async () => {
    const [{ supabase, snapshot }, t] = await Promise.all([taking(), translator()]);
    await rollCalls.restoreStudent(supabase, t, rollCallId, removed, snapshot);
    refresh();
  });
}

/**
 * Deletes a Roll call (open or saved) and goes back to the overview (or `redirectTo`). Staff only
 * (the database deletes nothing for a Roll call taker either).
 */
export async function deleteRollCall(rollCallId: number, redirectTo?: string): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.remove(supabase, rollCallId);
  });
  if (res?.error) return res;
  redirect(safeRedirectPath(redirectTo));
}

/** Saves a Roll call and stays on it: a Roll call taker still reads it, as it is dated today (ADR 0008). */
export async function saveRollCall(rollCallId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    await rollCalls.save(supabase, rollCallId);
    refresh();
  });
}

export type SaveRollCallEditsResult =
  | { ok: true; error?: never }
  | { ok: false; conflicts: rollCalls.BatchMarkConflict[]; error?: never }
  | { ok: false; error: Message };

/**
 * Saves the reviewed corrections to a saved Roll call's marks and notes in one step (staff, and a
 * Roll call taker on today's).
 * A row someone else changed since it was loaded comes back as a conflict, and nothing is saved.
 */
export async function saveRollCallEdits(edits: rollCalls.BatchMarkEdit[]): Promise<SaveRollCallEditsResult> {
  let result: rollCalls.BatchSetMarksResult = { ok: true };
  const res = await runAction(async () => {
    const { supabase } = await requireRollCallAccess();
    result = await rollCalls.batchSetMarks(supabase, edits);
    if (result.ok) refresh();
  });
  return res?.error ? { ok: false, error: res.error } : result;
}
