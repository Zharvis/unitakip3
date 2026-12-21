"use server";

// Staff Server Actions for Duty plans (Spec #134, Ticket #136).
// Every action checks `requireStaff()` itself, validates its ids (`idField` for form fields,
// `idArg` for the untrusted numeric arguments of the immediate-save actions) and delegates to the
// server-only DAL.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import {
  UserError,
  idArg,
  idField,
  optIdField,
  optStr,
  runAction,
  str,
  timestampArg,
  type ActionState,
} from "@/lib/action";
import {
  PAST_ROUND_DEFAULT_TIME,
  editedPublishedAt,
  isFairnessWindow,
  parsePlanEditorValues,
  pastRoundPublishedAt,
  planHref,
  publishedHref,
  type DutyAssignment,
  type FairnessWindow,
  type PlanEditorValues,
} from "@/modules/duties/plans-model";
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
 * using the active Fairness Tally window (`last10` / `last20` / `all`). Returns what it added, so
 * the editor can offer to undo it (`undoFairAssignAction`).
 */
export async function fairAssignDraftUnassignedAction(
  draftId: number,
  window: FairnessWindow,
): Promise<ActionState & { added?: DutyAssignment[] }> {
  let added: DutyAssignment[] = [];
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (!isFairnessWindow(window)) {
      throw new UserError("errors.invalidSelection");
    }
    added = await plans.fairAssignUnassignedDraftStudents(supabase, idArg(draftId), window);
    refresh();
  });
  if (res?.error) return res;
  if (added.length === 0) {
    return { ok: true, notice: { key: "duties.draft.fairAssignNone" } };
  }
  return {
    ok: true,
    notice: { key: "duties.draft.fairAssignDone", values: { count: added.length } },
    added,
  };
}

/**
 * Coverage's **+**: adds the fairest active Student without a Duty to `dutyTypeId` on the open
 * draft, by the active Fairness window. Returns the assignment so the editor can name it in its
 * toast and offer to undo it (`undoFairAssignAction` with that one pair); none when every active
 * Student already has a Duty.
 */
export async function addFairStudentToDutyAction(
  draftId: number,
  dutyTypeId: number,
  window: FairnessWindow,
): Promise<ActionState & { added?: DutyAssignment }> {
  let added: DutyAssignment | null = null;
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (!isFairnessWindow(window)) {
      throw new UserError("errors.invalidSelection");
    }
    added = await plans.addFairStudentToDuty(supabase, idArg(draftId), idArg(dutyTypeId), window);
    refresh();
  });
  if (res?.error) return res;
  if (!added) return { ok: true, notice: { key: "duties.draft.fairAssignNone" } };
  return { ok: true, added };
}

/** Undoes a fair-assign: removes from the open draft exactly the assignments it added. */
export async function undoFairAssignAction(
  draftId: number,
  added: readonly DutyAssignment[],
): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    if (!Array.isArray(added)) throw new UserError("errors.invalidSelection");
    await plans.undoFairAssign(
      supabase,
      idArg(draftId),
      added.map((a) => ({ studentId: idArg(a?.studentId), dutyTypeId: idArg(a?.dutyTypeId) })),
    );
    refresh();
  });
  if (res?.error) return res;
  return { ok: true, notice: { key: "duties.draft.fairAssignUndone" } };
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

/**
 * Publishes the open draft Duty plan atomically and redirects to /duties, which then says it was
 * published and how many Students were notified (`?published=N`).
 */
export async function publishDraft(): Promise<ActionState> {
  let notified = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    notified = (await plans.publishDutyPlanDraft(supabase)).changedStudents.length;
  });
  if (res?.error) return res;
  redirect(publishedHref(notified));
}

/**
 * Records a past round (an archived Duty plan with a chosen facility-local publish day and time)
 * from the plan editor in one step, then opens the new plan. Notifies nobody.
 */
export async function recordPastRoundAction(values: PlanEditorValues): Promise<ActionState> {
  let publicId = "";
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    const { title, day, time, assignments } = parsePlanEditorValues(values);
    if (!day) throw new UserError("duties.errors.pastRoundDateRequired");
    ({ publicId } = await plans.recordPastRound(supabase, {
      title,
      publishedAt: pastRoundPublishedAt(day, time ?? PAST_ROUND_DEFAULT_TIME),
      assignments,
    }));
  });
  if (res?.error) return res;
  redirect(planHref({ status: "archived", publicId }));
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
  let publicId = "";
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    const original = timestampArg(originalPublishedAt);
    const { title, day, time, assignments } = parsePlanEditorValues(values);
    if (!day || !time) throw new UserError("duties.errors.pastRoundDateRequired");
    const validPlanId = idArg(planId);
    await plans.editPublishedPlan(supabase, {
      planId: validPlanId,
      expectedUpdatedAt: timestampArg(expectedUpdatedAt),
      title,
      publishedAt: editedPublishedAt(original, day, time),
      assignments,
    });
    publicId = await plans.planPublicId(supabase, validPlanId);
  });
  if (res?.error) return res;
  redirect(planHref({ status: "archived", publicId }));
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
    const { title, assignments } = parsePlanEditorValues(values);
    await plans.editPublishedPlan(supabase, {
      planId: idArg(planId),
      expectedUpdatedAt: timestampArg(expectedUpdatedAt),
      title,
      assignments,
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
    await plans.deleteArchivedPlan(supabase, {
      planId: idField(form, "planId"),
      expectedUpdatedAt: timestampArg(str(form, "expectedUpdatedAt")),
    });
  });
  if (res?.error) return res;
  redirect("/duties/archive");
}

function plannedRoundRef(form: FormData) {
  return {
    planId: idField(form, "planId"),
    expectedUpdatedAt: timestampArg(str(form, "expectedUpdatedAt")),
  };
}

/**
 * Schedules the open draft as a Planned round (ADR 0018) at the dialog's facility-local
 * `publishAt` (`YYYY-MM-DDTHH:mm`), then reloads the Taslak page, its Scheduled publishing section
 * now listing it. No `#planned` here: a redirect to the page it came from with only a new hash is a
 * hash change to the router, which would keep the stale draft on screen.
 */
export async function scheduleDraftAction(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    const [day, time] = str(form, "publishAt").split("T");
    if (!day || !time) throw new UserError("duties.errors.plannedRoundNotInFuture");
    await plans.schedulePlannedRound(supabase, { publishAt: pastRoundPublishedAt(day, time) });
  });
  if (res?.error) return res;
  redirect("/duties/draft");
}

/** Publishes a Planned round now, like publishing the draft, and returns to /duties. */
export async function publishPlannedRoundNowAction(_p: ActionState, form: FormData): Promise<ActionState> {
  let notified = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    notified = (await plans.publishPlannedRoundNow(supabase, plannedRoundRef(form))).changedStudents.length;
  });
  if (res?.error) return res;
  redirect(publishedHref(notified));
}

/** Turns a Planned round back into the shared draft and opens it. */
export async function unschedulePlannedRoundAction(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.unschedulePlannedRound(supabase, plannedRoundRef(form));
  });
  if (res?.error) return res;
  redirect("/duties/draft");
}

/** Deletes a Planned round after its confirmation popup and returns to the Taslak page's Scheduled publishing section. */
export async function deletePlannedRoundAction(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    await plans.deletePlannedRound(supabase, plannedRoundRef(form));
  });
  if (res?.error) return res;
  redirect("/duties/draft#planned");
}

/**
 * Saves an edit to a Planned round from the plan editor (title, publish time, assignments) and
 * opens it. Nobody is notified. Bound like `editArchivedPlanAction`.
 */
export async function editPlannedRoundAction(
  planId: number,
  expectedUpdatedAt: string,
  originalPublishedAt: string,
  values: PlanEditorValues,
): Promise<ActionState> {
  let publicId = "";
  const res = await runAction(async () => {
    const { supabase } = await requireStaff();
    const original = timestampArg(originalPublishedAt);
    const { title, day, time, assignments } = parsePlanEditorValues(values);
    if (!day || !time) throw new UserError("duties.errors.pastRoundDateRequired");
    const validPlanId = idArg(planId);
    await plans.editPublishedPlan(supabase, {
      planId: validPlanId,
      expectedUpdatedAt: timestampArg(expectedUpdatedAt),
      title,
      publishedAt: editedPublishedAt(original, day, time),
      assignments,
    });
    publicId = await plans.planPublicId(supabase, validPlanId);
  });
  if (res?.error) return res;
  redirect(planHref({ status: "planned", publicId }));
}
