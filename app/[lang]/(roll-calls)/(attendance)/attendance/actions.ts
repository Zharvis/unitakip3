"use server";

// Attendance's Server Actions for taking a Roll call. Each checks staff, then calls one command
// of the data layer (modules/attendance/roll-calls.ts). A tap is one action: nothing is drafted
// on the client.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { UserError, idField, runAction, str, type ActionState } from "@/lib/action";
import { getActionI18n } from "@/lib/i18n/server";
import * as rollCalls from "@/modules/attendance/roll-calls";

/** The page's translator, for the board's own labels in a Block snapshot. */
async function translator(): Promise<rollCalls.Translate> {
  return (await getActionI18n()).t;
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

/** A safe relative path for post-delete navigation; anything external falls back to `/attendance`. */
function safeRedirectPath(href?: string): string {
  if (!href || !href.startsWith("/") || href.startsWith("//")) return "/attendance";
  return href;
}

/** Immediately creates an open untitled Roll call for every active student and opens it. */
export async function createRollCall(): Promise<ActionState> {
  let id = 0;
  const res = await runAction(async () => {
    const [{ supabase }, t] = await Promise.all([requireStaff(), translator()]);
    const studentIds = await rollCalls.scopeStudents(supabase, { kind: "everyone" });
    id = await rollCalls.start(supabase, t, {
      titleId: null,
      scope: { kind: "everyone" },
      studentIds,
    });
  });
  if (res?.error) return res;
  redirect(`/attendance/${id}`);
}

export async function setRollCallTitle(rollCallId: number, titleId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.setTitle(supabase, rollCallId, titleId);
    refresh();
  });
}

/** Resolves the active student ids matching `scope`, for previewing in the student filter dialog. */
export async function scopeStudentIds(scope: rollCalls.Scope): Promise<{ ids?: number[]; error?: NonNullable<ActionState>["error"] }> {
  let ids: number[] = [];
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    ids = await rollCalls.scopeStudents(supabase, scope);
  });
  if (res?.error) return { error: res.error };
  return { ids };
}

export async function updateRollCallStudents(rollCallId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const [{ supabase }, t] = await Promise.all([requireStaff(), translator()]);
    await rollCalls.setStudents(supabase, t, rollCallId, {
      scope: scopeFromForm(form),
      studentIds: form.getAll("students").map(Number),
    });
    refresh();
  });
}

export async function setMark(rollCallId: number, studentId: number, markId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.setMark(supabase, rollCallId, studentId, markId);
    refresh();
  });
}

export async function setNote(rollCallId: number, studentId: number, note: string): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.setNote(supabase, rollCallId, studentId, note);
    refresh();
  });
}

export async function addStudents(rollCallId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const [{ supabase }, t] = await Promise.all([requireStaff(), translator()]);
    await rollCalls.addStudents(supabase, t, rollCallId, form.getAll("students").map(Number));
    refresh();
  });
}

export async function removeStudent(rollCallId: number, studentId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.removeStudent(supabase, rollCallId, studentId);
    refresh();
  });
}

/** Deletes a Roll call (open or saved) and goes back to the overview (or `redirectTo`). */
export async function deleteRollCall(rollCallId: number, redirectTo?: string): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.remove(supabase, rollCallId);
  });
  if (res?.error) return res;
  redirect(safeRedirectPath(redirectTo));
}

export async function saveRollCall(rollCallId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.save(supabase, rollCallId);
    refresh();
  });
}
