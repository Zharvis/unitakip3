"use server";

// Attendance's Server Actions for taking a Roll call. Each checks staff, then calls one command
// of the data layer (modules/attendance/roll-calls.ts). A tap is one action: nothing is drafted
// on the client.
import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { UserError, idField, runAction, str, type ActionState } from "@/lib/action";
import { LOCALE_COOKIE, localeSettings, negotiateLocale } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { loadMessages } from "@/lib/i18n/server";
import * as rollCalls from "@/modules/attendance/roll-calls";

/**
 * The page's translator, for the board's own labels in a Block snapshot. A Server Action can't
 * read the [lang] root param, so it picks the locale as the proxy did for the page (proxy.ts).
 */
async function translator(): Promise<rollCalls.Translate> {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  const code = negotiateLocale(jar.get(LOCALE_COOKIE)?.value, head.get("accept-language"));
  return createI18n(localeSettings(code), await loadMessages(code)).t;
}

/** The scope a start form chose (`scope`, and `group` for a Group or Club, `location` for a Location). */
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

/** Starts a Roll call from the start step's form and opens it. */
export async function startRollCall(_p: ActionState, form: FormData): Promise<ActionState> {
  let id = 0;
  const res = await runAction(async () => {
    const [{ supabase }, t] = await Promise.all([requireStaff(), translator()]);
    if (!str(form, "title")) throw new UserError("attendance.errors.pickTitle");
    id = await rollCalls.start(supabase, t, {
      titleId: idField(form, "title"),
      scope: scopeFromForm(form),
      studentIds: form.getAll("students").map(Number),
    });
  });
  if (res?.error) return res;
  redirect(`/attendance/${id}`);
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

/** Deletes a Roll call (open or saved) and goes back to the overview. */
export async function deleteRollCall(rollCallId: number): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.remove(supabase, rollCallId);
  });
  if (res?.error) return res;
  redirect("/attendance");
}

export async function saveRollCall(rollCallId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await rollCalls.save(supabase, rollCallId);
    refresh();
  });
}
