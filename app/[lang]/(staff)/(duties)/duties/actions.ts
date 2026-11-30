"use server";

// Staff Server Actions for Duty plans (Spec #134, Ticket #136).
// Every action checks `requireStaff()` itself, validates its ids (`idField` for form fields,
// `idArg` for the untrusted numeric arguments of the immediate-save actions) and delegates to the
// server-only DAL.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { UserError, idArg, idField, optIdField, optStr, runAction, type ActionState } from "@/lib/action";
import * as plans from "@/modules/duties/plans";

/** Starts a new draft Duty plan (empty or copied from an active/archived plan) and opens /duties/draft. */
export async function startDraft(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.createDutyPlanDraft(supabase, {
      copyFromPlanId: optIdField(form, "copyFromPlanId"),
      title: optStr(form, "title"),
    });
  });
  if (res?.error) return res;
  redirect("/duties/draft");
}

/** Updates the optional title on the open draft Duty plan. */
export async function saveDraftTitle(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.updateDraftTitle(supabase, idField(form, "draftId"), optStr(form, "title"));
    refresh();
  });
  if (res?.error) return res;
  return { ok: true, notice: { key: "duties.draft.titleSaved" } };
}

/** Adds one active Student to one active Duty type on the open draft immediately. */
export async function assignDraftStudent(
  draftId: number,
  dutyTypeId: number,
  studentId: number,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.addDraftAssignment(supabase, idArg(draftId), idArg(dutyTypeId), idArg(studentId));
    refresh();
  });
}

/** Removes one Student from one Duty type on the open draft immediately. */
export async function unassignDraftStudent(
  draftId: number,
  dutyTypeId: number,
  studentId: number,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.removeDraftAssignment(supabase, idArg(draftId), idArg(dutyTypeId), idArg(studentId));
    refresh();
  });
}

/** Atomically replaces all draft Duty assignments for one Student immediately. */
export async function setDraftStudentDutiesAction(
  draftId: number,
  studentId: number,
  dutyTypeIds: readonly number[],
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    if (!Array.isArray(dutyTypeIds)) {
      throw new UserError("errors.invalidSelection");
    }
    const ids = dutyTypeIds.map((id) => idArg(id));
    await plans.setDraftStudentDuties(supabase, idArg(draftId), idArg(studentId), ids);
    refresh();
  });
}

/** Discards the open draft Duty plan and returns to /duties. */
export async function discardDraft(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.discardDutyPlanDraft(supabase, idField(form, "draftId"));
  });
  if (res?.error) return res;
  redirect("/duties");
}

/** Publishes the open draft Duty plan atomically and redirects to /duties. */
export async function publishDraft(): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.publishDutyPlanDraft(supabase);
  });
  if (res?.error) return res;
  redirect("/duties");
}
