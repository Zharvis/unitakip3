"use server";

// Staff Server Actions for Duty plans (Spec #134, Ticket #136).
// Every action checks `requireStaff()` itself, validates its ids (`idField` for form fields,
// `idArg` for the untrusted numeric arguments of the immediate-save actions) and delegates to the
// server-only DAL.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { UserError, idArg, idField, optIdField, optStr, runAction, str, type ActionState } from "@/lib/action";
import { isDayKey } from "@/lib/time";
import {
  PAST_ROUND_DEFAULT_TIME,
  editedPublishedAt,
  isFairnessWindow,
  pastRoundPublishedAt,
  type FairnessWindow,
  type PlanEditorValues,
} from "@/modules/duties/plans-model";
import * as plans from "@/modules/duties/plans";

/** "HH:mm", 00:00 to 23:59. */
const isClockTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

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

/**
 * Fairly assigns one active Duty to every active Student currently unassigned in the open draft,
 * using the active Fairness Tally window (`last10` / `last20` / `all`).
 */
export async function fairAssignDraftUnassignedAction(
  draftId: number,
  window: FairnessWindow,
): Promise<ActionState> {
  let assignedCount = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (!isFairnessWindow(window)) {
      throw new UserError("errors.invalidSelection");
    }
    const added = await plans.fairAssignUnassignedDraftStudents(supabase, idArg(draftId), window);
    assignedCount = added.length;
    refresh();
  });
  if (res?.error) return res;
  if (assignedCount === 0) {
    return { ok: true, notice: { key: "duties.draft.fairAssignNone" } };
  }
  return {
    ok: true,
    notice: { key: "duties.draft.fairAssignDone", values: { count: assignedCount } },
  };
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

/**
 * Records a past round (an archived Duty plan with a chosen facility-local publish day and time)
 * from the plan editor in one step, then opens the new plan. Notifies nobody.
 */
export async function recordPastRoundAction(values: PlanEditorValues): Promise<ActionState> {
  let planId = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (!values || typeof values !== "object" || !Array.isArray(values.assignments)) {
      throw new UserError("errors.invalidSelection");
    }
    if (typeof values.day !== "string" || !isDayKey(values.day)) {
      throw new UserError("duties.errors.pastRoundDateRequired");
    }
    const time =
      typeof values.time === "string" && isClockTime(values.time) ? values.time : PAST_ROUND_DEFAULT_TIME;
    planId = await plans.recordPastRound(supabase, {
      title: typeof values.title === "string" ? values.title : null,
      publishedAt: pastRoundPublishedAt(values.day, time),
      assignments: values.assignments.map((a) => ({
        studentId: idArg(a?.studentId),
        dutyTypeId: idArg(a?.dutyTypeId),
      })),
    });
  });
  if (res?.error) return res;
  redirect(`/duties/${planId}`);
}

/**
 * Saves an edit to an archived Duty plan from the plan editor after its confirmation popup, then
 * opens the plan. Bound by the page to the plan's id, its `updatedAt` and its publish time as the
 * page loaded them: the stored publish time is kept while the editor's day and time still match it.
 * Refused (with "this plan changed, reload") when the plan changed after the page loaded it.
 */
export async function editArchivedPlanAction(
  planId: number,
  expectedUpdatedAt: string,
  originalPublishedAt: string,
  values: PlanEditorValues,
): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (
      !values ||
      typeof values !== "object" ||
      !Array.isArray(values.assignments) ||
      typeof expectedUpdatedAt !== "string" ||
      Number.isNaN(Date.parse(expectedUpdatedAt)) ||
      typeof originalPublishedAt !== "string" ||
      Number.isNaN(Date.parse(originalPublishedAt))
    ) {
      throw new UserError("errors.invalidSelection");
    }
    if (typeof values.day !== "string" || !isDayKey(values.day) || typeof values.time !== "string" || !isClockTime(values.time)) {
      throw new UserError("duties.errors.pastRoundDateRequired");
    }
    await plans.editPublishedPlan(supabase, {
      planId: idArg(planId),
      expectedUpdatedAt,
      title: typeof values.title === "string" ? values.title : null,
      publishedAt: editedPublishedAt(originalPublishedAt, values.day, values.time),
      assignments: values.assignments.map((a) => ({
        studentId: idArg(a?.studentId),
        dutyTypeId: idArg(a?.dutyTypeId),
      })),
    });
  });
  if (res?.error) return res;
  redirect(`/duties/${planId}`);
}

/**
 * Saves an edit to the active Duty plan from the plan editor after its confirmation popup, then
 * returns to the Duties page (Ticket #248). The publish time stays as stored (the editor's day and
 * time are ignored), the shared draft is untouched, and active Students whose Duties changed are
 * notified. Bound by the page to the plan's id and its `updatedAt`; refused (with "this plan
 * changed, reload") when the plan changed after the page loaded it.
 */
export async function editActivePlanAction(
  planId: number,
  expectedUpdatedAt: string,
  values: PlanEditorValues,
): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (
      !values ||
      typeof values !== "object" ||
      !Array.isArray(values.assignments) ||
      typeof expectedUpdatedAt !== "string" ||
      Number.isNaN(Date.parse(expectedUpdatedAt))
    ) {
      throw new UserError("errors.invalidSelection");
    }
    await plans.editPublishedPlan(supabase, {
      planId: idArg(planId),
      expectedUpdatedAt,
      title: typeof values.title === "string" ? values.title : null,
      assignments: values.assignments.map((a) => ({
        studentId: idArg(a?.studentId),
        dutyTypeId: idArg(a?.dutyTypeId),
      })),
    });
  });
  if (res?.error) return res;
  redirect("/duties");
}

/**
 * Deletes an archived Duty plan after its confirmation popup and returns to the archive. Refused
 * (with "this plan changed, reload") when the plan changed after the page loaded `expectedUpdatedAt`.
 */
export async function deleteArchivedPlanAction(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    const expectedUpdatedAt = str(form, "expectedUpdatedAt");
    if (Number.isNaN(Date.parse(expectedUpdatedAt))) {
      throw new UserError("errors.invalidSelection");
    }
    await plans.deleteArchivedPlan(supabase, { planId: idField(form, "planId"), expectedUpdatedAt });
  });
  if (res?.error) return res;
  redirect("/duties/archive");
}
